import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import type { StaffRole } from '@prisma/client';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';

/** `pv` identifica a senha atual: trocar a senha encerra os logins abertos em outros aparelhos. */
export type JwtPayload =
  | { typ: 'customer'; sub: number; pv?: string }
  | { typ: 'staff'; sub: number; shopId: number; role: StaffRole; pv?: string }
  | { typ: 'admin'; sub: number };

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtPayload;
    user: JwtPayload & { iat?: number };
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Login renovado nesta requisição; vai para o navegador no cabeçalho x-renewed-token. */
    renewedToken?: string;
  }
}

/** O login vale 180 dias sem uso. Usando, renova uma vez por dia e não vence. */
export const SESSION_DAYS = 180;
const RENEW_AFTER_S = 24 * 60 * 60;

const passwordVersion = (hash: string) => createHash('sha256').update(hash).digest('hex').slice(0, 16);

export const customerToken = (app: FastifyInstance, c: { id: number; passwordHash: string }) =>
  app.jwt.sign({ typ: 'customer', sub: c.id, pv: passwordVersion(c.passwordHash) }, { expiresIn: `${SESSION_DAYS}d` });

export const staffToken = (app: FastifyInstance, s: { id: number; shopId: number; role: StaffRole; passwordHash: string }) =>
  app.jwt.sign({ typ: 'staff', sub: s.id, shopId: s.shopId, role: s.role, pv: passwordVersion(s.passwordHash) }, { expiresIn: `${SESSION_DAYS}d` });

/** Logins de antes desta versão não têm `pv`: valem até vencer e são renovados no primeiro uso. */
export const samePassword = (u: { pv?: string }, hash: string) => u.pv === undefined || u.pv === passwordVersion(hash);
const needsRenewal = (u: { iat?: number; pv?: string }) => u.pv === undefined || Date.now() / 1000 - (u.iat ?? 0) > RENEW_AFTER_S;

async function verify(req: FastifyRequest) {
  try {
    await req.jwtVerify();
  } catch {
    throw new AppError(401, 'Faça login para continuar');
  }
}

export async function requireCustomer(req: FastifyRequest) {
  await verify(req);
  const u = req.user;
  if (u.typ !== 'customer') throw new AppError(403, 'Acesso de cliente necessário');
  const customer = await prisma.customer.findUnique({ where: { id: u.sub }, select: { id: true, passwordHash: true } });
  if (!customer || !samePassword(u, customer.passwordHash)) throw new AppError(401, 'Faça login para continuar');
  if (needsRenewal(u)) req.renewedToken = customerToken(req.server, customer);
  return u.sub;
}

/** Barbeiro ou dono ativo; retorna o staff e a barbearia. */
export async function requireStaff(req: FastifyRequest, roles?: StaffRole[]) {
  await verify(req);
  const u = req.user;
  if (u.typ !== 'staff') throw new AppError(403, 'Acesso do painel necessário');
  const staff = await prisma.staff.findUnique({ where: { id: u.sub }, include: { shop: true } });
  if (!staff || !staff.active || staff.shop.status !== 'active') throw new AppError(401, 'Acesso revogado');
  if (!samePassword(u, staff.passwordHash)) throw new AppError(401, 'A senha mudou. Entre de novo');
  if (needsRenewal(u)) req.renewedToken = staffToken(req.server, staff);
  if (roles && !roles.includes(staff.role)) throw new AppError(403, 'Sem permissão');
  const { shop, ...rest } = staff;
  return { staff: rest, shop };
}

export type Reply = FastifyReply;
