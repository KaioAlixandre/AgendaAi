import type { FastifyInstance } from 'fastify';
import type { NotificationType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { encrypt } from '../lib/crypto.js';
import { normalizePhone } from '../lib/phone.js';
import { AppError } from '../lib/errors.js';
import { DEFAULT_TEMPLATES, TEMPLATE_INFO, maskCodes } from '../messages/templates.js';
import { renderMessage, retryNotification, sendNow } from '../messages/service.js';

const TYPES = Object.keys(DEFAULT_TEMPLATES) as NotificationType[];

export async function settingsRoutes(app: FastifyInstance) {
  // ---- configurações (só o dono)
  app.get('/panel/settings', async (req) => {
    const { shop, staff } = await requireStaff(req, ['owner']);
    return {
      notifyPositions: shop.notifyPositions,
      notifyMinutes: shop.notifyMinutes,
      sendapiUrl: shop.sendapiUrl ?? '',
      sendapiInstance: shop.sendapiInstance ?? '',
      sendapiTokenSet: !!shop.sendapiToken,
      testPhone: staff.phone,
      provider: process.env.MESSAGE_PROVIDER === 'console' ? 'console' : 'sendapi',
    };
  });

  app.put('/panel/settings/whatsapp', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const body = z
      .object({
        sendapiUrl: z.string().trim().url('URL da send-api inválida'),
        sendapiInstance: z.string().trim().min(1, 'Informe o ID da instância'),
        // Vazio = mantém o token atual.
        sendapiToken: z.string().trim().optional().default(''),
      })
      .parse(req.body);
    if (!body.sendapiToken && !shop.sendapiToken) throw new AppError(400, 'Informe o token da instância');
    await prisma.shop.update({
      where: { id: shop.id },
      data: {
        sendapiUrl: body.sendapiUrl,
        sendapiInstance: body.sendapiInstance,
        ...(body.sendapiToken ? { sendapiToken: encrypt(body.sendapiToken) } : {}),
      },
    });
    return { ok: true };
  });

  app.post('/panel/settings/whatsapp/test', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { phone } = z.object({ phone: z.string() }).parse(req.body);
    const to = normalizePhone(phone);
    if (!to) throw new AppError(400, 'WhatsApp inválido');
    try {
      const r = await sendNow(shop, to, `✅ Teste do AgendaAi: o WhatsApp da *${shop.name}* está funcionando.`);
      return {
        ok: true,
        provider: process.env.MESSAGE_PROVIDER === 'console' ? 'console' : 'sendapi',
        providerMessageId: r.providerMessageId ?? null,
      };
    } catch (err) {
      throw new AppError(400, `Falhou: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  app.put('/panel/settings/notify', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const body = z
      .object({
        notifyPositions: z.number().int().min(0).max(20),
        notifyMinutes: z.number().int().min(0).max(240),
      })
      .parse(req.body);
    await prisma.shop.update({ where: { id: shop.id }, data: body });
    return { ok: true };
  });

  // ---- modelos de mensagem
  app.get('/panel/templates', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const custom = await prisma.messageTemplate.findMany({ where: { shopId: shop.id } });
    return Promise.all(
      TYPES.map(async (type) => {
        const c = custom.find((t) => t.type === type);
        return {
          type,
          ...TEMPLATE_INFO[type],
          body: c?.body ?? DEFAULT_TEMPLATES[type],
          isCustom: !!c,
          preview: await renderMessage(shop, type, {
            nome: 'João',
            posicao: 2,
            tempo: 15,
            total: 'R$ 70,00',
            codigo: '123456',
          }),
        };
      }),
    );
  });

  app.put('/panel/templates/:type', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { type } = z.object({ type: z.enum(TYPES as [NotificationType, ...NotificationType[]]) }).parse(req.params);
    const { body } = z.object({ body: z.string().max(2000) }).parse(req.body);
    if (!body.trim() || body.trim() === DEFAULT_TEMPLATES[type]) {
      await prisma.messageTemplate.deleteMany({ where: { shopId: shop.id, type } });
    } else {
      await prisma.messageTemplate.upsert({
        where: { shopId_type: { shopId: shop.id, type } },
        update: { body },
        create: { shopId: shop.id, type, body },
      });
    }
    return { ok: true };
  });

  // ---- histórico de mensagens (qualquer pessoa da equipe vê, para saber se o cliente foi avisado)
  app.get('/panel/notifications', async (req) => {
    const { shop } = await requireStaff(req);
    const { status } = z.object({ status: z.enum(['failed', 'all']).default('all') }).parse(req.query);
    const rows = await prisma.notification.findMany({
      where: { shopId: shop.id, ...(status === 'failed' ? { status: 'failed' } : {}) },
      orderBy: { id: 'desc' },
      take: 50,
    });
    return rows.map((n) => ({
      id: n.id,
      type: n.type,
      label: TEMPLATE_INFO[n.type].label,
      phone: n.phone,
      body: n.type === 'otp' ? maskCodes(n.body) : n.body,
      status: n.status,
      providerStatus: n.providerStatus,
      attempts: n.attempts,
      lastError: n.lastError,
      createdAt: n.createdAt,
      sentAt: n.sentAt,
    }));
  });

  app.post('/panel/notifications/:id/retry', async (req) => {
    const { shop } = await requireStaff(req);
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    if (!(await retryNotification(shop.id, id))) throw new AppError(404, 'Mensagem não encontrada ou não falhou');
    return { ok: true };
  });
}
