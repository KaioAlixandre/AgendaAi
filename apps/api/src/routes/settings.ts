import type { FastifyInstance } from 'fastify';
import type { NotificationType } from '@prisma/client';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { imageUrlSchema } from '../lib/images.js';
import {
  acceptedPayments,
  acceptedPaymentsSchema,
  addressData,
  addressOf,
  addressSchema,
  openingHours,
  openingHoursSchema,
  scheduleStatus,
} from '../lib/operation.js';
import { emitToShop } from '../lib/realtime.js';
import { prisma } from '../lib/prisma.js';
import { requireStaff, staffToken } from '../lib/auth.js';
import { normalizePhone } from '../lib/phone.js';
import { AppError } from '../lib/errors.js';
import { PIX_KEY_ERROR, PIX_KEY_TYPES, normalizePixKey, shopPixKey } from '../lib/pix-key.js';
import { DEFAULT_TEMPLATES, TEMPLATE_INFO, maskCodes } from '../messages/templates.js';
import { publicBaseUrl, renderMessage, retryNotification, sendNow } from '../messages/service.js';
import { applySchedule } from '../queue/service.js';

const TYPES = Object.keys(DEFAULT_TEMPLATES) as NotificationType[];

export async function settingsRoutes(app: FastifyInstance) {
  // ---- configurações (só o dono)
  app.get('/panel/settings', async (req) => {
    const { shop, staff } = await requireStaff(req, ['owner']);
    return {
      shop: {
        name: shop.name,
        slug: shop.slug,
        logoUrl: shop.logoUrl,
        primaryColor: shop.primaryColor,
        queueOpen: shop.queueOpen,
      },
      address: addressOf(shop),
      openingHours: openingHours(shop),
      autoSchedule: shop.autoSchedule,
      schedule: scheduleStatus(shop),
      acceptedPayments: acceptedPayments(shop),
      /** Página do cliente, para o QR Code impresso */
      publicUrl: `${publicBaseUrl().trim().replace(/\/+$/, '')}/b/${shop.slug}`,
      pixKey: shopPixKey(shop),
      mpConnected: !!shop.mpAccessToken,
      staffName: staff.name,
      notifyPositions: shop.notifyPositions,
      notifyMinutes: shop.notifyMinutes,
      notifyMode: shop.notifyMode,
      testPhone: staff.phone,
      provider: process.env.MESSAGE_PROVIDER === 'console' ? 'console' : 'sendapi',
    };
  });

  app.post('/panel/settings/whatsapp/test', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { phone } = z.object({ phone: z.string() }).parse(req.body);
    const to = normalizePhone(phone);
    if (!to) throw new AppError(400, 'WhatsApp inválido');
    try {
      const r = await sendNow(shop, to, `✅ Teste do Filux: o WhatsApp da *${shop.name}* está funcionando.`);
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
        notifyMode: z.enum(['positions', 'minutes']),
      })
      .parse(req.body);
    await prisma.shop.update({ where: { id: shop.id }, data: body });
    return { ok: true };
  });

  // ---- dados da barbearia (nome e logo) e aparência
  app.put('/panel/settings/shop', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const body = z
      .object({ name: z.string().trim().min(2, 'Informe o nome da barbearia').max(80), logoUrl: imageUrlSchema })
      .parse(req.body);
    await prisma.shop.update({ where: { id: shop.id }, data: { name: body.name, logoUrl: body.logoUrl ?? null } });
    emitToShop(shop.slug, 'shop:updated', {});
    return { ok: true };
  });

  // Chave Pix da barbearia (chave vazia remove)
  app.put('/panel/settings/pix-key', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const body = z
      .object({
        type: z.enum(PIX_KEY_TYPES),
        key: z.string().trim().max(100),
        name: z.string().trim().max(80, 'Titular: no máximo 80 letras').nullish(),
      })
      .parse(req.body);
    const key = body.key ? normalizePixKey(body.type, body.key) : null;
    if (body.key && !key) throw new AppError(400, PIX_KEY_ERROR[body.type]);
    const fresh = await prisma.shop.update({
      where: { id: shop.id },
      data: key
        ? { pixKey: key, pixKeyType: body.type, pixKeyName: body.name || null }
        : { pixKey: null, pixKeyType: null, pixKeyName: null },
    });
    emitToShop(shop.slug, 'shop:updated', {});
    return { pixKey: shopPixKey(fresh) };
  });

  app.put('/panel/settings/theme', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    // Cor, logo e/ou capa: campo ausente fica como está; null remove a imagem.
    const body = z
      .object({
        primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida').optional(),
        logoUrl: imageUrlSchema,
        bannerUrl: imageUrlSchema,
      })
      .parse(req.body);
    await prisma.shop.update({
      where: { id: shop.id },
      data: {
        ...(body.primaryColor ? { primaryColor: body.primaryColor.toLowerCase() } : {}),
        ...(body.logoUrl !== undefined ? { logoUrl: body.logoUrl } : {}),
        ...(body.bannerUrl !== undefined ? { bannerUrl: body.bannerUrl } : {}),
      },
    });
    emitToShop(shop.slug, 'shop:updated', {});
    return { ok: true };
  });

  // ---- funcionamento: endereço, horários e formas de pagamento
  app.put('/panel/settings/address', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const body = addressSchema.parse(req.body);
    await prisma.shop.update({ where: { id: shop.id }, data: addressData(body) });
    emitToShop(shop.slug, 'shop:updated', {});
    return { ok: true };
  });

  app.put('/panel/settings/hours', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { days } = z.object({ days: openingHoursSchema }).parse(req.body);
    // Horário novo: o automático aplica na hora (não espera o próximo horário).
    const fresh = await prisma.shop.update({ where: { id: shop.id }, data: { openingHours: days, autoAppliedOpen: null } });
    await applySchedule(fresh);
    emitToShop(shop.slug, 'shop:updated', {});
    return { ok: true, schedule: scheduleStatus(fresh) };
  });

  app.put('/panel/settings/auto-schedule', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    const fresh = await prisma.shop.update({ where: { id: shop.id }, data: { autoSchedule: enabled, autoAppliedOpen: null } });
    const changed = await applySchedule(fresh);
    emitToShop(shop.slug, 'shop:updated', {});
    const now = await prisma.shop.findUniqueOrThrow({ where: { id: shop.id }, select: { queueOpen: true } });
    return { ok: true, changed, queueOpen: now.queueOpen };
  });

  app.put('/panel/settings/payments', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { methods } = z.object({ methods: acceptedPaymentsSchema }).parse(req.body);
    await prisma.shop.update({ where: { id: shop.id }, data: { acceptedPayments: methods } });
    emitToShop(shop.slug, 'shop:updated', {});
    return { ok: true };
  });

  // ---- senha de quem está logado (qualquer pessoa da equipe)
  app.put('/panel/me/password', async (req) => {
    const { staff } = await requireStaff(req);
    const body = z
      .object({
        current: z.string().min(1, 'Informe a senha atual'),
        next: z.string().min(4, 'A nova senha precisa ter pelo menos 4 caracteres').max(100),
      })
      .parse(req.body);
    if (!(await bcrypt.compare(body.current, staff.passwordHash))) throw new AppError(400, 'Senha atual incorreta');
    const fresh = await prisma.staff.update({ where: { id: staff.id }, data: { passwordHash: await bcrypt.hash(body.next, 10) } });
    // Encerra os outros aparelhos, mas quem trocou a senha continua logado.
    req.renewedToken = staffToken(app, fresh);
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
            valor: 'R$ 70,00',
            codigo: '123456',
            motivo: '\n*Motivo:* Almoço, voltamos às 13h',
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
