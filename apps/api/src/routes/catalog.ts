import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import { imageUrlSchema as imageUrl } from '../lib/images.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });

const serviceFields = z.object({
  name: z.string().trim().min(1, 'Informe o nome').max(80),
  priceCents: z.number().int().min(0, 'Preço inválido').max(10_000_00),
  /** Total, com a pausa incluída. */
  durationMin: z.number().int().min(5, 'A duração mínima é 5 min').max(480, 'Duração muito longa'),
  /** Química: aplicação, depois o produto age com o barbeiro livre; o resto é a finalização. */
  beforeMin: z.number().int().min(0).default(0),
  pauseMin: z.number().int().min(0).default(0),
  imageUrl,
  active: z.boolean().default(true),
});
const serviceBody = serviceFields
  .refine((s) => !s.pauseMin || s.beforeMin > 0, 'Informe o tempo de aplicação')
  .refine((s) => !s.pauseMin || s.beforeMin + s.pauseMin <= s.durationMin, 'A duração total precisa incluir a aplicação e a pausa')
  .transform((s) => (s.pauseMin ? s : { ...s, beforeMin: 0 }));

const productBody = z.object({
  name: z.string().trim().min(1, 'Informe o nome').max(80),
  priceCents: z.number().int().min(0, 'Preço inválido').max(10_000_00),
  stockQty: z.number().int().min(0, 'Estoque não pode ser negativo').max(100_000),
  imageUrl,
  active: z.boolean().default(true),
});

export async function catalogRoutes(app: FastifyInstance) {
  // ---------------------------------------------------------- serviços
  app.get('/panel/catalog/services', async (req) => {
    const { shop } = await requireStaff(req);
    return prisma.service.findMany({ where: { shopId: shop.id }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] });
  });

  app.post('/panel/catalog/services', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const body = serviceBody.parse(req.body);
    const last = await prisma.service.aggregate({ where: { shopId: shop.id }, _max: { sort: true } });
    return prisma.service.create({ data: { ...body, shopId: shop.id, sort: (last._max.sort ?? 0) + 1 } });
  });

  app.put('/panel/catalog/services/:id', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const body = serviceBody.parse(req.body);
    const { count } = await prisma.service.updateMany({ where: { id, shopId: shop.id }, data: body });
    if (!count) throw new AppError(404, 'Serviço não encontrado');
    return prisma.service.findUnique({ where: { id } });
  });

  app.patch('/panel/catalog/services/:id/active', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    const { count } = await prisma.service.updateMany({ where: { id, shopId: shop.id }, data: { active } });
    if (!count) throw new AppError(404, 'Serviço não encontrado');
    return { ok: true };
  });

  /** Nova ordem (é a ordem que o cliente vê na página da barbearia). */
  app.put('/panel/catalog/services-order', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { ids } = z.object({ ids: z.array(z.number().int().positive()).max(200) }).parse(req.body);
    const mine = await prisma.service.findMany({ where: { shopId: shop.id }, select: { id: true } });
    const valid = new Set(mine.map((s) => s.id));
    if (ids.length !== valid.size || ids.some((id) => !valid.has(id))) throw new AppError(400, 'Lista de serviços inválida');
    await prisma.$transaction(ids.map((id, i) => prisma.service.update({ where: { id }, data: { sort: i + 1 } })));
    return { ok: true };
  });

  // O histórico guarda nome e preço copiados, então excluir não apaga atendimentos antigos.
  app.delete('/panel/catalog/services/:id', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const { count } = await prisma.service.deleteMany({ where: { id, shopId: shop.id } });
    if (!count) throw new AppError(404, 'Serviço não encontrado');
    return { ok: true };
  });

  // ---------------------------------------------------------- produtos
  app.get('/panel/catalog/products', async (req) => {
    const { shop } = await requireStaff(req);
    return prisma.product.findMany({ where: { shopId: shop.id }, orderBy: [{ id: 'asc' }] });
  });

  app.post('/panel/catalog/products', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const body = productBody.parse(req.body);
    return prisma.product.create({ data: { ...body, shopId: shop.id } });
  });

  app.put('/panel/catalog/products/:id', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const body = productBody.parse(req.body);
    const { count } = await prisma.product.updateMany({ where: { id, shopId: shop.id }, data: body });
    if (!count) throw new AppError(404, 'Produto não encontrado');
    return prisma.product.findUnique({ where: { id } });
  });

  app.patch('/panel/catalog/products/:id/active', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    const { count } = await prisma.product.updateMany({ where: { id, shopId: shop.id }, data: { active } });
    if (!count) throw new AppError(404, 'Produto não encontrado');
    return { ok: true };
  });

  /** Entrada (+) ou saída (−) de estoque. Nunca deixa ficar negativo. */
  app.post('/panel/catalog/products/:id/stock', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const { delta } = z.object({ delta: z.number().int().min(-100_000).max(100_000).refine((d) => d !== 0) }).parse(req.body);
    const { count } = await prisma.product.updateMany({
      where: { id, shopId: shop.id, ...(delta < 0 ? { stockQty: { gte: -delta } } : {}) },
      data: { stockQty: { increment: delta } },
    });
    if (!count) {
      const exists = await prisma.product.findFirst({ where: { id, shopId: shop.id } });
      throw exists ? new AppError(409, 'Estoque insuficiente para essa saída') : new AppError(404, 'Produto não encontrado');
    }
    return prisma.product.findUnique({ where: { id } });
  });

  app.delete('/panel/catalog/products/:id', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const { count } = await prisma.product.deleteMany({ where: { id, shopId: shop.id } });
    if (!count) throw new AppError(404, 'Produto não encontrado');
    return { ok: true };
  });
}
