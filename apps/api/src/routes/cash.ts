import type { FastifyInstance } from 'fastify';
import type { CashSession, PaymentMethod, Prisma, Shop } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import { assertAccepted } from '../lib/operation.js';
import { startOfTodayIn } from '../lib/date.js';
import { emitToShop } from '../lib/realtime.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });
const cents = z.number().int().min(0).max(100_000_00);
const METHODS: PaymentMethod[] = ['pix_manual', 'cash', 'debit', 'credit', 'pix_auto'];

const paymentsSchema = z
  .array(
    z.object({
      method: z.enum(['cash', 'debit', 'credit', 'pix_manual']),
      amountCents: z.number().int().positive('Valor de pagamento inválido'),
    }),
  )
  .min(1, 'Informe a forma de pagamento');

const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const findOpen = (shopId: number) =>
  prisma.cashSession.findFirst({ where: { shopId, closedAt: null }, orderBy: { openedAt: 'desc' } });

async function requireOpen(shopId: number) {
  const session = await findOpen(shopId);
  if (!session) throw new AppError(409, 'O caixa está fechado. Abra o caixa primeiro.');
  return session;
}

/**
 * Recebimentos que ainda não estão em nenhum caixa (atendimentos finalizados com o caixa fechado):
 * de hoje e depois do último fechamento. Entram no próximo caixa aberto.
 */
async function pendingWhere(shop: Shop): Promise<Prisma.PaymentWhereInput> {
  const last = await prisma.cashSession.findFirst({
    where: { shopId: shop.id, closedAt: { not: null } },
    orderBy: { closedAt: 'desc' },
  });
  const today = startOfTodayIn(shop.timezone);
  const since = last?.closedAt && last.closedAt > today ? last.closedAt : today;
  return { shopId: shop.id, cashSessionId: null, status: 'paid', paidAt: { gte: since } };
}

const paymentInclude = {
  sale: {
    include: {
      items: true,
      entry: {
        include: {
          items: true,
          customer: { select: { name: true } },
          staff: { select: { name: true } },
        },
      },
    },
  },
} satisfies Prisma.PaymentInclude;
type FullPayment = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

type RowKind = 'opening' | 'service' | 'sale' | 'withdrawal' | 'deposit';
interface Row {
  key: string;
  kind: RowKind;
  /** id da venda (para estornar) ou da movimentação. */
  id: number | null;
  at: Date;
  title: string;
  detail: string | null;
  methods: { method: PaymentMethod; amountCents: number }[];
  amountCents: number;
  refunded: boolean;
  by: string | null;
}

/** Tudo o que a tela do caixa mostra: totais, divisão por forma e movimentações. */
async function summary(session: CashSession) {
  const [payments, movements, staff] = await Promise.all([
    prisma.payment.findMany({ where: { cashSessionId: session.id }, include: paymentInclude, orderBy: { paidAt: 'asc' } }),
    prisma.cashMovement.findMany({ where: { cashSessionId: session.id }, orderBy: { createdAt: 'asc' } }),
    prisma.staff.findMany({ where: { shopId: session.shopId }, select: { id: true, name: true } }),
  ]);
  const staffName = (id: number | null | undefined) => staff.find((s) => s.id === id)?.name ?? null;

  const byMethod = Object.fromEntries(METHODS.map((m) => [m, 0])) as Record<PaymentMethod, number>;
  for (const p of payments) if (p.status === 'paid') byMethod[p.method] += p.amountCents;
  const totalCents = METHODS.reduce((s, m) => s + byMethod[m], 0);
  const depositsCents = movements.filter((m) => m.type === 'deposit').reduce((s, m) => s + m.amountCents, 0);
  const withdrawalsCents = movements.filter((m) => m.type === 'withdrawal').reduce((s, m) => s + m.amountCents, 0);
  const expectedCashCents = session.openingCents + byMethod.cash + depositsCents - withdrawalsCents;

  // Uma linha por venda (que pode ter sido paga em mais de uma forma).
  const bySale = new Map<string, FullPayment[]>();
  for (const p of payments) {
    const key = p.saleId ? `s${p.saleId}` : `p${p.id}`;
    bySale.set(key, [...(bySale.get(key) ?? []), p]);
  }
  const rows: Row[] = [
    {
      key: 'opening',
      kind: 'opening',
      id: null,
      at: session.openedAt,
      title: 'Abertura do caixa',
      detail: 'Troco inicial',
      methods: [{ method: 'cash', amountCents: session.openingCents }],
      amountCents: session.openingCents,
      refunded: false,
      by: staffName(session.openedById),
    },
  ];
  let servicesCount = 0;
  let salesCount = 0;
  for (const [key, list] of bySale) {
    const sale = list[0].sale;
    const refunded = list.every((p) => p.status === 'refunded');
    const amountCents = list.reduce((s, p) => s + p.amountCents, 0);
    const entry = sale?.entry;
    if (!refunded) {
      salesCount++;
      if (entry) servicesCount++;
    }
    rows.push({
      key,
      kind: entry ? 'service' : 'sale',
      id: sale?.id ?? null,
      at: list[0].paidAt,
      title: entry
        ? entry.items.map((i) => (i.qty > 1 ? `${i.qty}× ${i.nameSnapshot}` : i.nameSnapshot)).join(' + ')
        : 'Venda avulsa',
      detail: entry
        ? [entry.customer?.name ?? entry.guestName, entry.staff?.name].filter(Boolean).join(' · ')
        : (sale?.items ?? []).map((i) => `${i.qty}× ${i.nameSnapshot}`).join(', ') || null,
      methods: list.map((p) => ({ method: p.method, amountCents: p.amountCents })),
      amountCents,
      refunded,
      by: staffName(sale?.createdById),
    });
  }
  for (const m of movements) {
    rows.push({
      key: `m${m.id}`,
      kind: m.type,
      id: m.id,
      at: m.createdAt,
      title: m.type === 'withdrawal' ? 'Sangria' : 'Suprimento',
      detail: m.reason,
      methods: [{ method: 'cash', amountCents: m.amountCents }],
      amountCents: m.amountCents,
      refunded: false,
      by: staffName(m.createdById),
    });
  }
  rows.sort((a, b) => b.at.getTime() - a.at.getTime());

  return {
    id: session.id,
    openedAt: session.openedAt,
    openedBy: staffName(session.openedById),
    openingCents: session.openingCents,
    byMethod,
    totalCents,
    depositsCents,
    withdrawalsCents,
    expectedCashCents,
    servicesCount,
    salesCount,
    ticketCents: salesCount ? Math.round(totalCents / salesCount) : 0,
    rows,
  };
}

async function history(shopId: number) {
  const sessions = await prisma.cashSession.findMany({
    where: { shopId, closedAt: { not: null } },
    orderBy: { closedAt: 'desc' },
    take: 15,
  });
  if (!sessions.length) return [];
  const [totals, staff] = await Promise.all([
    prisma.payment.groupBy({
      by: ['cashSessionId'],
      where: { cashSessionId: { in: sessions.map((s) => s.id) }, status: 'paid' },
      _sum: { amountCents: true },
    }),
    prisma.staff.findMany({ where: { shopId }, select: { id: true, name: true } }),
  ]);
  const name = (id: number | null) => staff.find((s) => s.id === id)?.name ?? null;
  return sessions.map((s) => ({
    id: s.id,
    openedAt: s.openedAt,
    closedAt: s.closedAt,
    openedBy: name(s.openedById),
    closedBy: name(s.closedById),
    openingCents: s.openingCents,
    totalCents: totals.find((t) => t.cashSessionId === s.id)?._sum.amountCents ?? 0,
    expectedCents: s.expectedCents ?? 0,
    countedCents: s.countedCents ?? 0,
    differenceCents: (s.countedCents ?? 0) - (s.expectedCents ?? 0),
    notes: s.notes,
  }));
}

function checkPayments(payments: { amountCents: number }[], total: number) {
  const paid = payments.reduce((s, p) => s + p.amountCents, 0);
  if (paid !== total) throw new AppError(400, `Pagamentos (${brl(paid)}) não batem com o total (${brl(total)})`);
}

export async function cashRoutes(app: FastifyInstance) {
  /** Estado do caixa: aberto (com resumo) ou fechado (com os últimos fechamentos). */
  app.get('/panel/cash', async (req) => {
    const { shop, staff } = await requireStaff(req);
    const session = await findOpen(shop.id);
    const isOwner = staff.role === 'owner';
    if (session) return { open: true as const, session: await summary(session) };
    const pending = await prisma.payment.aggregate({ where: await pendingWhere(shop), _sum: { amountCents: true }, _count: true });
    return {
      open: false as const,
      pending: { count: pending._count, amountCents: pending._sum.amountCents ?? 0 },
      history: isOwner ? await history(shop.id) : [],
    };
  });

  app.post('/panel/cash/open', async (req) => {
    const { shop, staff } = await requireStaff(req);
    const { openingCents } = z.object({ openingCents: cents }).parse(req.body);
    const where = await pendingWhere(shop);
    await prisma.$transaction(async (tx) => {
      if (await tx.cashSession.findFirst({ where: { shopId: shop.id, closedAt: null } })) {
        throw new AppError(409, 'O caixa já está aberto');
      }
      const session = await tx.cashSession.create({ data: { shopId: shop.id, openedById: staff.id, openingCents } });
      await tx.payment.updateMany({ where, data: { cashSessionId: session.id } });
    });
    return { ok: true };
  });

  /** Sangria (tirar dinheiro da gaveta) ou suprimento (colocar). */
  app.post('/panel/cash/movements', async (req) => {
    const { shop, staff } = await requireStaff(req);
    const body = z
      .object({
        type: z.enum(['withdrawal', 'deposit']),
        amountCents: cents.refine((v) => v > 0, 'Informe o valor'),
        reason: z.string().trim().min(2, 'Informe o motivo').max(120),
      })
      .parse(req.body);
    const session = await requireOpen(shop.id);
    if (body.type === 'withdrawal') {
      const { expectedCashCents } = await summary(session);
      if (body.amountCents > expectedCashCents) {
        throw new AppError(409, `Só há ${brl(expectedCashCents)} em dinheiro no caixa`);
      }
    }
    await prisma.cashMovement.create({
      data: { ...body, shopId: shop.id, cashSessionId: session.id, createdById: staff.id },
    });
    return { ok: true };
  });

  /** Produtos ativos para a venda avulsa. */
  app.get('/panel/cash/products', async (req) => {
    const { shop } = await requireStaff(req);
    return prisma.product.findMany({
      where: { shopId: shop.id, active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, priceCents: true, stockQty: true, imageUrl: true },
    });
  });

  /** Venda avulsa: produtos sem atendimento. Baixa o estoque. */
  app.post('/panel/cash/sales', async (req) => {
    const { shop, staff } = await requireStaff(req);
    const body = z
      .object({
        items: z
          .array(z.object({ productId: z.number().int().positive(), qty: z.number().int().min(1).max(999) }))
          .min(1, 'Escolha pelo menos um produto'),
        discountCents: cents.default(0),
        payments: paymentsSchema,
        /** Pedido do app sendo cobrado (fecha junto com a venda). */
        orderId: z.number().int().positive().optional(),
      })
      .parse(req.body);
    const session = await requireOpen(shop.id);

    const ids = [...new Set(body.items.map((i) => i.productId))];
    const products = await prisma.product.findMany({ where: { id: { in: ids }, shopId: shop.id, active: true } });
    const lines = body.items.map((i) => {
      const p = products.find((x) => x.id === i.productId);
      if (!p) throw new AppError(400, 'Produto indisponível');
      return { product: p, qty: i.qty };
    });
    const subtotal = lines.reduce((s, l) => s + l.product.priceCents * l.qty, 0);
    const discount = Math.min(body.discountCents, subtotal);
    const total = subtotal - discount;
    checkPayments(body.payments, total);
    assertAccepted(shop, body.payments.map((p) => p.method));

    await prisma.$transaction(async (tx) => {
      for (const l of lines) {
        const { count } = await tx.product.updateMany({
          where: { id: l.product.id, stockQty: { gte: l.qty } },
          data: { stockQty: { decrement: l.qty } },
        });
        if (!count) throw new AppError(409, `Estoque insuficiente de ${l.product.name}`);
      }
      const sale = await tx.sale.create({
        data: {
          shopId: shop.id,
          subtotalCents: subtotal,
          discountCents: discount,
          totalCents: total,
          createdById: staff.id,
          items: {
            create: lines.map((l) => ({
              productId: l.product.id,
              nameSnapshot: l.product.name,
              priceCents: l.product.priceCents,
              qty: l.qty,
            })),
          },
        },
      });
      await tx.payment.createMany({
        data: body.payments.map((p) => ({
          shopId: shop.id,
          saleId: sale.id,
          cashSessionId: session.id,
          method: p.method,
          amountCents: p.amountCents,
        })),
      });
      if (body.orderId) {
        const { count } = await tx.productOrder.updateMany({
          where: { id: body.orderId, shopId: shop.id, status: 'pending' },
          data: { status: 'done', saleId: sale.id, closedAt: new Date() },
        });
        if (!count) throw new AppError(409, 'Esse pedido já foi cobrado ou cancelado');
      }
    });
    if (body.orderId) emitToShop(shop.slug, 'orders:updated', {});
    return { ok: true };
  });

  /** Estorno: os pagamentos deixam de contar e os produtos voltam ao estoque. Só no caixa aberto. */
  app.post('/panel/cash/sales/:id/refund', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const session = await requireOpen(shop.id);
    const sale = await prisma.sale.findFirst({ where: { id, shopId: shop.id }, include: { items: true, payments: true } });
    if (!sale) throw new AppError(404, 'Venda não encontrada');
    if (sale.refundedAt) throw new AppError(409, 'Essa venda já foi estornada');
    if (!sale.payments.length || sale.payments.some((p) => p.cashSessionId !== session.id)) {
      throw new AppError(409, 'Só dá para estornar vendas do caixa aberto');
    }
    await prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({ where: { saleId: id }, data: { status: 'refunded' } });
      await tx.sale.update({ where: { id }, data: { refundedAt: new Date() } });
      for (const i of sale.items) {
        if (i.productId) await tx.product.updateMany({ where: { id: i.productId }, data: { stockQty: { increment: i.qty } } });
      }
    });
    return { ok: true };
  });

  /** Fechamento: confere o dinheiro contado com o esperado e guarda a diferença. */
  app.post('/panel/cash/close', async (req) => {
    const { shop, staff } = await requireStaff(req, ['owner']);
    const body = z.object({ countedCents: cents, notes: z.string().trim().max(500).optional().default('') }).parse(req.body);
    const session = await requireOpen(shop.id);
    const { expectedCashCents } = await summary(session);
    const { count } = await prisma.cashSession.updateMany({
      where: { id: session.id, closedAt: null },
      data: {
        closedAt: new Date(),
        closedById: staff.id,
        countedCents: body.countedCents,
        expectedCents: expectedCashCents,
        notes: body.notes || null,
      },
    });
    if (!count) throw new AppError(409, 'O caixa já foi fechado');
    return { ok: true, expectedCents: expectedCashCents, differenceCents: body.countedCents - expectedCashCents };
  });
}
