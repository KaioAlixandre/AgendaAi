import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SESSION_DAYS, customerToken, requireCustomer, requireStaff, samePassword, staffToken, type JwtPayload } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';

/**
 * Cópia do login num cookie HttpOnly. As telas continuam usando o token guardado no navegador; o cookie
 * só serve para recuperá-lo quando o navegador o apaga (o Safari faz isso após 7 dias sem visita).
 */
const kindParams = z.object({ kind: z.enum(['customer', 'staff']) });
const cookieName = (kind: 'customer' | 'staff') => `filux_${kind}`;
const cookieOpts = {
  path: '/api/auth/session',
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
} as const;
const maxAge = SESSION_DAYS * 24 * 60 * 60;

export async function sessionRoutes(app: FastifyInstance) {
  app.put('/auth/session/:kind', async (req, reply) => {
    const { kind } = kindParams.parse(req.params);
    await (kind === 'staff' ? requireStaff(req) : requireCustomer(req));
    const token = req.renewedToken ?? req.headers.authorization!.replace(/^Bearer\s+/i, '');
    reply.setCookie(cookieName(kind), token, { ...cookieOpts, maxAge });
    return { ok: true };
  });

  app.delete('/auth/session/:kind', async (req, reply) => {
    const { kind } = kindParams.parse(req.params);
    reply.clearCookie(cookieName(kind), cookieOpts);
    return { ok: true };
  });

  app.post('/auth/session/:kind/restore', async (req, reply) => {
    const { kind } = kindParams.parse(req.params);
    reply.header('cache-control', 'no-store');
    const token = await renew(app, kind, req.cookies[cookieName(kind)]);
    if (token) reply.setCookie(cookieName(kind), token, { ...cookieOpts, maxAge });
    else if (req.cookies[cookieName(kind)]) reply.clearCookie(cookieName(kind), cookieOpts);
    return { token };
  });
}

/** Token novo se o login do cookie ainda vale (mesma senha, acesso ativo); senão, null. */
async function renew(app: FastifyInstance, kind: 'customer' | 'staff', stored?: string): Promise<string | null> {
  if (!stored) return null;
  let user: JwtPayload;
  try {
    user = app.jwt.verify<JwtPayload>(stored);
  } catch {
    return null;
  }
  if (kind === 'customer' && user.typ === 'customer') {
    const c = await prisma.customer.findUnique({ where: { id: user.sub } });
    return c && samePassword(user, c.passwordHash) ? customerToken(app, c) : null;
  }
  if (kind === 'staff' && user.typ === 'staff') {
    const s = await prisma.staff.findUnique({ where: { id: user.sub }, include: { shop: true } });
    return s && s.active && s.shop.status === 'active' && samePassword(user, s.passwordHash) ? staffToken(app, s) : null;
  }
  return null;
}
