import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import { mpAppConfigured, oauthCallback, oauthConnectUrl } from '../lib/mercadopago.js';
import * as pix from '../queue/pix.js';
import { publicBaseUrl } from '../messages/service.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });

export async function paymentRoutes(app: FastifyInstance) {
  // ---- conexão com o Mercado Pago (só o dono). A aplicação é uma só, do Filux; a barbearia só autoriza.
  app.get('/panel/payments/mercadopago', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    return {
      appConfigured: mpAppConfigured(),
      connected: !!shop.mpAccessToken,
      nickname: shop.mpNickname,
      userId: shop.mpUserId,
      connectedAt: shop.mpConnectedAt,
      webhook: (process.env.PUBLIC_API_URL || '').trim().startsWith('https://'),
    };
  });

  app.get('/panel/payments/mercadopago/connect', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    return { url: await oauthConnectUrl(shop.id) };
  });

  // Retorno do Mercado Pago depois que o dono autoriza (ou recusa). Volta para a página Pagamentos.
  app.get('/mercadopago/callback', async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string };
    const web = publicBaseUrl().trim().replace(/\/+$/, '');
    const back = (params: Record<string, string>) =>
      reply.redirect(`${web}/painel/pagamentos?${new URLSearchParams(params).toString()}`);
    if (q.error || !q.code || !q.state) return back({ mp: 'erro', motivo: q.error === 'access_denied' ? 'autorização recusada' : 'retorno sem código' });
    try {
      await oauthCallback(q.state, q.code);
      return back({ mp: 'ok' });
    } catch (e) {
      req.log.warn(e, 'mercadopago oauth');
      return back({ mp: 'erro', motivo: e instanceof AppError ? e.message : 'falha ao conectar' });
    }
  });

  app.delete('/panel/payments/mercadopago', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const pending = await prisma.pixCharge.count({ where: { shopId: shop.id, status: 'pending', expiresAt: { gt: new Date() } } });
    if (pending) throw new AppError(409, 'Há Pix esperando pagamento. Aguarde ou cancele antes de desconectar.');
    await prisma.shop.update({
      where: { id: shop.id },
      data: {
        mpAccessToken: null,
        mpRefreshToken: null,
        mpTokenExpiresAt: null,
        mpUserId: null,
        mpNickname: null,
        mpConnectedAt: null,
      },
    });
    return { connected: false };
  });

  // ---- cobranças Pix do painel
  app.get('/panel/pix/:id', async (req) => {
    const { shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    const charge = await pix.getCharge(shop, id);
    // A consulta ao Mercado Pago pode falhar momentaneamente; o painel tenta de novo no próximo ciclo.
    const fresh = await pix.refreshCharge(shop, charge).catch(() => charge);
    return pix.toPanel(fresh);
  });

  app.post('/panel/pix/:id/cancel', async (req) => {
    const { shop } = await requireStaff(req);
    const { id } = idParams.parse(req.params);
    await pix.cancelCharge(shop, id);
    return { ok: true };
  });

  // ---- webhook do Mercado Pago. Um endereço só, cadastrado na aplicação do Filux (tópico "Order").
  // O conteúdo só serve de aviso: o status é sempre consultado na API com o token da barbearia.
  const webhook = async (req: FastifyRequest, reply: FastifyReply) => {
    const body = (req.body ?? {}) as { type?: string; topic?: string; data?: { id?: string | number } };
    const query = req.query as { topic?: string; type?: string; id?: string; 'data.id'?: string };
    const type = body.type ?? body.topic ?? query.type ?? query.topic;
    const id = body.data?.id ?? query['data.id'] ?? query.id;
    if ((type !== 'order' && type !== 'payment') || !id) return reply.code(200).send({ ok: true });
    try {
      await pix.handleMpNotification(String(id));
    } catch (e) {
      req.log.error(e, 'webhook mercadopago');
      return reply.code(500).send({ ok: false }); // o Mercado Pago tenta de novo
    }
    return { ok: true };
  };
  app.post('/webhooks/mercadopago', webhook);
  app.post('/webhooks/mercadopago/:shopId', webhook);
}
