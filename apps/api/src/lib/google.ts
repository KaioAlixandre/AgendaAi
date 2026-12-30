import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { AppError } from './errors.js';

/** ID do cliente OAuth do Filux no Google. Vazio = o botão não aparece. */
export const googleClientId = () => process.env.GOOGLE_CLIENT_ID?.trim() || null;

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

/** Confere a credencial que o botão do Google entregou ao navegador e devolve quem é a pessoa. */
export async function verifyGoogle(credential: string, keys: JWTVerifyGetKey = googleKeys): Promise<{ id: string; name: string }> {
  const audience = googleClientId();
  if (!audience) throw new AppError(503, 'O login com o Google não está disponível');
  try {
    const { payload } = await jwtVerify(credential, keys, {
      audience,
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      algorithms: ['RS256'],
      requiredClaims: ['sub', 'exp'],
    });
    return { id: payload.sub!, name: typeof payload.name === 'string' ? payload.name.trim() : '' };
  } catch (err) {
    if (err instanceof errors.JWTExpired) throw new AppError(401, 'O login do Google expirou. Volte e toque no botão de novo.');
    // Erro de rede ao buscar as chaves não é culpa da credencial.
    if (!(err instanceof errors.JOSEError) || err instanceof errors.JWKSTimeout) {
      throw new AppError(503, 'Não foi possível falar com o Google. Tente de novo.');
    }
    throw new AppError(401, 'Não foi possível confirmar sua conta do Google. Tente de novo.');
  }
}
