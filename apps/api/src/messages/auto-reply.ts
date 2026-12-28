import type { Shop } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { normalizePhone } from '../lib/phone.js';
import { pauseInfo, shouldAutoReply } from '../queue/logic.js';
import { enqueueMessage } from './service.js';

/** Dados do evento "message.received" da send-api que usamos. */
export interface InboundMessage {
  phone?: unknown;
  senderPhone?: unknown;
  remoteJid?: unknown;
  from?: unknown;
  isGroup?: unknown;
  fromMe?: unknown;
  pushName?: unknown;
  upsertType?: unknown;
}

/** Telefone de quem mandou (só dígitos). Null para grupos, listas, canais e contatos só com LID. */
export function senderPhoneOf(data: InboundMessage): string | null {
  const jid = String(data.remoteJid ?? data.from ?? '');
  if (data.isGroup === true || /@(g\.us|broadcast|newsletter)$/.test(jid)) return null;
  const raw = [data.senderPhone, data.phone, jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : null].find(
    (v) => typeof v === 'string' && v.trim(),
  ) as string | undefined;
  if (!raw) return null;
  const br = normalizePhone(raw);
  if (br) return br;
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** Primeiro nome do contato no WhatsApp, se parecer um nome. */
function firstName(pushName: unknown): string {
  if (typeof pushName !== 'string') return '';
  const first = pushName.trim().split(/\s+/)[0] ?? '';
  return /\p{L}/u.test(first) ? first.slice(0, 40) : '';
}

/**
 * Cliente mandou mensagem para o WhatsApp da barbearia: responde com o link da fila
 * (aberta), com o aviso de pausa e o motivo (pausada) ou com os horários (fechada).
 * Uma resposta por período: quem escreveu com a loja fechada ou pausada recebe o
 * link quando escrever de novo com ela aberta.
 */
export async function handleInboundMessage(shop: Shop, data: InboundMessage): Promise<string> {
  if (data.fromMe === true) return 'from me';
  // "append" é histórico sincronizado ao conectar: não responde mensagem antiga.
  if (data.upsertType !== undefined && data.upsertType !== 'notify') return 'history';
  if (shop.status !== 'active') return 'shop blocked';
  const phone = senderPhoneOf(data);
  if (!phone) return 'no phone';
  if (shop.whatsappPhone && phone === shop.whatsappPhone.replace(/\D/g, '')) return 'own number';
  // Conta para o relatório de engajamento (toda mensagem, respondida ou não).
  await prisma.inboundMessage.create({ data: { shopId: shop.id, phone } });

  // Lê o estado atual (o objeto shop pode ser de antes de abrir/fechar).
  const current = await prisma.shop.findUniqueOrThrow({ where: { id: shop.id } });
  const open = current.queueOpen;
  const now = new Date();
  const last = await prisma.autoReply.findUnique({ where: { shopId_phone: { shopId: shop.id, phone } } });
  if (!shouldAutoReply(last, open, current.queueOpenChangedAt)) return 'already replied';

  // Reserva a resposta de forma atômica: duas mensagens seguidas geram uma resposta só.
  if (!last) {
    try {
      await prisma.autoReply.create({ data: { shopId: shop.id, phone, lastOpen: open, lastRepliedAt: now } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return 'already replied';
      throw err;
    }
  } else {
    const { count } = await prisma.autoReply.updateMany({
      where: { id: last.id, lastOpen: last.lastOpen, lastRepliedAt: last.lastRepliedAt },
      data: { lastOpen: open, lastRepliedAt: now },
    });
    if (count === 0) return 'already replied';
  }

  const type = open ? 'welcome_open' : pauseInfo(current).paused ? 'welcome_paused' : 'welcome_closed';
  await enqueueMessage(current, type, phone, { nome: firstName(data.pushName) });
  return `replied ${type}`;
}
