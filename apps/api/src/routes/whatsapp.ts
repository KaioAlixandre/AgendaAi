import type { FastifyInstance } from 'fastify';
import type { Shop } from '@prisma/client';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';
import { emitToShop } from '../lib/realtime.js';
import * as sendapi from '../messages/sendapi-admin.js';
import { handleInboundMessage } from '../messages/auto-reply.js';

/**
 * Conexão do WhatsApp da barbearia pela send-api (mesmo fluxo do Mira-Delivery):
 * cria a instância com a conta da plataforma, mostra o QR Code no painel e já cadastra o webhook.
 */

function webhookUrlFor(shop: Shop) {
  const base = (process.env.PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  return base ? `${base}/api/webhooks/sendapi/${shop.id}` : null;
}

function wrap(err: unknown): never {
  if (err instanceof sendapi.SendApiConfigError) throw new AppError(503, err.message);
  if (err instanceof sendapi.SendApiError) throw new AppError(502, err.message);
  throw err;
}

function payload(
  shop: Shop,
  extra: { remote?: sendapi.RemoteInstance | null; qr?: sendapi.QrPayload | null; message?: string; webhookError?: string } = {},
) {
  const configured = Boolean(shop.sendapiInstance && shop.sendapiToken);
  const connected = sendapi.isConnected(extra.qr) || sendapi.isConnected(extra.remote) || (!extra.remote && !extra.qr && shop.whatsappStatus === 'CONNECTED');
  const webhookUrl = extra.remote?.webhookUrl ?? webhookUrlFor(shop);
  return {
    serverReady: sendapi.sendApiConfigured(),
    provider: process.env.MESSAGE_PROVIDER === 'console' ? 'console' : 'sendapi',
    configured,
    instanceId: shop.sendapiInstance ?? null,
    status: connected ? 'CONNECTED' : extra.qr?.qrCode ? 'CONNECTING' : (extra.remote?.status ?? shop.whatsappStatus ?? (configured ? 'UNKNOWN' : 'NONE')),
    connected,
    phoneNumber: extra.remote?.phoneNumber ?? shop.whatsappPhone ?? null,
    qrCode: connected ? null : (extra.qr?.qrCode ?? null),
    webhookUrl: configured ? webhookUrl : null,
    webhookConfigured: Boolean(configured && shop.sendapiWebhookSecret && webhookUrl),
    publicUrlMissing: !webhookUrlFor(shop),
    ...(extra.webhookError ? { webhookError: extra.webhookError } : {}),
    ...(extra.message ? { message: extra.message } : {}),
  };
}

async function saveRemoteState(shop: Shop, connected: boolean, phone?: string | null) {
  const status = connected ? 'CONNECTED' : 'DISCONNECTED';
  if (shop.whatsappStatus === status && (phone === undefined || phone === shop.whatsappPhone)) return shop;
  return prisma.shop.update({
    where: { id: shop.id },
    data: { whatsappStatus: status, ...(phone !== undefined ? { whatsappPhone: phone } : {}) },
  });
}

/** Garante webhook + segredo HMAC na instância. Sem PUBLIC_API_URL não há como a send-api nos achar. */
async function ensureWebhook(shop: Shop): Promise<{ shop: Shop; error?: string }> {
  const url = webhookUrlFor(shop);
  if (!url) return { shop, error: 'Defina PUBLIC_API_URL no .env da API para configurar o webhook.' };
  if (!shop.sendapiInstance || !shop.sendapiToken) return { shop };
  let secret = shop.sendapiWebhookSecret ? decrypt(shop.sendapiWebhookSecret) : null;
  if (!secret) {
    secret = randomBytes(32).toString('base64url');
    shop = await prisma.shop.update({ where: { id: shop.id }, data: { sendapiWebhookSecret: encrypt(secret) } });
  }
  try {
    await sendapi.setInstanceWebhook(shop.sendapiInstance!, decrypt(shop.sendapiToken!), url, secret);
    return { shop };
  } catch (err) {
    return { shop, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Gera QR (reinicia a sessão) e espera um pouco o QR ficar pronto, como no Mira-Delivery. */
async function freshQr(instanceId: string) {
  let qr = await sendapi.refreshQrCode(instanceId);
  if (!qr.qrCode && !sendapi.isConnected(qr)) {
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 800));
      const poll = await sendapi.getQrCode(instanceId);
      if (poll.qrCode || sendapi.isConnected(poll)) {
        qr = poll;
        break;
      }
    }
  }
  return qr;
}

export async function whatsappRoutes(app: FastifyInstance) {
  // Estado atual (consulta a send-api quando há instância).
  app.get('/panel/whatsapp/status', async (req) => {
    let { shop } = await requireStaff(req, ['owner']);
    if (!shop.sendapiInstance || !sendapi.sendApiConfigured()) return payload(shop);
    try {
      const remote = await sendapi.getInstance(shop.sendapiInstance);
      if (!remote) return payload(shop, { message: 'A instância não existe mais na send-api. Remova e crie de novo.' });
      let qr: sendapi.QrPayload | null = null;
      if (!sendapi.isConnected(remote)) qr = await sendapi.getQrCode(shop.sendapiInstance);
      shop = await saveRemoteState(shop, sendapi.isConnected(remote) || sendapi.isConnected(qr), remote.phoneNumber ?? undefined);
      return payload(shop, { remote, qr });
    } catch (err) {
      return payload(shop, { message: err instanceof Error ? err.message : String(err) });
    }
  });

  // Cria a instância (se ainda não existe), configura o webhook e gera o QR Code.
  app.post('/panel/whatsapp/setup', async (req) => {
    let { shop } = await requireStaff(req, ['owner']);
    try {
      if (!shop.sendapiInstance || !shop.sendapiToken) {
        const secret = randomBytes(32).toString('base64url');
        const url = webhookUrlFor(shop);
        const created = await sendapi.createInstance(`Filux - ${shop.name}`, {
          webhookUrl: url ?? undefined,
          webhookSecret: url ? secret : undefined,
        });
        shop = await prisma.shop.update({
          where: { id: shop.id },
          data: {
            sendapiUrl: sendapi.sendApiBaseUrl(),
            sendapiInstance: created.id,
            sendapiToken: encrypt(created.token),
            sendapiWebhookSecret: encrypt(secret),
            whatsappStatus: 'DISCONNECTED',
            whatsappPhone: null,
          },
        });
      }
      const hook = await ensureWebhook(shop);
      shop = hook.shop;
      const qr = await freshQr(shop.sendapiInstance!);
      const remote = await sendapi.getInstance(shop.sendapiInstance!).catch(() => null);
      shop = await saveRemoteState(shop, sendapi.isConnected(qr) || sendapi.isConnected(remote), remote?.phoneNumber ?? undefined);
      emitToShop(shop.slug, 'whatsapp:updated', {});
      return payload(shop, {
        remote,
        qr,
        webhookError: hook.error,
        message: sendapi.isConnected(qr)
          ? 'O WhatsApp já está conectado.'
          : qr.qrCode
            ? 'Escaneie o QR Code com o WhatsApp do celular da barbearia.'
            : 'Conexão iniciada. Aguarde o QR Code ou clique em Atualizar QR.',
      });
    } catch (err) {
      wrap(err);
    }
  });

  app.post('/panel/whatsapp/qrcode/refresh', async (req) => {
    let { shop } = await requireStaff(req, ['owner']);
    if (!shop.sendapiInstance) throw new AppError(400, 'Nenhuma instância criada. Clique em "Criar e conectar WhatsApp".');
    try {
      const hook = await ensureWebhook(shop);
      shop = hook.shop;
      const qr = await freshQr(shop.sendapiInstance!);
      const remote = await sendapi.getInstance(shop.sendapiInstance!).catch(() => null);
      return payload(shop, { remote, qr, webhookError: hook.error });
    } catch (err) {
      wrap(err);
    }
  });

  // Consulta leve, chamada a cada poucos segundos enquanto o QR está na tela.
  app.get('/panel/whatsapp/qrcode', async (req) => {
    let { shop } = await requireStaff(req, ['owner']);
    if (!shop.sendapiInstance) return payload(shop);
    try {
      const qr = await sendapi.getQrCode(shop.sendapiInstance);
      let remote: sendapi.RemoteInstance | null = null;
      if (sendapi.isConnected(qr)) {
        remote = await sendapi.getInstance(shop.sendapiInstance).catch(() => null);
        shop = await saveRemoteState(shop, true, remote?.phoneNumber ?? undefined);
      }
      return payload(shop, { qr, remote });
    } catch (err) {
      wrap(err);
    }
  });

  // Desconecta o número (a instância continua criada para conectar de novo).
  app.post('/panel/whatsapp/disconnect', async (req) => {
    let { shop } = await requireStaff(req, ['owner']);
    if (!shop.sendapiInstance || !shop.sendapiToken) throw new AppError(400, 'Nenhuma instância criada.');
    try {
      await sendapi.disconnectInstance(shop.sendapiInstance, decrypt(shop.sendapiToken));
      shop = await prisma.shop.update({ where: { id: shop.id }, data: { whatsappStatus: 'DISCONNECTED' } });
      emitToShop(shop.slug, 'whatsapp:updated', {});
      return payload(shop, { message: 'WhatsApp desconectado.' });
    } catch (err) {
      wrap(err);
    }
  });

  // Remove a instância na send-api e limpa os dados da barbearia.
  app.delete('/panel/whatsapp/instance', async (req) => {
    let { shop } = await requireStaff(req, ['owner']);
    let warning: string | undefined;
    if (shop.sendapiInstance) {
      try {
        await sendapi.deleteInstance(shop.sendapiInstance);
      } catch (err) {
        // Segue com a limpeza local mesmo assim (instância pode já ter sido apagada na send-api).
        warning = err instanceof Error ? err.message : String(err);
      }
    }
    shop = await prisma.shop.update({
      where: { id: shop.id },
      data: {
        sendapiUrl: null,
        sendapiInstance: null,
        sendapiToken: null,
        sendapiWebhookSecret: null,
        whatsappStatus: null,
        whatsappPhone: null,
      },
    });
    emitToShop(shop.slug, 'whatsapp:updated', {});
    return payload(shop, { message: warning ? `Instância removida do Filux (aviso da send-api: ${warning})` : 'Instância removida.' });
  });

  // ------------------------------------------------------------------ webhook da send-api
  // Plugin isolado para ler o corpo cru: a assinatura HMAC é calculada sobre o texto exato.
  await app.register(async (hook) => {
    hook.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 1024 * 1024 }, (_req, body, done) =>
      done(null, body),
    );

    hook.post('/webhooks/sendapi/:shopId', async (req, reply) => {
      const { shopId } = z.object({ shopId: z.coerce.number().int().positive() }).parse(req.params);
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      const shop = await prisma.shop.findUnique({ where: { id: shopId } });
      // Resposta igual para barbearia inexistente e assinatura errada: não revela nada.
      if (!shop?.sendapiWebhookSecret || !shop.sendapiInstance) return reply.status(401).send({ error: 'unauthorized' });

      const expected = `sha256=${createHmac('sha256', decrypt(shop.sendapiWebhookSecret)).update(raw).digest('hex')}`;
      const got = String(req.headers['x-webhook-signature'] ?? '');
      const ok = got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected));
      if (!ok) return reply.status(401).send({ error: 'unauthorized' });

      let event: { event?: string; instanceId?: string; data?: Record<string, unknown> };
      try {
        event = JSON.parse(raw.toString('utf8') || '{}');
      } catch {
        return reply.status(400).send({ error: 'invalid json' });
      }
      if (event.instanceId !== shop.sendapiInstance) return { ok: true, ignored: 'other instance' };

      if (event.event === 'connection.open') {
        const phone = typeof event.data?.phoneNumber === 'string' ? event.data.phoneNumber : undefined;
        await prisma.shop.update({ where: { id: shop.id }, data: { whatsappStatus: 'CONNECTED', ...(phone ? { whatsappPhone: phone } : {}) } });
        emitToShop(shop.slug, 'whatsapp:updated', {});
      } else if (event.event === 'connection.close') {
        // Quedas rápidas são reconectadas sozinhas pela send-api; só "loggedOut" é desconexão de verdade.
        if (event.data?.loggedOut === true) {
          await prisma.shop.update({ where: { id: shop.id }, data: { whatsappStatus: 'DISCONNECTED' } });
          emitToShop(shop.slug, 'whatsapp:updated', {});
        }
      } else if (event.event === 'message.received' && event.data) {
        try {
          const result = await handleInboundMessage(shop, event.data);
          return { ok: true, result };
        } catch (err) {
          // 500 faz a send-api reenviar o evento depois.
          req.log.error(err, 'resposta automática falhou');
          return reply.status(500).send({ error: 'auto reply failed' });
        }
      }
      return { ok: true };
    });
  });
}
