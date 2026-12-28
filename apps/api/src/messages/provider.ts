import type { Shop } from '@prisma/client';
import { decrypt } from '../lib/crypto.js';
import { accessToken, sendApiConfigured } from './sendapi-admin.js';

export interface SendResult {
  providerMessageId?: string;
  providerStatus?: string;
}

export interface StatusResult {
  status: string;
  failureReason?: string | null;
}

/** Erro que não adianta tentar de novo (token inválido, instância inexistente, dados ruins). */
export class PermanentSendError extends Error {}

export interface MessageProvider {
  /** Envia texto para `phone` (só dígitos, com 55) usando a instância da barbearia. */
  send(shop: Shop, phone: string, text: string): Promise<SendResult>;
  /** Consulta o status de uma mensagem já enviada, se o provedor suportar. */
  status?(shop: Shop, providerMessageId: string): Promise<StatusResult>;
}

/** Desenvolvimento: só imprime no terminal. */
export class ConsoleProvider implements MessageProvider {
  async send(shop: Shop, phone: string, text: string): Promise<SendResult> {
    console.log(`\n[WhatsApp:${shop.slug}] -> ${phone}\n${text}\n`);
    return {};
  }
}

const TIMEOUT_MS = 15_000;

/**
 * send-api (multi-instância, estilo Z-API).
 * Envio: POST {url}/instances/{instanceId}/messages/text  (header Client-Token) -> 202 { id, status }
 * Status: GET {url}/instances/{instanceId}/messages/{id} -> { status, failureReason }
 */
export class SendApiProvider implements MessageProvider {
  private config(shop: Shop) {
    if (!shop.sendapiUrl || !shop.sendapiInstance || !shop.sendapiToken) {
      throw new PermanentSendError('WhatsApp não configurado nesta barbearia');
    }
    return {
      base: `${shop.sendapiUrl.replace(/\/+$/, '')}/instances/${encodeURIComponent(shop.sendapiInstance)}`,
      token: decrypt(shop.sendapiToken),
    };
  }

  private async request(url: string, token: string, init: RequestInit = {}, retried = false): Promise<Record<string, unknown>> {
    // Na send-api, envio e consulta de mensagem pedem o JWT da conta da plataforma + o token da instância.
    const auth: Record<string, string> = {};
    if (sendApiConfigured()) {
      try {
        auth.Authorization = `Bearer ${await accessToken(retried)}`;
      } catch (err) {
        throw new Error(`login na send-api falhou: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: { 'Content-Type': 'application/json', 'Client-Token': token, ...auth, ...init.headers },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      // Rede fora, DNS, timeout: tenta de novo depois.
      throw new Error(`send-api inacessível: ${err instanceof Error ? err.message : String(err)}`);
    }
    // JWT vencido: faz login de novo e tenta uma vez.
    if (res.status === 401 && auth.Authorization && !retried) return this.request(url, token, init, true);
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return body;
    const msg = `send-api ${res.status}: ${String(body.error ?? res.statusText)}`;
    // 429 (limite) e 5xx são temporários; o resto (400/401/403/404) é erro de configuração/dados.
    if (res.status === 429 || res.status >= 500) throw new Error(msg);
    throw new PermanentSendError(msg);
  }

  async send(shop: Shop, phone: string, text: string): Promise<SendResult> {
    const { base, token } = this.config(shop);
    const body = await this.request(`${base}/messages/text`, token, {
      method: 'POST',
      body: JSON.stringify({ phone, message: text }),
    });
    return {
      providerMessageId: body.id ? String(body.id) : undefined,
      providerStatus: body.status ? String(body.status) : undefined,
    };
  }

  async status(shop: Shop, providerMessageId: string): Promise<StatusResult> {
    const { base, token } = this.config(shop);
    const body = await this.request(`${base}/messages/${encodeURIComponent(providerMessageId)}`, token);
    return { status: String(body.status ?? ''), failureReason: (body.failureReason as string) ?? null };
  }
}

const consoleProvider = new ConsoleProvider();
const sendApiProvider = new SendApiProvider();

/**
 * MESSAGE_PROVIDER=console -> sempre console (desenvolvimento).
 * Qualquer outro valor (padrão "sendapi") -> send-api da barbearia.
 */
export function providerFor(_shop: Shop): MessageProvider {
  return process.env.MESSAGE_PROVIDER === 'console' ? consoleProvider : sendApiProvider;
}
