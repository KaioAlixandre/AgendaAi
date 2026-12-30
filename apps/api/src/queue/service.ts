import type { PaymentMethod, Prisma, Shop, Staff } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { todayIn } from '../lib/date.js';
import { AppError } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { acceptedPayments, assertAccepted, publicOperation, scheduleStatus } from '../lib/operation.js';
import { emitToShop, watchedShops } from '../lib/realtime.js';
import { enqueueMessage, enqueuePixKey } from '../messages/service.js';
import { estimateNewcomer, estimateQueue, nextPause, publicName, servicePhases, shouldNotifyAlmost, pauseInfo, type Estimate } from './logic.js';

const ACTIVE = ['waiting', 'called', 'in_service'] as const;

const entryInclude = {
  items: true,
  customer: { select: { id: true, name: true, phone: true } },
  staff: { select: { id: true, name: true } },
} satisfies Prisma.QueueEntryInclude;

export type FullEntry = Prisma.QueueEntryGetPayload<{ include: typeof entryInclude }>;

export const entryName = (e: FullEntry) => e.customer?.name ?? e.guestName ?? 'Cliente';
export const entryPhone = (e: FullEntry) => e.customer?.phone ?? e.guestPhone ?? null;
const entryDuration = (e: FullEntry) =>
  e.items.filter((i) => i.type === 'service').reduce((s, i) => s + i.durationMin * i.qty, 0);
const entryPhases = (e: FullEntry) => servicePhases(e.items.filter((i) => i.type === 'service'));
/** Para as telas, a pausa da química é um status próprio; no banco continua in_service. */
const viewStatus = (e: FullEntry) => (e.status === 'in_service' && e.processingUntil ? ('processing' as const) : e.status);
/** Atendimentos que prendem o barbeiro (quem está com o produto agindo não prende). */
const OCCUPIES = { status: { in: ['called', 'in_service'] }, processingUntil: null } satisfies Prisma.QueueEntryWhereInput;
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
  barbers: number;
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
    phases: entryPhases(e),
    pausesDone: e.pausesDone,
    resumedAt: e.resumedAt,
    processingUntil: e.processingUntil,
  }));
  const estimates = new Map(estimateQueue(logic, barbers, now).map((x) => [x.id, x]));
  return { barbers, entries, estimates, newcomerWaitMin: estimateNewcomer(logic, barbers, now) };
}

function toPublic(shop: Shop, c: Computed) {
  return {
    open: shop.queueOpen,
    ...pauseInfo(shop),
    /** Barbeiros atendendo agora (ativos e com "Atendendo" ligado). */
    barbers: c.barbers,
    waitingCount: c.estimates.size,
    newcomerWaitMin: c.newcomerWaitMin,
    entries: c.entries.map((e) => ({
      id: e.id,
      name: publicName(entryName(e)),
      status: viewStatus(e),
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
    select: { id: true, name: true, priceCents: true, durationMin: true, imageUrl: true },
  });
  const products = await prisma.product.findMany({
    where: { shopId: shop.id, active: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, priceCents: true, imageUrl: true, stockQty: true },
  });
  return {
    shop: {
      name: shop.name,
      slug: shop.slug,
      logoUrl: shop.logoUrl,
      bannerUrl: shop.bannerUrl,
      primaryColor: shop.primaryColor,
      whatsapp: shop.whatsappPhone?.replace(/\D/g, '') || null,
    },
    ...publicOperation(shop),
    services,
    products,
    queue: await publicSnapshot(shop),
  };
}

/**
 * Depois de qualquer mudança: recalcula, dispara avisos de proximidade e avisa
 * todas as telas pela sala da barbearia.
 */
export async function afterChange(shop: Shop, opts: { justJoinedId?: number } = {}) {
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
      // O 1º da fila já sabe que é o próximo: também não recebe o "almost", só o "called".
      if (near || est.position === 1) await prisma.queueEntry.update({ where: { id: e.id }, data: { notifiedAt: new Date() } });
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

const lastTick = new Map<string, string>();

/**
 * A espera diminui com o relógio, mesmo sem ninguém mexer na fila: recalcula para as
 * barbearias com tela aberta e avisa só quando algum número mudou. Não envia mensagens.
 */
export async function tickQueues() {
  const slugs = watchedShops();
  for (const slug of lastTick.keys()) if (!slugs.includes(slug)) lastTick.delete(slug);
  if (!slugs.length) return;
  const shops = await prisma.shop.findMany({ where: { slug: { in: slugs }, status: 'active' } });
  for (const shop of shops) {
    const queue = await publicSnapshot(shop);
    const key = JSON.stringify(queue);
    if (lastTick.get(shop.slug) === key) continue;
    lastTick.set(shop.slug, key);
    emitToShop(shop.slug, 'queue:updated', queue);
  }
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
    beforeMin: s.beforeMin,
    pauseMin: s.pauseMin,
  }));
}

/** Produtos do carrinho: confere se existem, estão ativos e têm estoque (a baixa é na cobrança). */
export async function loadProducts(shopId: number, lines: { productId: number; qty: number }[]) {
  const merged = new Map<number, number>();
  for (const l of lines) merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.qty);
  if (!merged.size) return [];
  const products = await prisma.product.findMany({ where: { shopId, active: true, id: { in: [...merged.keys()] } } });
  return [...merged].map(([id, qty]) => {
    const p = products.find((x) => x.id === id);
    if (!p) throw new AppError(400, 'Produto indisponível');
    if (p.stockQty < qty) {
      throw new AppError(409, p.stockQty ? `Só temos ${p.stockQty} de ${p.name} em estoque` : `${p.name} está esgotado`);
    }
    return { type: 'product' as const, refId: p.id, nameSnapshot: p.name, priceCents: p.priceCents, durationMin: 0, qty };
  });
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
    status: viewStatus(entry),
    processingUntil: entry.processingUntil,
    position: est?.position ?? null,
    waitMin: est?.waitMin ?? null,
    staffName: entry.staff?.name ?? null,
    items: entry.items.map((i) => ({ type: i.type, refId: i.refId, name: i.nameSnapshot, priceCents: i.priceCents, qty: i.qty })),
    totalCents: entryTotal(entry),
    pix: await pendingPix(entry.id),
  };
}

/** Pix gerado no fim do atendimento e ainda não pago: o cliente vê o QR na página dele. */
async function pendingPix(entryId: number) {
  const c = await prisma.pixCharge.findFirst({
    where: { queueEntryId: entryId, status: 'pending', expiresAt: { gt: new Date() } },
    orderBy: { id: 'desc' },
  });
  return c ? { id: c.id, amountCents: c.amountCents, qrCode: c.qrCode, qrBase64: c.qrBase64, expiresAt: c.expiresAt } : null;
}

export async function joinQueue(
  shop: Shop,
  customerId: number,
  serviceIds: number[],
  products: { productId: number; qty: number }[] = [],
) {
  if (!shop.queueOpen) throw new AppError(409, 'A fila está fechada no momento');
  if (await findActiveFor(shop, customerId)) throw new AppError(409, 'Você já está na fila');
  // Produtos escolhidos junto com o serviço são cobrados no fim do atendimento.
  const items = [...(await loadServices(shop.id, serviceIds)), ...(await loadProducts(shop.id, products))];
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
  const pending = await prisma.pixCharge.findMany({
    where: { shopId: shop.id, status: 'pending', expiresAt: { gt: new Date() }, queueEntryId: { in: c.entries.map((e) => e.id) } },
    select: { id: true, queueEntryId: true, amountCents: true },
  });
  const map = (e: FullEntry) => ({
    id: e.id,
    /** Pix automático gerado ao finalizar, esperando o cliente pagar */
    pixPending: pending.find((p) => p.queueEntryId === e.id) ?? null,
    name: entryName(e),
    phone: entryPhone(e),
    status: viewStatus(e),
    processingUntil: e.processingUntil,
    /** Minutos da próxima pausa prevista (química), ou null */
    nextPauseMin: nextPause(entryPhases(e), e.pausesDone),
    /** Quanto o barbeiro fica preso até a primeira pausa ou o fim */
    firstWorkMin: entryPhases(e)[0],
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
  // Situação de cada barbeiro agora: livre, chamando alguém ou em atendimento.
  const staff = await prisma.staff.findMany({
    where: { shopId: shop.id, active: true, attends: true },
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true },
  });
  const team = staff.map((s) => {
    const current = c.entries.find((e) => e.staffId === s.id && e.status !== 'waiting' && !e.processingUntil);
    return {
      id: s.id,
      name: s.name,
      state: current ? (current.status === 'called' ? 'calling' : 'in_service') : 'free',
      customer: current ? entryName(current) : null,
      /** Clientes dele com o produto agindo */
      processing: c.entries.filter((e) => e.staffId === s.id && e.processingUntil).length,
    };
  });

  return {
    shop: {
      name: shop.name,
      slug: shop.slug,
      queueOpen: shop.queueOpen,
      ...pauseInfo(shop),
      primaryColor: shop.primaryColor,
      logoUrl: shop.logoUrl,
      acceptedPayments: acceptedPayments(shop),
      /** Mercado Pago conectado: aparece "Pix automático (QR Code)" ao finalizar */
      pixAuto: !!shop.mpAccessToken,
      schedule: scheduleStatus(shop),
    },
    team,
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

const currentOf = (shop: Shop, staff: Staff) =>
  prisma.queueEntry.findFirst({
    where: { shopId: shop.id, staffId: staff.id, queueDate: todayIn(shop.timezone), ...OCCUPIES },
    include: entryInclude,
  });

export async function callNext(shop: Shop, staff: Staff) {
  const busy = await currentOf(shop, staff);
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

/** Produto agindo: o cliente espera na barbearia e o barbeiro fica livre. */
export async function startProcessing(shop: Shop, id: number, minutes: number) {
  await getEntry(shop, id);
  const now = new Date();
  const { count } = await prisma.queueEntry.updateMany({
    where: { id, status: 'in_service', processingUntil: null },
    data: { processingStartedAt: now, processingUntil: new Date(now.getTime() + minutes * 60_000) },
  });
  if (!count) throw new AppError(409, 'Só dá para pausar um cliente em atendimento');
  await afterChange(shop);
}

/** Mais ou menos tempo de produto. Se já venceu, o acréscimo conta a partir de agora. */
export async function adjustProcessing(shop: Shop, id: number, delta: number) {
  const entry = await getEntry(shop, id);
  if (entry.status !== 'in_service' || !entry.processingUntil) throw new AppError(409, 'Este cliente não está com produto agindo');
  const now = Date.now();
  const until = new Date(Math.max(now, Math.max(now, entry.processingUntil.getTime()) + delta * 60_000));
  // Condicional: se alguém retomou nesse meio tempo, a pausa não volta.
  await prisma.queueEntry.updateMany({ where: { id, processingUntil: { not: null } }, data: { processingUntil: until } });
  await afterChange(shop);
}

/** Tempo em que retomar desfaz um toque errado em "Produto agindo", sem gastar a pausa. */
const UNDO_MS = 60_000;

/** Volta a atender quem estava com o produto agindo. Outro barbeiro pode assumir e vira o responsável. */
export async function resumeService(shop: Shop, staff: Staff, id: number) {
  const entry = await getEntry(shop, id);
  if (entry.status !== 'in_service' || !entry.processingUntil) throw new AppError(409, 'Este cliente não está com produto agindo');
  const busy = await currentOf(shop, staff);
  if (busy) throw new AppError(409, `Finalize ${entryName(busy)} antes de retomar ${entryName(entry)}`);
  const now = new Date();
  const undo = entry.processingUntil > now && now.getTime() - (entry.processingStartedAt?.getTime() ?? 0) < UNDO_MS;
  const { count } = await prisma.queueEntry.updateMany({
    where: { id, status: 'in_service', processingUntil: { not: null } },
    data: {
      processingStartedAt: null,
      processingUntil: null,
      staffId: staff.id,
      ...(undo ? {} : { pausesDone: { increment: 1 }, resumedAt: now }),
    },
  });
  if (!count) throw new AppError(409, 'Este cliente já foi retomado');
  await afterChange(shop);
}

export interface FinishInput {
  discountCents: number;
  payments: { method: PaymentMethod; amountCents: number }[];
}

export type FinishPayment = { method: PaymentMethod; amountCents: number; externalId?: string | null };

export async function getFinishable(shop: Shop, id: number) {
  const entry = await getEntry(shop, id);
  if (entry.status !== 'in_service' && entry.status !== 'called') {
    throw new AppError(409, 'Este atendimento não está em andamento');
  }
  return entry;
}

/** Confere desconto, formas aceitas e se os pagamentos fecham o total. */
export function checkFinish(shop: Shop, entry: FullEntry, input: FinishInput) {
  const subtotal = entryTotal(entry);
  const discount = Math.min(Math.max(0, input.discountCents), subtotal);
  const total = subtotal - discount;
  const paid = input.payments.reduce((s, p) => s + p.amountCents, 0);
  if (input.payments.some((p) => p.amountCents <= 0)) throw new AppError(400, 'Valor de pagamento inválido');
  assertAccepted(shop, input.payments.map((p) => p.method));
  if (paid !== total) {
    throw new AppError(400, `Pagamentos (${brl(paid)}) não batem com o total (${brl(total)})`);
  }
  return { subtotal, discount, total };
}

/** Produtos do atendimento ainda em estoque (antes de gerar um Pix que depois não poderia fechar). */
export async function assertEntryStock(shop: Shop, entry: FullEntry) {
  for (const i of entry.items.filter((x) => x.type === 'product')) {
    const p = await prisma.product.findFirst({ where: { id: i.refId, shopId: shop.id }, select: { stockQty: true } });
    if (!p || p.stockQty < i.qty) throw new AppError(409, `Estoque insuficiente de ${i.nameSnapshot}`);
  }
}

/** Manda a chave Pix da barbearia no WhatsApp do cliente, com o valor a pagar. */
export async function sendPixKey(shop: Shop, id: number, input: { amountCents: number; phone?: string }) {
  const entry = await getFinishable(shop, id);
  if (!shop.pixKey) throw new AppError(409, 'Cadastre a chave Pix em Configurações > Dados da conta');
  if (input.amountCents > entryTotal(entry)) throw new AppError(400, 'O valor do Pix passa do total do atendimento');
  // O número do cadastro vale mais que o digitado: evita mandar para outra pessoa por engano.
  const phone = entryPhone(entry) ?? normalizePhone(input.phone ?? '');
  if (!phone) throw new AppError(400, 'Informe o WhatsApp do cliente');
  // Sem isso o barbeiro veria "enviada" e a falha só apareceria depois, em Mensagens enviadas.
  if (process.env.MESSAGE_PROVIDER !== 'console' && (!shop.sendapiInstance || !shop.sendapiToken || shop.whatsappStatus === 'DISCONNECTED')) {
    throw new AppError(409, 'O WhatsApp da barbearia não está conectado. Mostre ou copie a chave para o cliente.');
  }
  await enqueuePixKey(shop, phone, { nome: entryName(entry).split(' ')[0], valor: brl(input.amountCents) }, entry.id);
  return { ok: true, phone };
}

export async function finishService(shop: Shop, staff: Staff, id: number, input: FinishInput) {
  const entry = await getFinishable(shop, id);
  const { subtotal, discount, total } = checkFinish(shop, entry, input);
  await completeFinish(shop, staff.id, entry, { subtotal, discount, total }, input.payments);
}

/**
 * Fecha o atendimento: venda, pagamentos (no caixa aberto ou no próximo), baixa de estoque e recibo.
 * `strictStock: false` é para o Pix já pago: o dinheiro entrou, então a venda fecha mesmo sem estoque.
 */
export async function completeFinish(
  shop: Shop,
  staffId: number,
  entry: FullEntry,
  amounts: { subtotal: number; discount: number; total: number },
  payments: FinishPayment[],
  opts: { strictStock?: boolean } = {},
) {
  const strictStock = opts.strictStock ?? true;
  const id = entry.id;
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // Com o caixa aberto, o recebimento entra nele; fechado, entra no próximo que abrir.
    const cash = await tx.cashSession.findFirst({ where: { shopId: shop.id, closedAt: null }, select: { id: true } });
    const sale = await tx.sale.create({
      data: {
        shopId: shop.id,
        queueEntryId: id,
        subtotalCents: amounts.subtotal,
        discountCents: amounts.discount,
        totalCents: amounts.total,
        createdById: staffId,
      },
    });
    if (payments.length) {
      await tx.payment.createMany({
        data: payments.map((p) => ({
          shopId: shop.id,
          queueEntryId: id,
          saleId: sale.id,
          cashSessionId: cash?.id ?? null,
          method: p.method,
          amountCents: p.amountCents,
          externalId: p.externalId ?? null,
          paidAt: now,
        })),
      });
    }
    // Produtos pedidos junto com o serviço: baixa o estoque na cobrança.
    for (const i of entry.items.filter((x) => x.type === 'product')) {
      const { count } = await tx.product.updateMany({
        where: { id: i.refId, shopId: shop.id, stockQty: { gte: i.qty } },
        data: { stockQty: { decrement: i.qty } },
      });
      if (!count && strictStock) throw new AppError(409, `Estoque insuficiente de ${i.nameSnapshot}`);
      if (!count) await tx.product.updateMany({ where: { id: i.refId, shopId: shop.id }, data: { stockQty: 0 } });
    }
    await tx.queueEntry.update({
      where: { id },
      data: {
        status: 'done',
        processingStartedAt: null,
        processingUntil: null,
        finishedAt: now,
        startedAt: entry.startedAt ?? entry.calledAt ?? now,
        staffId: entry.staffId ?? staffId,
      },
    });
  });

  await enqueueMessage(
    shop,
    'receipt',
    entryPhone(entry),
    { nome: entryName(entry).split(' ')[0], total: brl(amounts.total) },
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

/**
 * Abre ou fecha a fila à mão. Com `pause`, fechar vira uma pausa (ex.: almoço): o cliente
 * fica sabendo que é temporário e vê o motivo, se a equipe informou.
 */
export async function setQueueOpen(shop: Shop, open: boolean, opts: { pause?: boolean; reason?: string | null } = {}) {
  const paused = !open && !!opts.pause;
  const reason = paused ? opts.reason?.trim() || null : null;
  const wasPaused = !shop.queueOpen && shop.pausedAt != null;
  // Abrir, fechar, pausar ou trocar o motivo começa um novo período para a resposta automática.
  const changed = open !== shop.queueOpen || paused !== wasPaused || (paused && reason !== shop.pauseReason);
  await prisma.shop.update({
    where: { id: shop.id },
    data: {
      queueOpen: open,
      pausedAt: paused ? (wasPaused ? shop.pausedAt : new Date()) : null,
      pauseReason: reason,
      ...(changed ? { queueOpenChangedAt: new Date() } : {}),
    },
  });
  await afterChange(shop);
  emitToShop(shop.slug, 'shop:updated', {});
}

/**
 * Abre e fecha a fila pelo horário cadastrado. Só age quando chega um horário de
 * abrir ou fechar (o estado desejado muda); assim, quem mexe na chave à mão
 * manda até o próximo horário. Quem já está na fila continua sendo atendido.
 */
export async function applySchedule(shop: Shop, now = new Date()) {
  if (!shop.autoSchedule) return false;
  const st = scheduleStatus(shop, now);
  if (!st || st.withinHours === shop.autoAppliedOpen) return false;
  const change = shop.queueOpen !== st.withinHours;
  // Horário de abrir ou fechar encerra qualquer pausa (pausada no fim do dia vira "fechada").
  const endsPause = shop.pausedAt != null;
  await prisma.shop.update({
    where: { id: shop.id },
    data: {
      autoAppliedOpen: st.withinHours,
      ...(change ? { queueOpen: st.withinHours } : {}),
      ...(change || endsPause ? { queueOpenChangedAt: new Date(), pausedAt: null, pauseReason: null } : {}),
    },
  });
  if (change || endsPause) {
    await afterChange(shop);
    emitToShop(shop.slug, 'shop:updated', {});
  }
  return change;
}

export async function applySchedules(now = new Date()) {
  const shops = await prisma.shop.findMany({ where: { autoSchedule: true, status: 'active' } });
  for (const shop of shops) await applySchedule(shop, now);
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
