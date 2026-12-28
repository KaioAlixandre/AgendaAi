import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { normalizePhone } from '../lib/phone.js';
import { AppError } from '../lib/errors.js';
import { nextFreeSlug, slugify } from '../lib/slug.js';
import { randomInt } from 'node:crypto';
import { enqueueMessage } from '../messages/service.js';

const CODE_TTL_MS = 10 * 60_000;
const MAX_CODES_PER_WINDOW = 3;
const MAX_CODE_ATTEMPTS = 5;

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

  // Cadastro da barbearia pelo site: cria a loja e o dono, que já sai logado no painel.
  app.post('/auth/shop/register', async (req) => {
    const body = z
      .object({
        shopName: z.string().trim().min(2, 'Informe o nome da barbearia').max(80, 'Use um nome de até 80 letras'),
        ownerName: z.string().trim().min(2, 'Informe seu nome').max(80, 'Use um nome de até 80 letras'),
        phone: phoneSchema,
        password: z.string().min(6, 'A senha precisa ter pelo menos 6 caracteres').max(100),
      })
      .parse(req.body);
    const base = slugify(body.shopName);
    if (!base) throw new AppError(400, 'O nome da barbearia precisa ter letras ou números');
    const passwordHash = await bcrypt.hash(body.password, 10);

    // Se outra barbearia pegar o mesmo código no meio do caminho, tenta o próximo.
    for (let attempt = 0; attempt < 5; attempt++) {
      const taken = await prisma.shop.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } });
      const slug = nextFreeSlug(base, taken.map((s) => s.slug));
      try {
        const shop = await prisma.shop.create({
          data: {
            name: body.shopName,
            slug,
            primaryColor: '#b45309',
            staff: { create: { name: body.ownerName, phone: body.phone, passwordHash, role: 'owner' } },
          },
          include: { staff: true },
        });
        const owner = shop.staff[0];
        const token = app.jwt.sign(
          { typ: 'staff', sub: owner.id, shopId: shop.id, role: owner.role },
          { expiresIn: '12h' },
        );
        return { token, staff: { id: owner.id, name: owner.name, role: owner.role }, shop: { slug: shop.slug } };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
        throw err;
      }
    }
    throw new AppError(409, 'Não foi possível gerar o código da barbearia. Tente de novo.');
  });

  // Recuperação de senha: código de 6 dígitos enviado pelo WhatsApp da barbearia
  // em que o cliente está. Sempre responde ok, para não revelar quem tem cadastro.
  app.post('/auth/customer/forgot', async (req) => {
    const body = z.object({ slug: z.string().trim(), phone: phoneSchema }).parse(req.body);
    const [shop, customer] = await Promise.all([
      prisma.shop.findUnique({ where: { slug: body.slug } }),
      prisma.customer.findUnique({ where: { phone: body.phone } }),
    ]);
    if (!shop || shop.status !== 'active' || !customer) return { ok: true };

    const recent = await prisma.passwordReset.count({
      where: { customerId: customer.id, createdAt: { gte: new Date(Date.now() - CODE_TTL_MS) } },
    });
    if (recent >= MAX_CODES_PER_WINDOW) {
      throw new AppError(429, 'Muitos códigos pedidos. Aguarde alguns minutos.');
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await prisma.passwordReset.create({
      data: {
        customerId: customer.id,
        codeHash: await bcrypt.hash(code, 10),
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
      },
    });
    await enqueueMessage(shop, 'otp', customer.phone, { codigo: code });
    return { ok: true };
  });

  app.post('/auth/customer/reset', async (req) => {
    const body = z
      .object({
        phone: phoneSchema,
        code: z.string().trim().regex(/^\d{6}$/, 'O código tem 6 números'),
        password: z.string().min(4, 'A senha precisa ter pelo menos 4 caracteres'),
      })
      .parse(req.body);
    const invalid = new AppError(400, 'Código inválido ou expirado');
    const customer = await prisma.customer.findUnique({ where: { phone: body.phone } });
    if (!customer) throw invalid;

    const reset = await prisma.passwordReset.findFirst({
      where: { customerId: customer.id, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { id: 'desc' },
    });
    if (!reset || reset.attempts >= MAX_CODE_ATTEMPTS) throw invalid;

    if (!(await bcrypt.compare(body.code, reset.codeHash))) {
      await prisma.passwordReset.update({ where: { id: reset.id }, data: { attempts: { increment: 1 } } });
      throw invalid;
    }

    await prisma.$transaction([
      prisma.customer.update({
        where: { id: customer.id },
        data: { passwordHash: await bcrypt.hash(body.password, 10) },
      }),
      // Invalida este e qualquer outro código pendente.
      prisma.passwordReset.updateMany({
        where: { customerId: customer.id, usedAt: null },
        data: { usedAt: new Date() },
      }),
    ]);
    const token = app.jwt.sign({ typ: 'customer', sub: customer.id }, { expiresIn: '30d' });
    return { token, customer: { id: customer.id, name: customer.name, phone: customer.phone } };
  });
}
