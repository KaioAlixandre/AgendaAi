import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireCustomer, requireStaff } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import { emitToShop } from '../lib/realtime.js';
import { startOfTodayIn } from '../lib/date.js';
import * as queue from '../queue/service.js';

/**
 * Pedidos de produtos feitos pelo cliente no app (sem serviço): ele retira e paga na
 * barbearia. A equipe cobra pelo Caixa, o que baixa o estoque e fecha o pedido.
 */

const slugParams = z.object({ slug: z.string() });
const idParams = z.object({ id: z.coerce.number().int().positive() });
const MAX_PENDING = 3;

const orderInclude = { items: true } satisfies Prisma.ProductOrderInclude;
type FullOrder = Prisma.ProductOrderGetPayload<{ include: typeof orderInclude }>;

const toClient = (o: FullOrder) => ({
  id: o.id,
  status: o.status,
  totalCents: o.totalCents,
  createdAt: o.createdAt,
  items: o.items.map((i) => ({ productId: i.productId, name: i.nameSnapshot, priceCents: i.priceCents, qty: i.qty })),
});

export async function orderRoutes(app: FastifyInstance) {
  // ---- cliente
  app.post('/shops/:slug/orders', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug } = slugParams.parse(req.params);
    const { items } = z
      .object({
        items: z
          .array(z.object({ productId: z.number().int().positive(), qty: z.number().int().min(1).max(20) }))
          .min(1, 'Escolha pelo menos um produto')
          .max(30),
      })
      .parse(req.body);
    const shop = await queue.getShopBySlug(slug);
    const pending = await prisma.productOrder.count({ where: { shopId: shop.id, customerId, status: 'pending' } });
    if (pending >= MAX_PENDING) throw new AppError(409, 'Você já tem pedidos esperando retirada. Retire ou cancele antes de fazer outro.');
    const lines = await queue.loadProducts(shop.id, items);
    const order = await prisma.productOrder.create({
      data: {
        shopId: shop.id,
        customerId,
        totalCents: lines.reduce((s, l) => s + l.priceCents * l.qty, 0),
        items: {
          create: lines.map((l) => ({ productId: l.refId, nameSnapshot: l.nameSnapshot, priceCents: l.priceCents, qty: l.qty })),
        },
      },
      include: orderInclude,
    });
    emitToShop(shop.slug, 'orders:updated', {});
    return { order: toClient(order) };
  });

  // Pedidos do cliente nesta barbearia: os que esperam retirada e os de hoje.
  app.get('/shops/:slug/orders/me', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug } = slugParams.parse(req.params);
    const shop = await queue.getShopBySlug(slug);
    const orders = await prisma.productOrder.findMany({
      where: {
        shopId: shop.id,
        customerId,
        OR: [{ status: 'pending' }, { createdAt: { gte: startOfTodayIn(shop.timezone) } }],
      },
      include: orderInclude,
      orderBy: { id: 'desc' },
      take: 10,
    });
    return { orders: orders.map(toClient) };
  });

  app.delete('/shops/:slug/orders/:id', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug, id } = slugParams.merge(idParams).parse(req.params);
    const shop = await queue.getShopBySlug(slug);
    const { count } = await prisma.productOrder.updateMany({
      where: { id, shopId: shop.id, customerId, status: 'pending' },
      data: { status: 'cancelled', closedAt: new Date() },
    });
    if (!count) throw new AppError(409, 'Esse pedido não pode mais ser cancelado');
    emitToShop(shop.slug, 'orders:updated', {});
    return { ok: true };
  });

  // ---- painel
  app.get('/panel/orders', async (req) => {
    const { shop } = await requireStaff(req);
    const orders = await prisma.productOrder.findMany({
      where: { shopId: shop.id, status: 'pending' },
      include: { ...orderInclude, customer: { select: { name: true, phone: true } } },
      orderBy: { id: 'asc' },
    });
    return orders.map((o) => ({ ...toClient(o), customer: o.customer }));
  });

  app.post('/panel/orders/:id/cancel', async (req) => {
    const { shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    const { count } = await prisma.productOrder.updateMany({
      where: { id, shopId: shop.id, status: 'pending' },
      data: { status: 'cancelled', closedAt: new Date() },
    });
    if (!count) throw new AppError(409, 'Esse pedido já foi cobrado ou cancelado');
    emitToShop(shop.slug, 'orders:updated', {});
    return { ok: true };
  });
}
