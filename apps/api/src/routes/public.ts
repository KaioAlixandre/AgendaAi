import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireCustomer } from '../lib/auth.js';
import * as queue from '../queue/service.js';

const slugParams = z.object({ slug: z.string() });
const servicesBody = z.object({ serviceIds: z.array(z.number().int().positive()).min(1) });

export async function publicRoutes(app: FastifyInstance) {
  // Página pública da barbearia: dados, serviços e fila (sem login).
  app.get('/shops/:slug', async (req) => {
    const { slug } = slugParams.parse(req.params);
    return queue.publicShop(await queue.getShopBySlug(slug));
  });

  app.get('/shops/:slug/queue/me', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug } = slugParams.parse(req.params);
    return { entry: await queue.myEntry(await queue.getShopBySlug(slug), customerId) };
  });

  app.post('/shops/:slug/queue', async (req) => {
    const customerId = await requireCustomer(req);
    const { slug } = slugParams.parse(req.params);
    const { serviceIds } = servicesBody.parse(req.body);
    return { entry: await queue.joinQueue(await queue.getShopBySlug(slug), customerId, serviceIds) };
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
