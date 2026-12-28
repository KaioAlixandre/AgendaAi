import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireCustomer } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import * as queue from '../queue/service.js';

const HISTORY_SIZE = 20;

/** Perfil do cliente: dados da conta e o que ele já fez na barbearia. */
export async function profileRoutes(app: FastifyInstance) {
  app.get('/customer/me', async (req) => {
    const id = await requireCustomer(req);
    const customer = await prisma.customer.findUnique({ where: { id }, select: { name: true, phone: true } });
    if (!customer) throw new AppError(401, 'Faça login para continuar');
    return customer;
  });

  app.put('/customer/me', async (req) => {
    const id = await requireCustomer(req);
    const { name } = z
      .object({ name: z.string().trim().min(2, 'Informe seu nome').max(80, 'Use um nome de até 80 letras') })
      .parse(req.body);
    return prisma.customer.update({ where: { id }, data: { name }, select: { name: true, phone: true } });
  });

  // Atendimentos finalizados e pedidos retirados nesta barbearia, do mais novo para o mais antigo.
  app.get('/shops/:slug/history/me', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug } = z.object({ slug: z.string() }).parse(req.params);
    const shop = await queue.getShopBySlug(slug);
    const [entries, orders] = await Promise.all([
      prisma.queueEntry.findMany({
        where: { shopId: shop.id, customerId, status: 'done' },
        include: { items: true, staff: { select: { name: true } }, sales: { where: { refundedAt: null }, select: { totalCents: true } } },
        orderBy: { id: 'desc' },
        take: HISTORY_SIZE,
      }),
      prisma.productOrder.findMany({
        where: { shopId: shop.id, customerId, status: 'done' },
        include: { items: true },
        orderBy: { id: 'desc' },
        take: HISTORY_SIZE,
      }),
    ]);
    const label = (i: { nameSnapshot: string; qty: number }) => (i.qty > 1 ? `${i.qty}× ${i.nameSnapshot}` : i.nameSnapshot);
    const history = [
      ...entries.map((e) => ({
        key: `a${e.id}`,
        type: 'visit' as const,
        date: e.finishedAt ?? e.joinedAt,
        staffName: e.staff?.name ?? null,
        items: e.items.map(label),
        totalCents: e.sales.length
          ? e.sales.reduce((s, x) => s + x.totalCents, 0)
          : e.items.reduce((s, i) => s + i.priceCents * i.qty, 0),
      })),
      ...orders.map((o) => ({
        key: `p${o.id}`,
        type: 'order' as const,
        date: o.closedAt ?? o.createdAt,
        staffName: null,
        items: o.items.map(label),
        totalCents: o.totalCents,
      })),
    ];
    history.sort((a, b) => b.date.getTime() - a.date.getTime());
    return { history }; // até HISTORY_SIZE atendimentos e HISTORY_SIZE pedidos
  });
}
