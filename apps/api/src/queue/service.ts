import type { PaymentMethod, Prisma, Shop, Staff } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { todayIn } from '../lib/date.js';
import { AppError } from '../lib/errors.js';
import { emitToShop } from '../lib/realtime.js';
import { enqueueMessage } from '../messages/service.js';
import { estimateNewcomer, estimateQueue, publicName, shouldNotifyAlmost, type Estimate } from './logic.js';

const ACTIVE = ['waiting', 'called', 'in_service'] as const;

const entryInclude = {
  items: true,
  customer: { select: { id: true, name: true, phone: true } },
  staff: { select: { id: true, name: true } },
} satisfies Prisma.QueueEntryInclude;

type FullEntry = Prisma.QueueEntryGetPayload<{ include: typeof entryInclude }>;

export const entryName = (e: FullEntry) => e.customer?.name ?? e.guestName ?? 'Cliente';
export const entryPhone = (e: FullEntry) => e.customer?.phone ?? e.guestPhone ?? null;
const entryDuration = (e: FullEntry) =>
  e.items.filter((i) => i.type === 'service').reduce((s, i) => s + i.durationMin * i.qty, 0);
const entryTotal = (e: FullEntry) => e.items.reduce((s, i) => s + i.priceCents * i.qty, 0);
const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// ---------------------------------------------------------------- leitura

export async function getShopBySlug(slug: string) {
  const shop = await prisma.shop.findUnique({ where: { slug } });
  if (!shop || shop.status !== 'active') throw new AppError(404, 'Barbearia não encontrada');
  return shop;
}

async function loadActive(shop: Shop) {
  return prisma.queueEntry.findMany({
    where: { shopId: shop.id, queueDate: todayIn(shop.timezone), status: { in: [...ACTIVE] } },
    include: entryInclude,
    orderBy: { joinedAt: 'asc' },
  });
}

async function barberCount(shopId: number) {
  return prisma.staff.count({ where: { shopId, active: true, attends: true } });
}

interface Computed {
  entries: FullEntry[];
  estimates: Map<number, Estimate>;
  newcomerWaitMin: number;
}

async function compute(shop: Shop, now = new Date()): Promise<Computed> {
  const [entries, barbers] = await Promise.all([loadActive(shop), barberCount(shop.id)]);
  const logic = entries.map((e) => ({
    id: e.id,
    status: e.status as (typeof ACTIVE)[number],
    joinedAt: e.joinedAt,
    startedAt: e.startedAt,
    durationMin: entryDuration(e),
  }));
  const estimates = new Map(estimateQueue(logic, barbers, now).map((x) => [x.id, x]));
  return { entries, estimates, newcomerWaitMin: estimateNewcomer(logic, barbers, now) };
}

function toPublic(shop: Shop, c: Computed) {
  return {
    open: shop.queueOpen,
    waitingCount: c.estimates.size,
    newcomerWaitMin: c.newcomerWaitMin,
    entries: c.entries.map((e) => ({
      id: e.id,
      name: publicName(entryName(e)),
      status: e.status,
      position: c.estimates.get(e.id)?.position ?? null,
      waitMin: c.estimates.get(e.id)?.waitMin ?? null,
      staffName: e.staff?.name ?? null,
    })),
  };
}

export async function publicSnapshot(shop: Shop) {
  return toPublic(shop, await compute(shop));
}

export async function publicShop(shop: Shop) {
  const services = await prisma.service.findMany({
    where: { shopId: shop.id, active: true },
    orderBy: [{ sort: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, priceCents: true, durationMin: true },
  });
  return {
    shop: { name: shop.name, slug: shop.slug, logoUrl: shop.logoUrl, primaryColor: shop.primaryColor },
    services,
    queue: await publicSnapshot(shop),
  };
}

/**
 * Depois de qualquer mudança: recalcula, dispara avisos de proximidade e avisa
 * todas as telas pela sala da barbearia.
 */
async function afterChange(shop: Shop, opts: { justJoinedId?: number } = {}) {
  const fresh = await prisma.shop.findUniqueOrThrow({ where: { id: shop.id } });
  const c = await compute(fresh);

  for (const e of c.entries) {
    const est = c.estimates.get(e.id);
    if (!est || e.notifiedAt) continue;
    const near = shouldNotifyAlmost(est, fresh);
    const vars = { nome: entryName(e).split(' ')[0], posicao: est.position, tempo: est.waitMin };

    if (e.id === opts.justJoinedId) {
      // A confirmação de entrada já informa posição e tempo; não manda "almost" em seguida.
      await enqueueMessage(fresh, 'joined', entryPhone(e), vars, e.id);
      if (near) await prisma.queueEntry.update({ where: { id: e.id }, data: { notifiedAt: new Date() } });
    } else if (near) {
      // updateMany condicional evita aviso duplicado se duas mudanças rodarem juntas.
      const { count } = await prisma.queueEntry.updateMany({
        where: { id: e.id, notifiedAt: null },
        data: { notifiedAt: new Date() },
      });
      if (count) await enqueueMessage(fresh, 'almost', entryPhone(e), vars, e.id);
    }
  }

  emitToShop(fresh.slug, 'queue:updated', toPublic(fresh, c));
}

// ---------------------------------------------------------------- cliente

async function loadServices(shopId: number, serviceIds: number[]) {
  const ids = [...new Set(serviceIds)];
  if (ids.length === 0) throw new AppError(400, 'Escolha pelo menos um serviço');
  const services = await prisma.service.findMany({ where: { shopId, active: true, id: { in: ids } } });
  if (services.length !== ids.length) throw new AppError(400, 'Serviço inválido');
  return services.map((s) => ({
    type: 'service' as const,
    refId: s.id,
    nameSnapshot: s.name,
    priceCents: s.priceCents,
    durationMin: s.durationMin,
  }));
}

async function findActiveFor(shop: Shop, customerId: number) {
  return prisma.queueEntry.findFirst({
    where: {
      shopId: shop.id,
      customerId,
      queueDate: todayIn(shop.timezone),
      status: { in: [...ACTIVE] },
    },
    include: entryInclude,
  });
}

export async function myEntry(shop: Shop, customerId: number) {
  const entry = await findActiveFor(shop, customerId);
  if (!entry) return null;
  const c = await compute(shop);
  const est = c.estimates.get(entry.id);
  return {
    id: entry.id,
    status: entry.status,
    position: est?.position ?? null,
    waitMin: est?.waitMin ?? null,
    staffName: entry.staff?.name ?? null,
    items: entry.items.map((i) => ({ refId: i.refId, name: i.nameSnapshot, priceCents: i.priceCents })),
    totalCents: entryTotal(entry),
  };
}

export async function joinQueue(shop: Shop, customerId: number, serviceIds: number[]) {
  if (!shop.queueOpen) throw new AppError(409, 'A fila está fechada no momento');
  if (await findActiveFor(shop, customerId)) throw new AppError(409, 'Você já está na fila');
  const items = await loadServices(shop.id, serviceIds);
  const entry = await prisma.queueEntry.create({
    data: {
      shopId: shop.id,
      customerId,
      queueDate: todayIn(shop.timezone),
      source: 'app',
      items: { create: items },
    },
  });
  await afterChange(shop, { justJoinedId: entry.id });
  return myEntry(shop, customerId);
}

export async function changeMyServices(shop: Shop, customerId: number, serviceIds: number[]) {
  const entry = await findActiveFor(shop, customerId);
  if (!entry) throw new AppError(404, 'Você não está na fila');
  if (entry.status !== 'waiting') throw new AppError(409, 'Seu atendimento já foi chamado');
  const items = await loadServices(shop.id, serviceIds);
  await prisma.$transaction([
    prisma.queueEntryItem.deleteMany({ where: { queueEntryId: entry.id, type: 'service' } }),
    prisma.queueEntryItem.createMany({ data: items.map((i) => ({ ...i, queueEntryId: entry.id })) }),
  ]);
  await afterChange(shop);
  return myEntry(shop, customerId);
}

export async function leaveQueue(shop: Shop, customerId: number) {
  const entry = await findActiveFor(shop, customerId);
  if (!entry) throw new AppError(404, 'Você não está na fila');
  if (entry.status === 'in_service') throw new AppError(409, 'Seu atendimento já começou');
  await prisma.queueEntry.update({ where: { id: entry.id }, data: { status: 'cancelled' } });
  await afterChange(shop);
}

// ---------------------------------------------------------------- painel

export async function panelQueue(shop: Shop) {
  const c = await compute(shop);
  const today = todayIn(shop.timezone);
  const finished = await prisma.queueEntry.findMany({
    where: { shopId: shop.id, queueDate: today, status: { in: ['done', 'no_show', 'cancelled'] } },
    include: entryInclude,
    orderBy: { joinedAt: 'desc' },
  });
  const map = (e: FullEntry) => ({
    id: e.id,
    name: entryName(e),
    phone: entryPhone(e),
    status: e.status,
    source: e.source,
    position: c.estimates.get(e.id)?.position ?? null,
    waitMin: c.estimates.get(e.id)?.waitMin ?? null,
    staff: e.staff,
    joinedAt: e.joinedAt,
    calledAt: e.calledAt,
    startedAt: e.startedAt,
    finishedAt: e.finishedAt,
    durationMin: entryDuration(e),
    totalCents: entryTotal(e),
    items: e.items.map((i) => ({ name: i.nameSnapshot, priceCents: i.priceCents, qty: i.qty })),
  });
  const failedMessagesToday = await prisma.notification.count({
    where: { shopId: shop.id, status: 'failed', createdAt: { gte: new Date(Date.now() - 24 * 60 * 60_000) } },
  });
  return {
    shop: { name: shop.name, slug: shop.slug, queueOpen: shop.queueOpen, primaryColor: shop.primaryColor },
    failedMessagesToday,
    active: c.entries.map(map),
    finished: finished.map(map),
    newcomerWaitMin: c.newcomerWaitMin,
  };
}

async function getEntry(shop: Shop, id: number) {
  const entry = await prisma.queueEntry.findFirst({ where: { id, shopId: shop.id }, include: entryInclude });
  if (!entry) throw new AppError(404, 'Atendimento não encontrado');
  return entry;
}

export async function callNext(shop: Shop, staff: Staff) {
  const busy = await prisma.queueEntry.findFirst({
    where: {
      shopId: shop.id,
      staffId: staff.id,
      queueDate: todayIn(shop.timezone),
      status: { in: ['called', 'in_service'] },
    },
  });
  if (busy) throw new AppError(409, 'Você já tem um cliente chamado ou em atendimento');

  // Tenta pegar o primeiro da fila; o update condicional evita que dois barbeiros chamem o mesmo.
  for (let attempt = 0; attempt < 5; attempt++) {
    const next = await prisma.queueEntry.findFirst({
      where: { shopId: shop.id, queueDate: todayIn(shop.timezone), status: 'waiting' },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
    });
    if (!next) throw new AppError(404, 'Ninguém aguardando na fila');
    const { count } = await prisma.queueEntry.updateMany({
      where: { id: next.id, status: 'waiting' },
      data: { status: 'called', calledAt: new Date(), staffId: staff.id },
    });
    if (count) {
      const entry = await getEntry(shop, next.id);
      await enqueueMessage(shop, 'called', entryPhone(entry), { nome: entryName(entry).split(' ')[0] }, entry.id);
      await afterChange(shop);
      return { id: entry.id, name: entryName(entry) };
    }
  }
  throw new AppError(409, 'Fila muito disputada, tente de novo');
}

export async function startService(shop: Shop, staff: Staff, id: number) {
  const entry = await getEntry(shop, id);
  if (entry.status !== 'called') throw new AppError(409, 'Só é possível iniciar um cliente chamado');
  await prisma.queueEntry.update({
    where: { id },
    data: { status: 'in_service', startedAt: new Date(), staffId: entry.staffId ?? staff.id },
  });
  await afterChange(shop);
}

export interface FinishInput {
  discountCents: number;
  payments: { method: PaymentMethod; amountCents: number }[];
}

export async function finishService(shop: Shop, staff: Staff, id: number, input: FinishInput) {
  const entry = await getEntry(shop, id);
  if (entry.status !== 'in_service' && entry.status !== 'called') {
    throw new AppError(409, 'Este atendimento não está em andamento');
  }
  const subtotal = entryTotal(entry);
  const discount = Math.min(Math.max(0, input.discountCents), subtotal);
  const total = subtotal - discount;
  const paid = input.payments.reduce((s, p) => s + p.amountCents, 0);
  if (input.payments.some((p) => p.amountCents <= 0)) throw new AppError(400, 'Valor de pagamento inválido');
  if (paid !== total) {
    throw new AppError(400, `Pagamentos (${brl(paid)}) não batem com o total (${brl(total)})`);
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.create({
      data: {
        shopId: shop.id,
        queueEntryId: id,
        subtotalCents: subtotal,
        discountCents: discount,
        totalCents: total,
        createdById: staff.id,
      },
    });
    if (input.payments.length) {
      await tx.payment.createMany({
        data: input.payments.map((p) => ({
          shopId: shop.id,
          queueEntryId: id,
          saleId: sale.id,
          method: p.method,
          amountCents: p.amountCents,
          paidAt: now,
        })),
      });
    }
    await tx.queueEntry.update({
      where: { id },
      data: {
        status: 'done',
        finishedAt: now,
        startedAt: entry.startedAt ?? entry.calledAt ?? now,
        staffId: entry.staffId ?? staff.id,
      },
    });
  });

  await enqueueMessage(
    shop,
    'receipt',
    entryPhone(entry),
    { nome: entryName(entry).split(' ')[0], total: brl(total) },
    id,
  );
  await afterChange(shop);
}

export async function markNoShow(shop: Shop, id: number) {
  const entry = await getEntry(shop, id);
  if (entry.status !== 'waiting' && entry.status !== 'called') {
    throw new AppError(409, 'Só é possível pular quem está aguardando ou foi chamado');
  }
  await prisma.queueEntry.update({ where: { id }, data: { status: 'no_show' } });
  await enqueueMessage(shop, 'no_show', entryPhone(entry), { nome: entryName(entry).split(' ')[0] }, id);
  await afterChange(shop);
}

export async function addManual(
  shop: Shop,
  input: { name: string; phone: string | null; serviceIds: number[] },
) {
  const items = await loadServices(shop.id, input.serviceIds);
  const entry = await prisma.queueEntry.create({
    data: {
      shopId: shop.id,
      guestName: input.name,
      guestPhone: input.phone,
      queueDate: todayIn(shop.timezone),
      source: 'manual',
      items: { create: items },
    },
  });
  await afterChange(shop, { justJoinedId: entry.id });
  return { id: entry.id };
}

export async function setQueueOpen(shop: Shop, open: boolean) {
  await prisma.shop.update({ where: { id: shop.id }, data: { queueOpen: open } });
  await afterChange(shop);
}

/** Encerra entradas abertas de dias anteriores (virada do dia). */
export async function closeStaleEntries() {
  const shops = await prisma.shop.findMany({ select: { id: true, timezone: true } });
  for (const s of shops) {
    await prisma.queueEntry.updateMany({
      where: { shopId: s.id, status: { in: [...ACTIVE] }, queueDate: { lt: todayIn(s.timezone) } },
      data: { status: 'cancelled' },
    });
  }
}
