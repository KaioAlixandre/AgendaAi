import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { normalizePhone } from '../lib/phone.js';
import { todayIn } from '../lib/date.js';

const query = z.object({
  period: z.enum(['all', 'day', 'month', 'year']).default('all'),
  /** YYYY-MM-DD; para mês e ano só o começo conta. Padrão: hoje no fuso da barbearia. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida')
    .optional(),
});

interface Row {
  key: string;
  customerId: number | null;
  name: string;
  phone: string | null;
  /** Tem conta no app (entrou pela fila online) ou só foi encaixe. */
  hasAccount: boolean;
  firstVisit: string | null;
  lastVisit: string | null;
  visitsAll: number;
  /** Métricas do período escolhido. */
  visits: number;
  totalCents: number;
  noShows: number;
}

export async function customerRoutes(app: FastifyInstance) {
  /**
   * Clientes da barbearia: todo mundo que já passou pela fila (com conta ou encaixe),
   * agrupado pelo telefone. Valores vêm dos serviços/produtos dos atendimentos finalizados.
   */
  app.get('/panel/customers', async (req) => {
    const { shop } = await requireStaff(req);
    const { period, date = todayIn(shop.timezone) } = query.parse(req.query);
    const prefix = period === 'day' ? date : period === 'month' ? date.slice(0, 7) : date.slice(0, 4);
    const inPeriod = (queueDate: string) => period === 'all' || queueDate.startsWith(prefix);

    const entries = await prisma.queueEntry.findMany({
      where: { shopId: shop.id, status: { in: ['done', 'no_show'] } },
      select: {
        customerId: true,
        guestName: true,
        guestPhone: true,
        status: true,
        queueDate: true,
        customer: { select: { name: true, phone: true } },
        items: { select: { priceCents: true, qty: true } },
      },
      orderBy: { joinedAt: 'asc' },
    });

    const rows = new Map<string, Row>();
    for (const e of entries) {
      const phone = e.customer?.phone ?? (e.guestPhone ? normalizePhone(e.guestPhone) ?? e.guestPhone : null);
      const name = (e.customer?.name ?? e.guestName ?? '').trim() || 'Cliente sem nome';
      const key = phone ? `p:${phone}` : `n:${name.toLowerCase()}`;
      let row = rows.get(key);
      if (!row) {
        row = {
          key,
          customerId: null,
          name,
          phone,
          hasAccount: false,
          firstVisit: null,
          lastVisit: null,
          visitsAll: 0,
          visits: 0,
          totalCents: 0,
          noShows: 0,
        };
        rows.set(key, row);
      }
      // O nome da conta vale mais que o digitado num encaixe.
      if (e.customerId) {
        row.customerId = e.customerId;
        row.hasAccount = true;
        row.name = name;
      }

      const counts = inPeriod(e.queueDate);
      if (e.status === 'no_show') {
        if (counts) row.noShows++;
        continue;
      }
      row.visitsAll++;
      row.firstVisit ??= e.queueDate;
      row.lastVisit = e.queueDate;
      if (counts) {
        row.visits++;
        row.totalCents += e.items.reduce((s, i) => s + i.priceCents * i.qty, 0);
      }
    }

    return { period, date, customers: [...rows.values()] };
  });
}
