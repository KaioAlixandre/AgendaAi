import type { FastifyReply, FastifyRequest } from 'fastify';
import type { StaffRole } from '@prisma/client';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';

export type JwtPayload =
  | { typ: 'customer'; sub: number }
  | { typ: 'staff'; sub: number; shopId: number; role: StaffRole }
  | { typ: 'admin'; sub: number };

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtPayload;
    user: JwtPayload;
  }
}

async function verify(req: FastifyRequest) {
  try {
    await req.jwtVerify();
  } catch {
    throw new AppError(401, 'Faça login para continuar');
  }
}

export async function requireCustomer(req: FastifyRequest) {
  await verify(req);
  if (req.user.typ !== 'customer') throw new AppError(403, 'Acesso de cliente necessário');
  return req.user.sub;
}

/** Barbeiro ou dono ativo; retorna o staff e a barbearia. */
export async function requireStaff(req: FastifyRequest, roles?: StaffRole[]) {
  await verify(req);
  const u = req.user;
  if (u.typ !== 'staff') throw new AppError(403, 'Acesso do painel necessário');
  const staff = await prisma.staff.findUnique({ where: { id: u.sub }, include: { shop: true } });
  if (!staff || !staff.active || staff.shop.status !== 'active') throw new AppError(401, 'Acesso revogado');
  if (roles && !roles.includes(staff.role)) throw new AppError(403, 'Sem permissão');
  const { shop, ...rest } = staff;
  return { staff: rest, shop };
}

export type Reply = FastifyReply;
