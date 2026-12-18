import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { normalizePhone } from '../lib/phone.js';
import { AppError } from '../lib/errors.js';
import * as queue from '../queue/service.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });

export async function panelRoutes(app: FastifyInstance) {
  app.get('/panel/me', async (req) => {
    const { staff, shop } = await requireStaff(req);
    return {
      staff: { id: staff.id, name: staff.name, role: staff.role },
      shop: { name: shop.name, slug: shop.slug, primaryColor: shop.primaryColor },
    };
  });

  app.get('/panel/queue', async (req) => {
    const { shop } = await requireStaff(req);
    return queue.panelQueue(shop);
  });

  app.get('/panel/services', async (req) => {
    const { shop } = await requireStaff(req);
    return prisma.service.findMany({
      where: { shopId: shop.id, active: true },
      orderBy: [{ sort: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, priceCents: true, durationMin: true },
    });
  });

  app.post('/panel/queue/next', async (req) => {
    const { staff, shop } = await requireStaff(req);
    return queue.callNext(shop, staff);
  });

  app.post('/panel/queue/:id/start', async (req) => {
    const { staff, shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    await queue.startService(shop, staff, id);
    return { ok: true };
  });

  app.post('/panel/queue/:id/finish', async (req) => {
    const { staff, shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    const body = z
      .object({
        discountCents: z.number().int().min(0).default(0),
        payments: z.array(
          z.object({
            method: z.enum(['cash', 'debit', 'credit', 'pix_manual']),
            amountCents: z.number().int().positive(),
          }),
        ),
      })
      .parse(req.body);
    await queue.finishService(shop, staff, id, body);
    return { ok: true };
  });

  app.post('/panel/queue/:id/no-show', async (req) => {
    const { shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    await queue.markNoShow(shop, id);
    return { ok: true };
  });

  app.post('/panel/queue/manual', async (req) => {
    const { shop } = await requireStaff(req);
    const body = z
      .object({
        name: z.string().trim().min(1, 'Informe o nome'),
        phone: z.string().optional().default(''),
        serviceIds: z.array(z.number().int().positive()).min(1, 'Escolha pelo menos um serviço'),
      })
      .parse(req.body);
    let phone: string | null = null;
    if (body.phone.trim()) {
      phone = normalizePhone(body.phone);
      if (!phone) throw new AppError(400, 'WhatsApp inválido');
    }
    return queue.addManual(shop, { name: body.name, phone, serviceIds: body.serviceIds });
  });

  app.patch('/panel/shop/queue-open', async (req) => {
    const { shop } = await requireStaff(req);
    const { open } = z.object({ open: z.boolean() }).parse(req.body);
    await queue.setQueueOpen(shop, open);
    return { ok: true };
  });
}
