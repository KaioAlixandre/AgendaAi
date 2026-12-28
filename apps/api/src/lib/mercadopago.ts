import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Shop } from '@prisma/client';
import { AppError } from './errors.js';
import { decrypt, encrypt } from './crypto.js';
import { prisma } from './prisma.js';

/**
 * Cliente mínimo da API do Mercado Pago. O Filux tem UMA aplicação no Mercado Pago (credenciais
 * do .env); cada barbearia autoriza essa aplicação na própria conta (OAuth) e o Pix é criado com o
 * token dela: o dinheiro cai direto na conta da barbearia, o Filux não toca no valor.
 */

const BASE = 'https://api.mercadopago.com';

/** Pedido (API de Orders) com um pagamento Pix dentro. */
interface MpOrder {
  id: string;
  status: string; // created | action_required | processing | processed | canceled | expired | failed | refunded...
  status_detail?: string;
  external_reference?: string | null;
  transactions?: {
    payments?: {
      id?: string;
      status?: string;
      payment_method?: { id?: string; qr_code?: string; qr_code_base64?: string; ticket_url?: string };
    }[];
  };
}

/** Situação do Pix, já traduzida do status do pedido no Mercado Pago. */
export type PixState = 'pending' | 'paid' | 'cancelled' | 'expired';

export interface PixStatus {
  id: string;
  state: PixState;
  externalReference: string | null;
}

async function mp<T>(token: string, path: string, init: { method?: string; body?: unknown; idempotency?: string } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.idempotency ? { 'X-Idempotency-Key': init.idempotency } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AppError(502, 'Não foi possível falar com o Mercado Pago. Tente de novo.');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 || res.status === 403) {
    throw new AppError(400, 'O Mercado Pago recusou o Access Token. Confira em Pagamentos.');
  }
  if (!res.ok) {
    const cause = (data.cause as { description?: string }[] | undefined)?.[0]?.description;
    throw new AppError(502, `Mercado Pago: ${cause || (data.message as string) || `erro ${res.status}`}`);
  }
  return data as T;
}

/** Confere o token e devolve a conta dona dele. */
export async function mpAccount(token: string) {
  const me = await mp<{ id: number; nickname?: string; email?: string; first_name?: string; last_name?: string }>(token, '/users/me');
  const name = [me.first_name, me.last_name].filter(Boolean).join(' ');
  return { userId: String(me.id), nickname: me.nickname || name || me.email || `Conta ${me.id}` };
}

// ---------------------------------------------------------------- OAuth (conectar a conta)

const AUTH_URL = 'https://auth.mercadopago.com.br/authorization';

function oauthConfig() {
  const clientId = (process.env.MP_CLIENT_ID || '').trim();
  const clientSecret = (process.env.MP_CLIENT_SECRET || '').trim();
  const base = (process.env.PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  const redirectUri = (process.env.MP_REDIRECT_URI || '').trim() || (base ? `${base}/api/mercadopago/callback` : '');
  return { clientId, clientSecret, redirectUri, ready: !!(clientId && clientSecret && redirectUri) };
}

export const mpAppConfigured = () => oauthConfig().ready;

/** Link para a barbearia autorizar o Filux na conta dela (com PKCE e um "state" de uso único). */
export async function oauthConnectUrl(shopId: number) {
  const cfg = oauthConfig();
  if (!cfg.ready) throw new AppError(503, 'O Mercado Pago ainda não foi configurado na plataforma. Fale com o suporte.');
  const nonce = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  await prisma.shop.update({ where: { id: shopId }, data: { mpOauthNonce: nonce, mpOauthVerifier: encrypt(verifier) } });
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    platform_id: 'mp',
    state: `${shopId}.${nonce}`,
    redirect_uri: cfg.redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  user_id?: number;
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const cfg = oauthConfig();
  let res: Response;
  try {
    res = await fetch(`${BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...body }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AppError(502, 'Não foi possível falar com o Mercado Pago. Tente de novo.');
  }
  const data = (await res.json().catch(() => ({}))) as TokenResponse & { message?: string; error?: string };
  if (!res.ok || !data.access_token) {
    throw new AppError(502, `Mercado Pago recusou a conexão: ${data.message || data.error || `erro ${res.status}`}`);
  }
  return data;
}

function tokenData(t: TokenResponse) {
  return {
    mpAccessToken: encrypt(t.access_token),
    ...(t.refresh_token ? { mpRefreshToken: encrypt(t.refresh_token) } : {}),
    // O Mercado Pago entrega tokens de ~180 dias; sem expires_in, assume esse prazo.
    mpTokenExpiresAt: new Date(Date.now() + (t.expires_in ?? 180 * 24 * 3600) * 1000),
  };
}

/** Retorno do Mercado Pago: troca o código pelos tokens e guarda na barbearia. */
export async function oauthCallback(state: string, code: string) {
  const [idPart, nonce] = state.split('.');
  const shopId = Number(idPart);
  const shop = Number.isInteger(shopId) && nonce ? await prisma.shop.findUnique({ where: { id: shopId } }) : null;
  // O "state" é de uso único e só vale para a barbearia que pediu a conexão.
  if (!shop || !shop.mpOauthNonce || shop.mpOauthNonce !== nonce || !shop.mpOauthVerifier) {
    throw new AppError(400, 'Link de conexão inválido ou já usado. Tente conectar de novo.');
  }
  const verifier = decrypt(shop.mpOauthVerifier);
  await prisma.shop.update({ where: { id: shop.id }, data: { mpOauthNonce: null, mpOauthVerifier: null } });

  const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: oauthConfig().redirectUri, code_verifier: verifier });
  const account = await mpAccount(t.access_token);
  await prisma.shop.update({
    where: { id: shop.id },
    data: { ...tokenData(t), mpUserId: account.userId, mpNickname: account.nickname, mpConnectedAt: new Date() },
  });
  return shop;
}

/**
 * Token da barbearia para chamar a API. Renova sozinho quando faltam menos de 7 dias para vencer
 * (o refresh token dura 6 meses e é trocado a cada renovação).
 */
const refreshing = new Map<number, Promise<string>>();

export async function shopToken(shop: Pick<Shop, 'id' | 'mpAccessToken' | 'mpRefreshToken' | 'mpTokenExpiresAt'>): Promise<string> {
  if (!shop.mpAccessToken) throw new AppError(400, 'Conecte o Mercado Pago em Pagamentos para cobrar no Pix automático');
  const soon = Date.now() + 7 * 24 * 3600 * 1000;
  if (shop.mpRefreshToken && shop.mpTokenExpiresAt && shop.mpTokenExpiresAt.getTime() < soon && mpAppConfigured()) {
    // Chamadas ao mesmo tempo esperam a mesma renovação (o refresh token só pode ser usado uma vez).
    let job = refreshing.get(shop.id);
    if (!job) {
      job = renewToken(shop, soon).finally(() => refreshing.delete(shop.id));
      refreshing.set(shop.id, job);
    }
    return job;
  }
  return decrypt(shop.mpAccessToken);
}

async function renewToken(shop: Pick<Shop, 'id' | 'mpAccessToken' | 'mpRefreshToken' | 'mpTokenExpiresAt'>, soon: number): Promise<string> {
  if (!shop.mpAccessToken || !shop.mpRefreshToken || !shop.mpTokenExpiresAt) throw new AppError(400, 'Conecte o Mercado Pago em Pagamentos');
  {
    // Relê do banco: outra requisição pode ter acabado de renovar (o refresh token antigo deixa de valer).
    const fresh = await prisma.shop.findUnique({
      where: { id: shop.id },
      select: { mpAccessToken: true, mpRefreshToken: true, mpTokenExpiresAt: true },
    });
    if (fresh?.mpAccessToken && fresh.mpTokenExpiresAt && fresh.mpTokenExpiresAt.getTime() >= soon) return decrypt(fresh.mpAccessToken);
    try {
      const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(fresh?.mpRefreshToken ?? shop.mpRefreshToken) });
      await prisma.shop.update({ where: { id: shop.id }, data: tokenData(t) });
      return t.access_token;
    } catch {
      // Ainda não venceu: segue com o token atual e tenta renovar na próxima chamada.
      if (shop.mpTokenExpiresAt.getTime() > Date.now()) return decrypt(shop.mpAccessToken);
      throw new AppError(400, 'A conexão com o Mercado Pago venceu. Conecte a conta de novo em Pagamentos.');
    }
  }
}

const money = (cents: number) => (cents / 100).toFixed(2);

/**
 * Cria o Pix como um pedido na API de Orders (a API de Payments está sendo descontinuada).
 * O aviso de pagamento chega pelo webhook configurado na aplicação do Filux (tópico "Order").
 */
export async function createPixPayment(
  token: string,
  input: { amountCents: number; reference: string; minutes: number },
) {
  const order = await mp<MpOrder>(token, '/v1/orders', {
    method: 'POST',
    idempotency: randomUUID(),
    body: {
      type: 'online',
      processing_mode: 'automatic',
      external_reference: input.reference,
      total_amount: money(input.amountCents),
      // O Mercado Pago exige um e-mail do pagador; o cliente da barbearia não informa e-mail no Filux.
      payer: { email: process.env.MP_PAYER_EMAIL || 'cliente@agendaai.app' },
      transactions: {
        payments: [
          {
            amount: money(input.amountCents),
            payment_method: { id: 'pix', type: 'bank_transfer' },
            expiration_time: `PT${input.minutes}M`,
          },
        ],
      },
    },
  });
  const pm = order.transactions?.payments?.[0]?.payment_method;
  if (!pm?.qr_code) throw new AppError(502, 'O Mercado Pago não devolveu o QR Code do Pix. Confira se a conta tem chave Pix cadastrada.');
  return { id: String(order.id), qrCode: pm.qr_code, qrBase64: pm.qr_code_base64 ?? null, ticketUrl: pm.ticket_url ?? null };
}

function stateOf(order: MpOrder): PixState {
  const st = (order.status || '').toLowerCase();
  const pay = (order.transactions?.payments?.[0]?.status || '').toLowerCase();
  if (st === 'processed' || pay === 'processed' || pay === 'approved' || pay === 'accredited') return 'paid';
  if (st === 'expired' || pay === 'expired') return 'expired';
  if (['canceled', 'cancelled', 'failed', 'refunded', 'charged_back'].includes(st)) return 'cancelled';
  return 'pending';
}

export async function getPayment(token: string, id: string): Promise<PixStatus> {
  const order = await mp<MpOrder>(token, `/v1/orders/${encodeURIComponent(id)}`);
  return { id: String(order.id), state: stateOf(order), externalReference: order.external_reference ?? null };
}

export async function cancelPayment(token: string, id: string) {
  await mp(token, `/v1/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST', idempotency: randomUUID() });
}
