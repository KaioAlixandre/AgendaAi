import type { NotificationType, Shop } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { createProvider } from './provider.js';
import { DEFAULT_TEMPLATES, render } from './templates.js';

const MAX_ATTEMPTS = 5;
const provider = createProvider();

export const publicBaseUrl = () => process.env.PUBLIC_WEB_URL ?? 'http://localhost:5173';

/** Coloca uma mensagem na fila de envio (o worker envia de forma assíncrona). */
export async function enqueueMessage(
  shop: Shop,
  type: NotificationType,
  phone: string | null | undefined,
  vars: Record<string, string | number>,
  queueEntryId?: number,
) {
  if (!phone) return;
  const custom = await prisma.messageTemplate.findUnique({
    where: { shopId_type: { shopId: shop.id, type } },
  });
  const body = render(custom?.body ?? DEFAULT_TEMPLATES[type], {
    barbearia: shop.name,
    link: `${publicBaseUrl()}/b/${shop.slug}`,
    ...vars,
  });
  await prisma.notification.create({
    data: { shopId: shop.id, queueEntryId, type, phone, body },
  });
}

let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const pending = await prisma.notification.findMany({
      where: { status: 'pending', attempts: { lt: MAX_ATTEMPTS } },
      include: { shop: true },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });
    for (const n of pending) {
      try {
        await provider.send(n.shop, n.phone, n.body);
        await prisma.notification.update({
          where: { id: n.id },
          data: { status: 'sent', sentAt: new Date(), attempts: { increment: 1 } },
        });
      } catch (err) {
        const attempts = n.attempts + 1;
        await prisma.notification.update({
          where: { id: n.id },
          data: {
            attempts,
            lastError: String(err instanceof Error ? err.message : err),
            status: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
          },
        });
      }
    }
  } finally {
    running = false;
  }
}

export function startMessageWorker(intervalMs = 3000) {
  const timer = setInterval(() => {
    tick().catch((e) => console.error('[mensagens]', e));
  }, intervalMs);
  return () => clearInterval(timer);
}
