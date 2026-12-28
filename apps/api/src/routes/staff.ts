import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireStaff } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { todayIn } from '../lib/date.js';

const idParams = z.object({ id: z.coerce.number().int().positive() });

const phone = z.string().transform((v, ctx) => {
  const p = normalizePhone(v);
  if (!p) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Telefone inválido' });
  return p ?? '';
});

const baseBody = {
  name: z.string().trim().min(2, 'Informe o nome').max(80),
  phone,
  role: z.enum(['owner', 'barber']),
  attends: z.boolean(),
};
const createBody = z.object({
  ...baseBody,
  password: z.string().min(4, 'A senha precisa ter pelo menos 4 caracteres').max(100),
});
const updateBody = z.object({
  ...baseBody,
  /** Vazio = mantém a senha atual. */
  password: z.string().max(100).optional().default(''),
});

const select = { id: true, name: true, phone: true, role: true, attends: true, active: true, createdAt: true } as const;

/** Erro de telefone repetido na mesma barbearia (o login é por telefone). */
function duplicatePhone(e: unknown): never {
  if ((e as { code?: string }).code === 'P2002') throw new AppError(409, 'Já existe alguém da equipe com esse telefone');
  throw e;
}

export async function staffRoutes(app: FastifyInstance) {
  // A equipe com o número de atendimentos finalizados hoje.
  app.get('/panel/staff', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const [staff, doneToday] = await Promise.all([
      prisma.staff.findMany({ where: { shopId: shop.id }, select, orderBy: [{ active: 'desc' }, { role: 'asc' }, { name: 'asc' }] }),
      prisma.queueEntry.groupBy({
        by: ['staffId'],
        where: { shopId: shop.id, queueDate: todayIn(shop.timezone), status: 'done' },
        _count: true,
      }),
    ]);
    const counts = new Map(doneToday.map((d) => [d.staffId, d._count]));
    return staff.map((s) => ({ ...s, doneToday: counts.get(s.id) ?? 0 }));
  });

  app.post('/panel/staff', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { password, ...body } = createBody.parse(req.body);
    const created = await prisma.staff
      .create({ data: { ...body, shopId: shop.id, passwordHash: await bcrypt.hash(password, 10) }, select })
      .catch(duplicatePhone);
    return created;
  });

  app.put('/panel/staff/:id', async (req) => {
    const { shop, staff: me } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const { password, ...body } = updateBody.parse(req.body);
    if (password && password.length < 4) throw new AppError(400, 'A senha precisa ter pelo menos 4 caracteres');
    const target = await prisma.staff.findFirst({ where: { id, shopId: shop.id } });
    if (!target) throw new AppError(404, 'Pessoa não encontrada');
    if (target.role === 'owner' && body.role !== 'owner') {
      if (id === me.id) throw new AppError(409, 'Você não pode tirar o seu próprio acesso de dono');
      await ensureAnotherOwner(shop.id, id);
    }
    const updated = await prisma.staff
      .update({
        where: { id },
        data: { ...body, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) },
        select,
      })
      .catch(duplicatePhone);
    return updated;
  });

  /** "Atendendo": entra na conta de barbeiros livres da fila (tempo de espera). */
  app.patch('/panel/staff/:id/attends', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const { attends } = z.object({ attends: z.boolean() }).parse(req.body);
    const { count } = await prisma.staff.updateMany({ where: { id, shopId: shop.id }, data: { attends } });
    if (!count) throw new AppError(404, 'Pessoa não encontrada');
    return { ok: true };
  });

  /**
   * Desativar tira o acesso ao painel e da fila, mas mantém o histórico de atendimentos.
   * (Não existe excluir: os atendimentos antigos apontam para o barbeiro.)
   */
  app.patch('/panel/staff/:id/active', async (req) => {
    const { shop, staff: me } = await requireStaff(req, ['owner']);
    const { id } = idParams.parse(req.params);
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    const target = await prisma.staff.findFirst({ where: { id, shopId: shop.id } });
    if (!target) throw new AppError(404, 'Pessoa não encontrada');
    if (!active) {
      if (id === me.id) throw new AppError(409, 'Você não pode desativar o seu próprio acesso');
      if (target.role === 'owner') await ensureAnotherOwner(shop.id, id);
      const busy = await prisma.queueEntry.findFirst({
        where: { staffId: id, queueDate: todayIn(shop.timezone), status: { in: ['called', 'in_service'] } },
      });
      if (busy) throw new AppError(409, 'Essa pessoa está com um cliente agora. Finalize o atendimento antes.');
    }
    await prisma.staff.update({ where: { id }, data: { active } });
    return { ok: true };
  });
}

async function ensureAnotherOwner(shopId: number, exceptId: number) {
  const others = await prisma.staff.count({ where: { shopId, role: 'owner', active: true, id: { not: exceptId } } });
  if (!others) throw new AppError(409, 'A barbearia precisa ter pelo menos um dono ativo');
}
