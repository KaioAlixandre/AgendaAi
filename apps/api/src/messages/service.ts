import type { NotificationType, Shop } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { formatOpeningHours, scheduleStatus } from '../lib/operation.js';
import { PermanentSendError, providerFor } from './provider.js';
import { DEFAULT_TEMPLATES, maskCodes, render, waitText } from './templates.js';

const MAX_ATTEMPTS = 5;
/** Espera antes da próxima tentativa: 15s, 30s, 45s... */
const RETRY_BASE_MS = 15_000;
/** Por quanto tempo acompanhamos o status na send-api depois do envio. */
const TRACK_WINDOW_MS = 60 * 60_000;
const PENDING_PROVIDER_STATUS = ['QUEUED', 'PROCESSING'];

export const publicBaseUrl = () => process.env.PUBLIC_WEB_URL ?? 'http://localhost:5173';

export async function renderMessage(shop: Shop, type: NotificationType, vars: Record<string, string | number>) {
  const custom = await prisma.messageTemplate.findUnique({
    where: { shopId_type: { shopId: shop.id, type } },
  });
  return render(custom?.body ?? DEFAULT_TEMPLATES[type], {
    barbearia: shop.name,
    link: `${publicBaseUrl()}/b/${shop.slug}`,
    horarios: formatOpeningHours(shop),
    // Linha pronta do motivo da pausa; vazia quando não há motivo.
    motivo: shop.pauseReason ? `\n*Motivo:* ${shop.pauseReason}` : '',
    // Linha pronta do titular da chave Pix; vazia quando não foi informado.
    titular: shop.pixKeyName ? `\nTitular: ${shop.pixKeyName}` : '',
    proxima_abertura: scheduleStatus(shop)?.label ?? 'Sem horário de funcionamento cadastrado',
    ...('posicao' in vars ? { espera: waitText(type, Number(vars.posicao), Number(vars.tempo)) } : {}),
    ...vars,
  });
}

/** Coloca uma mensagem na fila de envio (o worker envia de forma assíncrona). */
export async function enqueueMessage(
  shop: Shop,
  type: NotificationType,
  phone: string | null | undefined,
  vars: Record<string, string | number>,
  queueEntryId?: number,
) {
  if (!phone) return;
  const body = await renderMessage(shop, type, vars);
  await prisma.notification.create({
    data: { shopId: shop.id, queueEntryId, type, phone, body },
  });
}

/** Chave Pix em duas mensagens: a explicação e só a chave, para o cliente copiar com um toque. */
export async function enqueuePixKey(shop: Shop, phone: string, vars: { nome: string; valor: string }, queueEntryId: number) {
  if (!shop.pixKey) return;
  const base = { shopId: shop.id, queueEntryId, type: 'pix_key' as const, phone };
  const body = await renderMessage(shop, 'pix_key', vars);
  await prisma.$transaction([
    prisma.notification.create({ data: { ...base, body } }),
    prisma.notification.create({ data: { ...base, body: shop.pixKey } }),
  ]);
}

/** Envia na hora, sem fila (usado no "Enviar teste" do painel). */
export async function sendNow(shop: Shop, phone: string, text: string) {
  return providerFor(shop).send(shop, phone, text);
}

const errMsg = (err: unknown) => String(err instanceof Error ? err.message : err).slice(0, 1000);

async function sendPending() {
  const now = new Date();
  const pending = await prisma.notification.findMany({
    where: {
      status: 'pending',
      attempts: { lt: MAX_ATTEMPTS },
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    },
    include: { shop: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 20,
  });

  for (const n of pending) {
    const attempts = n.attempts + 1;
    try {
      const r = await providerFor(n.shop).send(n.shop, n.phone, n.body);
      await prisma.notification.update({
        where: { id: n.id },
        data: {
          status: 'sent',
          sentAt: new Date(),
          attempts,
          lastError: null,
          providerMessageId: r.providerMessageId ?? null,
          providerStatus: r.providerStatus ?? null,
          // Depois de enviado, o código não precisa mais ficar guardado em texto puro.
          ...(n.type === 'otp' ? { body: maskCodes(n.body) } : {}),
        },
      });
    } catch (err) {
      const permanent = err instanceof PermanentSendError || attempts >= MAX_ATTEMPTS;
      await prisma.notification.update({
        where: { id: n.id },
        data: {
          attempts,
          lastError: errMsg(err),
          status: permanent ? 'failed' : 'pending',
          nextAttemptAt: permanent ? null : new Date(Date.now() + RETRY_BASE_MS * attempts),
        },
      });
    }
  }
}

/** Confere na send-api se as mensagens aceitas foram enviadas de fato ou falharam lá. */
async function syncProviderStatus() {
  const since = new Date(Date.now() - TRACK_WINDOW_MS);
  const tracking = await prisma.notification.findMany({
    where: {
      status: 'sent',
      providerMessageId: { not: null },
      providerStatus: { in: PENDING_PROVIDER_STATUS },
      sentAt: { gte: since },
    },
    include: { shop: true },
    take: 50,
  });

  for (const n of tracking) {
    const provider = providerFor(n.shop);
    if (!provider.status) continue;
    try {
      const s = await provider.status(n.shop, n.providerMessageId!);
      if (!s.status || s.status === n.providerStatus) continue;
      await prisma.notification.update({
        where: { id: n.id },
        data:
          s.status === 'FAILED'
            ? { providerStatus: s.status, status: 'failed', lastError: s.failureReason ?? 'Falhou na send-api' }
            : { providerStatus: s.status },
      });
    } catch {
      // Consulta de status é best-effort; tenta de novo no próximo ciclo.
    }
  }
}

function loop(fn: () => Promise<void>, intervalMs: number) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await fn();
    } catch (e) {
      console.error('[mensagens]', e);
    } finally {
      running = false;
    }
  }, intervalMs);
  return () => clearInterval(timer);
}

export function startMessageWorker() {
  const stopSend = loop(sendPending, 3000);
  const stopSync = loop(syncProviderStatus, 15_000);
  return () => {
    stopSend();
    stopSync();
  };
}

/** Tenta de novo uma mensagem que falhou. */
export async function retryNotification(shopId: number, id: number) {
  const { count } = await prisma.notification.updateMany({
    where: { id, shopId, status: 'failed' },
    data: { status: 'pending', attempts: 0, nextAttemptAt: null, lastError: null, providerStatus: null },
  });
  return count > 0;
}
