import type { FastifyInstance } from 'fastify';
import type { PaymentMethod, Shop } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { todayIn } from '../lib/date.js';
import {
  lastDays,
  localParts,
  percentChange,
  periodRange,
  rangeWhere,
  type PeriodRange,
  type ReportPeriod,
} from '../lib/report-period.js';

/**
 * Relatórios da barbearia (só o dono). Tudo no fuso da barbearia.
 * Faturamento = pagamentos recebidos (estornos não contam).
 */

const METHODS: PaymentMethod[] = ['pix_manual', 'pix_auto', 'cash', 'debit', 'credit'];

const periodQuery = z.object({
  period: z.enum(['all', 'daily', 'weekly', 'monthly', 'yearly']).default('all'),
  day: z.coerce.number().int().min(1).max(31).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(2020).max(2100).optional(),
});

function rangeFrom(shop: Shop, query: unknown, allowed?: ReportPeriod[]): PeriodRange {
  const q = periodQuery.parse(query);
  const period = allowed && !allowed.includes(q.period) ? 'all' : q.period;
  return periodRange(period, q, shop.timezone);
}

/** Faturamento, vendas, atendimentos e ticket médio num intervalo. */
async function revenueMetrics(shop: Shop, r: { start: Date | null; end: Date | null }) {
  const [payments, servicesDone] = await Promise.all([
    prisma.payment.findMany({
      where: { shopId: shop.id, status: 'paid', paidAt: rangeWhere(r) },
      select: { id: true, saleId: true, method: true, amountCents: true },
    }),
    prisma.queueEntry.count({ where: { shopId: shop.id, status: 'done', finishedAt: rangeWhere(r) } }),
  ]);
  const byMethod = Object.fromEntries(METHODS.map((m) => [m, 0])) as Record<PaymentMethod, number>;
  const sales = new Set<string>();
  let revenueCents = 0;
  for (const p of payments) {
    revenueCents += p.amountCents;
    byMethod[p.method] += p.amountCents;
    sales.add(p.saleId ? `s${p.saleId}` : `p${p.id}`);
  }
  const salesCount = sales.size;
  return {
    revenueCents,
    salesCount,
    servicesDone,
    ticketCents: salesCount ? Math.round(revenueCents / salesCount) : 0,
    byMethod,
  };
}

/** Atendimentos finalizados no intervalo cujo pagamento não foi estornado. */
function doneEntries(shop: Shop, r: { start: Date | null; end: Date | null }) {
  return prisma.queueEntry.findMany({
    where: { shopId: shop.id, status: 'done', finishedAt: rangeWhere(r) },
    select: {
      staffId: true,
      items: { select: { type: true, refId: true, nameSnapshot: true, priceCents: true, qty: true } },
      sales: { select: { totalCents: true, refundedAt: true } },
    },
  });
}

interface RankRow {
  name: string;
  qty: number;
  revenueCents: number;
}

function rank(map: Map<string, RankRow>) {
  const rows = [...map.values()].sort((a, b) => b.qty - a.qty || b.revenueCents - a.revenueCents);
  const totalQty = rows.reduce((s, r) => s + r.qty, 0);
  return rows.slice(0, 20).map((r) => ({ ...r, share: totalQty ? Math.round((r.qty / totalQty) * 1000) / 10 : 0 }));
}

function add(map: Map<string, RankRow>, key: string, name: string, qty: number, revenueCents: number) {
  const row = map.get(key) ?? { name, qty: 0, revenueCents: 0 };
  row.qty += qty;
  row.revenueCents += revenueCents;
  map.set(key, row);
}

export async function reportRoutes(app: FastifyInstance) {
  // Visão de hoje (comparada com ontem), status da fila, últimos 7 dias e destaques.
  app.get('/panel/reports/overview', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const today = periodRange('daily', {}, shop.timezone);
    // Meio-dia de ontem: imune a troca de horário de verão.
    const yesterdayStart = new Date(today.start!.getTime() - 12 * 3600_000);
    const yesterday = { start: periodRange('daily', localParts(shop.timezone, yesterdayStart), shop.timezone).start, end: today.start };
    const days = lastDays(shop.timezone, 7);
    const weekStart = periodRange('daily', (() => {
      const [y, m, d] = days[0].key.split('-').map(Number);
      return { year: y, month: m, day: d };
    })(), shop.timezone).start!;

    const [t, y, statusToday, weekPayments, weekDone, topService] = await Promise.all([
      revenueMetrics(shop, today),
      revenueMetrics(shop, yesterday),
      prisma.queueEntry.groupBy({
        by: ['status'],
        where: { shopId: shop.id, queueDate: todayIn(shop.timezone) },
        _count: true,
      }),
      prisma.payment.findMany({
        where: { shopId: shop.id, status: 'paid', paidAt: { gte: weekStart } },
        select: { paidAt: true, amountCents: true },
      }),
      prisma.queueEntry.findMany({
        where: { shopId: shop.id, status: 'done', finishedAt: { gte: weekStart } },
        select: { finishedAt: true },
      }),
      prisma.queueEntryItem.groupBy({
        by: ['nameSnapshot'],
        where: { type: 'service', entry: { shopId: shop.id, status: 'done' } },
        _sum: { qty: true },
        orderBy: { _sum: { qty: 'desc' } },
        take: 1,
      }),
    ]);

    const byDay = new Map(days.map((d) => [d.key, { ...d, revenueCents: 0, servicesDone: 0 }]));
    for (const p of weekPayments) {
      const row = byDay.get(localParts(shop.timezone, p.paidAt).key);
      if (row) row.revenueCents += p.amountCents;
    }
    for (const e of weekDone) {
      const row = e.finishedAt && byDay.get(localParts(shop.timezone, e.finishedAt).key);
      if (row) row.servicesDone++;
    }

    const status = Object.fromEntries(
      ['waiting', 'called', 'in_service', 'done', 'no_show', 'cancelled'].map((s) => [
        s,
        statusToday.find((x) => x.status === s)?._count ?? 0,
      ]),
    );

    return {
      today: {
        ...t,
        revenueChange: percentChange(t.revenueCents, y.revenueCents),
        servicesChange: percentChange(t.servicesDone, y.servicesDone),
        ticketChange: percentChange(t.ticketCents, y.ticketCents),
      },
      yesterday: { revenueCents: y.revenueCents, servicesDone: y.servicesDone },
      status,
      waitingNow: status.waiting + status.called,
      queueOpen: shop.queueOpen,
      week: [...byDay.values()],
      topService: topService[0] ? { name: topService[0].nameSnapshot, qty: topService[0]._sum.qty ?? 0 } : null,
    };
  });

  // Resumo de faturamento de um período + horários de pico (entradas na fila por hora).
  app.get('/panel/reports/summary', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const r = rangeFrom(shop, req.query, ['daily', 'weekly', 'monthly', 'yearly']);
    const [m, joined, noShow] = await Promise.all([
      revenueMetrics(shop, r),
      prisma.queueEntry.findMany({ where: { shopId: shop.id, joinedAt: rangeWhere(r) }, select: { joinedAt: true } }),
      prisma.queueEntry.count({ where: { shopId: shop.id, status: 'no_show', joinedAt: rangeWhere(r) } }),
    ]);
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, joined: 0 }));
    for (const e of joined) hours[localParts(shop.timezone, e.joinedAt).hour].joined++;
    // Só a faixa com movimento (de uma hora antes do primeiro a uma depois do último).
    const used = hours.filter((h) => h.joined > 0).map((h) => h.hour);
    const peakHours = used.length
      ? hours.slice(Math.max(0, Math.min(...used) - 1), Math.min(24, Math.max(...used) + 2))
      : [];
    return { label: r.label, ...m, joinedCount: joined.length, noShowCount: noShow, peakHours };
  });

  // Rankings: serviços, produtos ou barbeiros.
  app.get('/panel/reports/ranking', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { type } = z.object({ type: z.enum(['services', 'products', 'barbers']).default('services') }).parse(req.query);
    const r = rangeFrom(shop, req.query);
    const map = new Map<string, RankRow>();

    if (type === 'barbers') {
      const [entries, staff] = await Promise.all([
        doneEntries(shop, r),
        prisma.staff.findMany({ where: { shopId: shop.id }, select: { id: true, name: true } }),
      ]);
      for (const e of entries) {
        const revenue = e.sales.filter((s) => !s.refundedAt).reduce((s, x) => s + x.totalCents, 0);
        const name = staff.find((s) => s.id === e.staffId)?.name ?? 'Sem barbeiro';
        add(map, String(e.staffId ?? 0), name, 1, revenue);
      }
      return { label: r.label, rows: rank(map) };
    }

    const itemType = type === 'services' ? 'service' : 'product';
    const entries = await doneEntries(shop, r);
    for (const e of entries) {
      if (e.sales.length && e.sales.every((s) => s.refundedAt)) continue;
      for (const i of e.items) {
        if (i.type === itemType) add(map, String(i.refId), i.nameSnapshot, i.qty, i.priceCents * i.qty);
      }
    }
    if (type === 'products') {
      // Venda avulsa de produtos no caixa.
      const items = await prisma.saleItem.findMany({
        where: { sale: { shopId: shop.id, refundedAt: null, createdAt: rangeWhere(r) } },
        select: { productId: true, nameSnapshot: true, priceCents: true, qty: true },
      });
      for (const i of items) add(map, String(i.productId ?? i.nameSnapshot), i.nameSnapshot, i.qty, i.priceCents * i.qty);
    }
    return { label: r.label, rows: rank(map) };
  });

  // Engajamento: mensagens no WhatsApp, acessos à página e entradas na fila.
  app.get('/panel/reports/engagement', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const r = rangeFrom(shop, req.query, ['all', 'daily', 'monthly', 'yearly']);
    const where = { shopId: shop.id, createdAt: rangeWhere(r) };
    const [messages, people, visits, visitors, joined] = await Promise.all([
      prisma.inboundMessage.count({ where }),
      prisma.inboundMessage.groupBy({ by: ['phone'], where }),
      prisma.pageVisit.count({ where }),
      prisma.pageVisit.groupBy({ by: ['visitorId'], where }),
      prisma.queueEntry.count({ where: { shopId: shop.id, source: 'app', joinedAt: rangeWhere(r) } }),
    ]);
    return {
      label: r.label,
      whatsapp: { uniquePeople: people.length, totalMessages: messages },
      visits: { uniqueVisitors: visitors.length, totalAccesses: visits },
      joinedByApp: joined,
    };
  });
}
