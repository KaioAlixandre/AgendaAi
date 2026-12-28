/**
 * Gerência de instâncias na send-api com a conta da PLATAFORMA (igual ao Mira-Delivery):
 * login com SENDAPI_EMAIL/SENDAPI_PASSWORD (ou SENDAPI_ACCESS_TOKEN) -> JWT de usuário,
 * usado para criar instância, gerar QR Code, consultar status, desconectar e remover.
 * O webhook é cadastrado com o token da instância (Client-Token).
 */

export class SendApiConfigError extends Error {}
export class SendApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

export function sendApiBaseUrl() {
  return (process.env.SENDAPI_BASE_URL || 'https://api.kaioalixandre.com.br').replace(/\/+$/, '');
}

let cachedToken: string | null = null;
let cachedUntil = 0;

function credentials() {
  const email = (process.env.SENDAPI_EMAIL || '').trim();
  const password = process.env.SENDAPI_PASSWORD || '';
  const staticToken = (process.env.SENDAPI_ACCESS_TOKEN || '').trim();
  if (!staticToken && (!email || !password)) {
    throw new SendApiConfigError(
      'A conta da send-api não está configurada no servidor. Defina SENDAPI_EMAIL e SENDAPI_PASSWORD no .env da API.',
    );
  }
  return { email, password, staticToken };
}

export function sendApiConfigured() {
  try {
    credentials();
    return true;
  } catch {
    return false;
  }
}

export async function accessToken(force = false): Promise<string> {
  const { email, password, staticToken } = credentials();
  if (staticToken && (!email || !password)) return staticToken;
  if (!force && cachedToken && cachedUntil > Date.now() + 60_000) return cachedToken;

  const res = await fetch(`${sendApiBaseUrl()}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(20_000),
  }).catch((err) => {
    throw new SendApiError(`send-api inacessível: ${err instanceof Error ? err.message : String(err)}`);
  });
  const data = (await res.json().catch(() => ({}))) as { accessToken?: string; error?: string };
  if (!res.ok || !data.accessToken) {
    throw new SendApiError(`Login na send-api falhou: ${data.error ?? `HTTP ${res.status}`}`, res.status);
  }
  cachedToken = data.accessToken;
  const days = Number(process.env.SENDAPI_JWT_DAYS || 25);
  cachedUntil = Date.now() + days * 24 * 60 * 60_000;
  return cachedToken;
}

interface ReqOptions {
  body?: unknown;
  clientToken?: string;
  /** Rotas que só aceitam o token da instância (ex.: webhook). */
  noUserAuth?: boolean;
  retried?: boolean;
}

async function request<T = Record<string, unknown>>(method: string, path: string, opts: ReqOptions = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!opts.noUserAuth) headers.Authorization = `Bearer ${await accessToken(opts.retried)}`;
  if (opts.clientToken) headers['Client-Token'] = opts.clientToken;

  let res: Response;
  try {
    res = await fetch(`${sendApiBaseUrl()}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new SendApiError(`send-api inacessível: ${err instanceof Error ? err.message : String(err)}`);
  }
  // JWT vencido: faz login de novo uma vez.
  if (res.status === 401 && !opts.noUserAuth && !opts.retried) {
    return request<T>(method, path, { ...opts, retried: true });
  }
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { status: res.status, data: data as T };
}

function fail(prefix: string, r: { status: number; data: unknown }): never {
  const d = r.data as { error?: string; message?: string };
  throw new SendApiError(`${prefix}: ${d?.error ?? d?.message ?? `HTTP ${r.status}`}`, r.status);
}

export interface RemoteInstance {
  id: string;
  name?: string;
  status?: string;
  phoneNumber?: string | null;
  webhookUrl?: string | null;
  runtimeConnected?: boolean;
  connected?: boolean;
}

export interface QrPayload {
  connected?: boolean;
  runtimeConnected?: boolean;
  qrCode?: string | null;
  status?: string;
  notReady?: boolean;
}

export async function createInstance(name: string, opts: { webhookUrl?: string; webhookSecret?: string } = {}) {
  const r = await request<{ id?: string; token?: string }>('POST', '/instances', {
    body: { name, ...(opts.webhookUrl ? { webhookUrl: opts.webhookUrl } : {}), ...(opts.webhookSecret ? { webhookSecret: opts.webhookSecret } : {}) },
  });
  if (r.status >= 400) fail('Falha ao criar instância', r);
  if (!r.data.id || !r.data.token) throw new SendApiError('A send-api não devolveu o id/token da instância');
  return { id: r.data.id, token: r.data.token };
}

export async function getInstance(id: string): Promise<RemoteInstance | null> {
  const r = await request<RemoteInstance>('GET', `/instances/${encodeURIComponent(id)}`);
  if (r.status === 404) return null;
  if (r.status >= 400) fail('Falha ao buscar instância', r);
  return r.data;
}

export async function getQrCode(id: string): Promise<QrPayload> {
  const r = await request<QrPayload>('GET', `/instances/${encodeURIComponent(id)}/qrcode`);
  if (r.status === 404) return { connected: false, runtimeConnected: false, qrCode: null, notReady: true };
  if (r.status >= 400) fail('Falha ao obter o QR Code', r);
  return r.data;
}

export async function refreshQrCode(id: string): Promise<QrPayload> {
  const r = await request<QrPayload>('POST', `/instances/${encodeURIComponent(id)}/qrcode/refresh`);
  if (r.status >= 400) fail('Falha ao gerar o QR Code', r);
  return r.data;
}

export async function disconnectInstance(id: string, clientToken: string) {
  const r = await request('POST', `/instances/${encodeURIComponent(id)}/disconnect`, { body: {}, clientToken });
  if (r.status >= 400) fail('Falha ao desconectar', r);
  return r.data;
}

export async function setInstanceWebhook(id: string, clientToken: string, webhookUrl: string, webhookSecret: string) {
  const r = await request<{ webhookUrl?: string }>('POST', `/instances/${encodeURIComponent(id)}/webhook`, {
    body: { webhookUrl, webhookSecret },
    clientToken,
    noUserAuth: true,
  });
  if (r.status >= 400) fail('Falha ao configurar o webhook', r);
  return r.data;
}

export async function deleteInstance(id: string) {
  const r = await request('DELETE', `/instances/${encodeURIComponent(id)}`);
  if (r.status === 404) return { alreadyGone: true };
  if (r.status >= 400) fail('Falha ao remover instância', r);
  return r.data;
}

export const isConnected = (x?: { connected?: boolean; runtimeConnected?: boolean; status?: string } | null) =>
  Boolean(x?.runtimeConnected || x?.connected || String(x?.status ?? '').toUpperCase() === 'CONNECTED');
