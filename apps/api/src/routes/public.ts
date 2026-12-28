import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireCustomer } from '../lib/auth.js';
import * as queue from '../queue/service.js';
import { prisma } from '../lib/prisma.js';

/** Recarregar a página dentro desse intervalo não conta como novo acesso. */
const VISIT_DEDUP_MS = 10 * 60_000;

const slugParams = z.object({ slug: z.string() });
const servicesBody = z.object({ serviceIds: z.array(z.number().int().positive()).min(1) });
const productLines = z
  .array(z.object({ productId: z.number().int().positive(), qty: z.number().int().min(1).max(20) }))
  .max(30)
  .default([]);

export async function publicRoutes(app: FastifyInstance) {
  // Página pública da barbearia: dados, serviços e fila (sem login).
  app.get('/shops/:slug', async (req) => {
    const { slug } = slugParams.parse(req.params);
    return queue.publicShop(await queue.getShopBySlug(slug));
  });

  // Acesso à página (relatório de engajamento). visitorId é aleatório, gerado no navegador.
  app.post('/shops/:slug/visit', async (req) => {
    const { slug } = slugParams.parse(req.params);
    const { visitorId } = z.object({ visitorId: z.string().regex(/^[a-zA-Z0-9-]{8,40}$/) }).parse(req.body);
    const shop = await queue.getShopBySlug(slug);
    const recent = await prisma.pageVisit.findFirst({
      where: { shopId: shop.id, visitorId, createdAt: { gte: new Date(Date.now() - VISIT_DEDUP_MS) } },
      select: { id: true },
    });
    if (!recent) await prisma.pageVisit.create({ data: { shopId: shop.id, visitorId } });
    return { ok: true };
  });

  app.get('/shops/:slug/queue/me', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug } = slugParams.parse(req.params);
    return { entry: await queue.myEntry(await queue.getShopBySlug(slug), customerId) };
  });

  app.post('/shops/:slug/queue', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug } = slugParams.parse(req.params);
    const { serviceIds, products } = servicesBody.extend({ products: productLines }).parse(req.body);
    return { entry: await queue.joinQueue(await queue.getShopBySlug(slug), customerId, serviceIds, products) };
  });

  app.put('/shops/:slug/queue/me', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug } = slugParams.parse(req.params);
    const { serviceIds } = servicesBody.parse(req.body);
    return { entry: await queue.changeMyServices(await queue.getShopBySlug(slug), customerId, serviceIds) };
  });

  app.delete('/shops/:slug/queue/me', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug } = slugParams.parse(req.params);
    await queue.leaveQueue(await queue.getShopBySlug(slug), customerId);
    return { ok: true };
  });
}
