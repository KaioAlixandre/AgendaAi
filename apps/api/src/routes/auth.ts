import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { normalizePhone } from '../lib/phone.js';
import { AppError } from '../lib/errors.js';

const phoneSchema = z
  .string()
  .transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'WhatsApp inválido' });
    return p ?? '';
  });

export async function authRoutes(app: FastifyInstance) {
  app.post('/auth/customer/register', async (req) => {
    const body = z
      .object({
        name: z.string().trim().min(2, 'Informe seu nome'),
        phone: phoneSchema,
        password: z.string().min(4, 'A senha precisa ter pelo menos 4 caracteres'),
      })
      .parse(req.body);
    if (await prisma.customer.findUnique({ where: { phone: body.phone } })) {
      throw new AppError(409, 'Este WhatsApp já tem cadastro. Faça login.');
    }
    const customer = await prisma.customer.create({
      data: { name: body.name, phone: body.phone, passwordHash: await bcrypt.hash(body.password, 10) },
    });
    const token = app.jwt.sign({ typ: 'customer', sub: customer.id }, { expiresIn: '30d' });
    return { token, customer: { id: customer.id, name: customer.name, phone: customer.phone } };
  });

  app.post('/auth/customer/login', async (req) => {
    const body = z.object({ phone: phoneSchema, password: z.string() }).parse(req.body);
    const customer = await prisma.customer.findUnique({ where: { phone: body.phone } });
    if (!customer || !(await bcrypt.compare(body.password, customer.passwordHash))) {
      throw new AppError(401, 'WhatsApp ou senha incorretos');
    }
    const token = app.jwt.sign({ typ: 'customer', sub: customer.id }, { expiresIn: '30d' });
    return { token, customer: { id: customer.id, name: customer.name, phone: customer.phone } };
  });

  app.post('/auth/staff/login', async (req) => {
    const body = z.object({ slug: z.string().trim(), phone: phoneSchema, password: z.string() }).parse(req.body);
    const shop = await prisma.shop.findUnique({ where: { slug: body.slug } });
    const staff = shop
      ? await prisma.staff.findUnique({ where: { shopId_phone: { shopId: shop.id, phone: body.phone } } })
      : null;
    if (!shop || !staff || !staff.active || !(await bcrypt.compare(body.password, staff.passwordHash))) {
      throw new AppError(401, 'Barbearia, telefone ou senha incorretos');
    }
    if (shop.status !== 'active') throw new AppError(403, 'Barbearia bloqueada');
    const token = app.jwt.sign(
      { typ: 'staff', sub: staff.id, shopId: shop.id, role: staff.role },
      { expiresIn: '12h' },
    );
    return { token, staff: { id: staff.id, name: staff.name, role: staff.role }, shop: { slug: shop.slug } };
  });
}
