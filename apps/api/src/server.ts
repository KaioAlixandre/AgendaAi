import 'dotenv/config';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { mkdirSync } from 'node:fs';
import { Server } from 'socket.io';
import { ZodError } from 'zod';
import { AppError } from './lib/errors.js';
import { setIo, shopRoom } from './lib/realtime.js';
import { authRoutes } from './routes/auth.js';
import { sessionRoutes } from './routes/session.js';
import { profileRoutes } from './routes/profile.js';
import { publicRoutes } from './routes/public.js';
import { panelRoutes } from './routes/panel.js';
import { settingsRoutes } from './routes/settings.js';
import { catalogRoutes } from './routes/catalog.js';
import { whatsappRoutes } from './routes/whatsapp.js';
import { reportRoutes } from './routes/reports.js';
import { orderRoutes } from './routes/orders.js';
import { paymentRoutes } from './routes/payments.js';
import { sweepPendingCharges } from './queue/pix.js';
import { staffRoutes } from './routes/staff.js';
import { customerRoutes } from './routes/customers.js';
import { cashRoutes } from './routes/cash.js';
import { uploadRoutes, UPLOAD_DIR, MAX_UPLOAD_BYTES } from './routes/uploads.js';
import { startMessageWorker } from './messages/service.js';
import { applySchedules, closeStaleEntries, tickQueues } from './queue/service.js';

const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('Defina JWT_SECRET no .env');

const app = Fastify({ logger: { level: 'info' } });

await app.register(cors, { origin: true });
await app.register(jwt, { secret });
await app.register(cookie);
// Login em uso é renovado sozinho: o navegador troca o token guardado pelo novo.
app.addHook('onSend', async (req, reply) => {
  if (req.renewedToken && reply.statusCode !== 401) reply.header('x-renewed-token', req.renewedToken).header('cache-control', 'no-store');
});
await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
mkdirSync(UPLOAD_DIR, { recursive: true });
await app.register(fastifyStatic, { root: UPLOAD_DIR, prefix: '/uploads/', index: false, list: false });

app.setErrorHandler((err, _req, reply) => {
  if (err instanceof ZodError) {
    return reply.status(400).send({ error: err.issues[0]?.message ?? 'Dados inválidos' });
  }
  if (err instanceof AppError) {
    return reply.status(err.statusCode).send({ error: err.message });
  }
  // Erros 4xx do próprio Fastify/plugins (JSON malformado, corpo grande, arquivo proibido...).
  const status = (err as { statusCode?: number }).statusCode;
  if (status && status >= 400 && status < 500) {
    const messages: Record<number, string> = {
      400: 'Requisição inválida',
      403: 'Acesso negado',
      404: 'Não encontrado',
      413: 'Arquivo ou dados grandes demais',
      415: 'Formato não suportado',
    };
    return reply.status(status).send({ error: messages[status] ?? 'Requisição inválida' });
  }
  app.log.error(err);
  return reply.status(500).send({ error: 'Erro interno' });
});

app.get('/api/health', async () => ({ ok: true }));
await app.register(authRoutes, { prefix: '/api' });
await app.register(sessionRoutes, { prefix: '/api' });
await app.register(profileRoutes, { prefix: '/api' });
await app.register(publicRoutes, { prefix: '/api' });
await app.register(panelRoutes, { prefix: '/api' });
await app.register(settingsRoutes, { prefix: '/api' });
await app.register(catalogRoutes, { prefix: '/api' });
await app.register(whatsappRoutes, { prefix: '/api' });
await app.register(staffRoutes, { prefix: '/api' });
await app.register(customerRoutes, { prefix: '/api' });
await app.register(cashRoutes, { prefix: '/api' });
await app.register(uploadRoutes, { prefix: '/api' });
await app.register(reportRoutes, { prefix: '/api' });
await app.register(orderRoutes, { prefix: '/api' });
await app.register(paymentRoutes, { prefix: '/api' });

const io = new Server(app.server, { cors: { origin: true } });
io.on('connection', (socket) => {
  // Telas públicas, cliente, painel e TV entram na sala da barbearia.
  socket.on('join', (slug: unknown) => {
    if (typeof slug === 'string' && slug.length < 100) socket.join(shopRoom(slug));
  });
});
setIo(io);

startMessageWorker();
await closeStaleEntries();
setInterval(() => closeStaleEntries().catch((e) => app.log.error(e)), 10 * 60_000);
// Abre e fecha as barbearias pelo horário de funcionamento.
setInterval(() => applySchedules().catch((e) => app.log.error(e)), 30_000);
applySchedules().catch((e) => app.log.error(e));
// Mantém a espera correndo nas telas abertas (cliente, painel e TV).
let ticking = false;
setInterval(async () => {
  if (ticking) return;
  ticking = true;
  await tickQueues().catch((e) => app.log.error(e));
  ticking = false;
}, 10_000);
// Confere Pix pendentes no Mercado Pago (o webhook é o caminho principal; isto cobre quando ele não chega).
setInterval(() => sweepPendingCharges().catch((e) => app.log.error(e)), 20_000);

await app.listen({ port: Number(process.env.PORT ?? 3333), host: '0.0.0.0' });
