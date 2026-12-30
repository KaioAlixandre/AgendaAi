import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { verifyGoogle } from '../src/lib/google.js';

let good: CryptoKey, other: CryptoKey, keys: ReturnType<typeof createLocalJWKSet>;
const before = process.env.GOOGLE_CLIENT_ID;

const credential = (o: { aud?: string; iss?: string; exp?: string; key?: CryptoKey } = {}) =>
  new SignJWT({ name: ' Ana Souza ' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setSubject('123')
    .setAudience(o.aud ?? 'filux-id')
    .setIssuer(o.iss ?? 'https://accounts.google.com')
    .setExpirationTime(o.exp ?? '1h')
    .sign(o.key ?? good);

beforeAll(async () => {
  const a = await generateKeyPair('RS256');
  good = a.privateKey as CryptoKey;
  other = (await generateKeyPair('RS256')).privateKey as CryptoKey;
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(a.publicKey)), kid: 'k1', alg: 'RS256' }] });
});
beforeEach(() => void (process.env.GOOGLE_CLIENT_ID = 'filux-id'));
afterEach(() => {
  if (before === undefined) delete process.env.GOOGLE_CLIENT_ID;
  else process.env.GOOGLE_CLIENT_ID = before;
});

describe('credencial do Google', () => {
  it('aceita a credencial emitida para o Filux', async () => {
    expect(await verifyGoogle(await credential(), keys)).toEqual({ id: '123', name: 'Ana Souza' });
  });
  it('recusa credencial de outro site, outro emissor ou assinatura falsa', async () => {
    for (const c of [await credential({ aud: 'outro-site' }), await credential({ iss: 'https://falso.com' }), await credential({ key: other }), 'lixo']) {
      await expect(verifyGoogle(c, keys)).rejects.toMatchObject({ statusCode: 401 });
    }
  });
  it('recusa credencial vencida', async () => {
    await expect(verifyGoogle(await credential({ exp: '-1h' }), keys)).rejects.toThrow('expirou');
  });
  it('fica indisponível sem o ID do cliente configurado', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    await expect(verifyGoogle('x', keys)).rejects.toMatchObject({ statusCode: 503 });
  });
});
