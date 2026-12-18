import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Shop } from '@prisma/client';
import { decrypt, encrypt } from '../src/lib/crypto';
import { PermanentSendError, SendApiProvider } from '../src/messages/provider';

beforeAll(() => {
  process.env.ENCRYPTION_KEY = 'chave-de-teste';
});
afterEach(() => vi.unstubAllGlobals());

const shop = () =>
  ({
    id: 1,
    slug: 'demo',
    name: 'Demo',
    sendapiUrl: 'https://api.exemplo.com/',
    sendapiInstance: 'inst-1',
    sendapiToken: encrypt('tok-123'),
  }) as unknown as Shop;

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('crypto', () => {
  it('criptografa e descriptografa', () => {
    const enc = encrypt('segredo');
    expect(enc).not.toContain('segredo');
    expect(decrypt(enc)).toBe('segredo');
  });
});

describe('SendApiProvider', () => {
  it('envia texto com Client-Token e devolve o id da send-api', async () => {
    const fetch = mockFetch(202, { id: 'msg-9', status: 'QUEUED' });
    const r = await new SendApiProvider().send(shop(), '5511999999999', 'Olá');
    expect(r).toEqual({ providerMessageId: 'msg-9', providerStatus: 'QUEUED' });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.exemplo.com/instances/inst-1/messages/text');
    expect((init.headers as Record<string, string>)['Client-Token']).toBe('tok-123');
    expect(JSON.parse(String(init.body))).toEqual({ phone: '5511999999999', message: 'Olá' });
  });

  it('token inválido (403) é erro permanente', async () => {
    mockFetch(403, { error: 'invalid token for this instance' });
    await expect(new SendApiProvider().send(shop(), '55', 'x')).rejects.toBeInstanceOf(PermanentSendError);
  });

  it('limite (429) e erro 5xx são temporários', async () => {
    mockFetch(429, { error: 'rate limit' });
    const err = await new SendApiProvider().send(shop(), '55', 'x').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(PermanentSendError);
  });

  it('sem configuração é erro permanente', async () => {
    const s = { ...shop(), sendapiToken: null } as Shop;
    await expect(new SendApiProvider().send(s, '55', 'x')).rejects.toBeInstanceOf(PermanentSendError);
  });

  it('consulta o status da mensagem', async () => {
    const fetch = mockFetch(200, { status: 'FAILED', failureReason: 'recipient' });
    expect(await new SendApiProvider().status(shop(), 'msg-9')).toEqual({ status: 'FAILED', failureReason: 'recipient' });
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe('https://api.exemplo.com/instances/inst-1/messages/msg-9');
  });
});

describe('maskCodes', () => {
  it('esconde o código de 6 dígitos mas mantém o resto', async () => {
    const { maskCodes } = await import('../src/messages/templates');
    expect(maskCodes('Seu código AgendaAi: 771584. Ele vale por 10 minutos.')).toBe(
      'Seu código AgendaAi: ••••••. Ele vale por 10 minutos.',
    );
  });
});
