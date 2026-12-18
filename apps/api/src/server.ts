import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { Server } from 'socket.io';
import { ZodError } from 'zod';
import { AppError } from './lib/errors.js';
import { setIo, shopRoom } from './lib/realtime.js';
import { authRoutes } from './routes/auth.js';
import { publicRoutes } from './routes/public.js';
import { panelRoutes } from './routes/panel.js';
import { settingsRoutes } from './routes/settings.js';
import { startMessageWorker } from './messages/service.js';
import { closeStaleEntries } from './queue/service.js';

const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('Defina JWT_SECRET no .env');

const app = Fastify({ logger: { level: 'info' } });

await app.register(cors, { origin: true });
await app.register(jwt, { secret });

app.setErrorHandler((err, _req, reply) => {
  if (err instanceof ZodError) {
    return reply.status(400).send({ error: err.issues[0]?.message ?? 'Dados inválidos' });
  }
  if (err instanceof AppError) {
    return reply.status(err.statusCode).send({ error: err.message });
  }
  app.log.error(err);
  return reply.status(500).send({ error: 'Erro interno' });
});

app.get('/api/health', async () => ({ ok: true }));
await app.register(authRoutes, { prefix: '/api' });
await app.register(publicRoutes, { prefix: '/api' });
await app.register(panelRoutes, { prefix: '/api' });
await app.register(settingsRoutes, { prefix: '/api' });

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

await app.listen({ port: Number(process.env.PORT ?? 3333), host: '0.0.0.0' });
