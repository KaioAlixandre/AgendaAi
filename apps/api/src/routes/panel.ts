import type { FastifyInstance } from 'fastify';
import { acceptedPayments } from '../lib/operation.js';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { normalizePhone } from '../lib/phone.js';
import { AppError } from '../lib/errors.js';
import { shopPixKey } from '../lib/pix-key.js';
import * as queue from '../queue/service.js';
import { startPixFinish } from '../queue/pix.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });

export async function panelRoutes(app: FastifyInstance) {
  app.get('/panel/me', async (req) => {
    const { staff, shop } = await requireStaff(req);
    const failedMessagesToday = await prisma.notification.count({
      where: { shopId: shop.id, status: 'failed', createdAt: { gte: new Date(Date.now() - 24 * 60 * 60_000) } },
    });
    return {
      failedMessagesToday,
      staff: { id: staff.id, name: staff.name, role: staff.role },
      shop: {
        name: shop.name,
        slug: shop.slug,
        primaryColor: shop.primaryColor,
        logoUrl: shop.logoUrl,
        bannerUrl: shop.bannerUrl,
        acceptedPayments: acceptedPayments(shop),
        pixAuto: !!shop.mpAccessToken,
        /** Chave Pix para cobrar na mão; com o Mercado Pago conectado o checkout usa o QR Code. */
        pixKey: shop.mpAccessToken ? null : shopPixKey(shop),
      },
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

  // Produto agindo: libera o barbeiro para o próximo da fila até a hora de retirar.
  app.post('/panel/queue/:id/processing', async (req) => {
    const { shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    const { minutes } = z
      .object({ minutes: z.number().int().min(1, 'Informe os minutos').max(240, 'No máximo 240 minutos') })
      .parse(req.body);
    await queue.startProcessing(shop, id, minutes);
    return { ok: true };
  });

  app.post('/panel/queue/:id/processing/adjust', async (req) => {
    const { shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    const { delta } = z.object({ delta: z.number().int().min(-60).max(60) }).parse(req.body);
    await queue.adjustProcessing(shop, id, delta);
    return { ok: true };
  });

  app.post('/panel/queue/:id/resume', async (req) => {
    const { staff, shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    await queue.resumeService(shop, staff, id);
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
            method: z.enum(['cash', 'debit', 'credit', 'pix_manual', 'pix_auto']),
            amountCents: z.number().int().positive(),
          }),
        ),
      })
      .parse(req.body);
    // Pix automático: gera o QR e o atendimento só fecha quando o Mercado Pago confirmar.
    if (body.payments.some((p) => p.method === 'pix_auto')) {
      return { ok: true, pix: await startPixFinish(shop, staff, id, body) };
    }
    await queue.finishService(shop, staff, id, body);
    return { ok: true };
  });

  // Envia a chave Pix da barbearia para o WhatsApp do cliente (encaixe sem telefone: o barbeiro digita).
  app.post('/panel/queue/:id/send-pix-key', async (req) => {
    const { shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    const body = z
      .object({ amountCents: z.number().int().positive('Informe o valor do Pix'), phone: z.string().optional() })
      .parse(req.body);
    return queue.sendPixKey(shop, id, body);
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
    const body = z
      .object({
        open: z.boolean(),
        /** Fechar como pausa temporária (botão "Pausar fila"). */
        pause: z.boolean().optional(),
        reason: z.string().trim().max(120, 'Motivo: no máximo 120 caracteres').nullish(),
      })
      .parse(req.body);
    await queue.setQueueOpen(shop, body.open, { pause: body.pause, reason: body.reason });
    return { ok: true };
  });
}
