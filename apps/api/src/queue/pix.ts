import type { PixCharge, Shop, Staff } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { cancelPayment, createPixPayment, getPayment, shopToken } from '../lib/mercadopago.js';
import {
  afterChange,
  assertEntryStock,
  checkFinish,
  completeFinish,
  entryName,
  getFinishable,
  type FinishInput,
} from './service.js';

/**
 * Pix automático: ao finalizar com "Pix (QR Code)", o atendimento não fecha na hora. Geramos uma
 * cobrança no Mercado Pago da barbearia e o QR aparece no painel e na página do cliente. Quando o
 * Mercado Pago confirma o pagamento (webhook ou consulta), o atendimento fecha como qualquer outro.
 */

const PIX_MINUTES = 30;

export const toPanel = (c: PixCharge) => ({
  id: c.id,
  entryId: c.queueEntryId,
  status: c.status,
  amountCents: c.amountCents,
  qrCode: c.qrCode,
  qrBase64: c.qrBase64,
  ticketUrl: c.ticketUrl,
  expiresAt: c.expiresAt,
});

export async function startPixFinish(shop: Shop, staff: Staff, entryId: number, input: FinishInput) {
  const entry = await getFinishable(shop, entryId);
  const pixRows = input.payments.filter((p) => p.method === 'pix_auto');
  if (pixRows.length !== 1) throw new AppError(400, 'Use o Pix automático em uma linha só');
  const { discount } = checkFinish(shop, entry, input);
  await assertEntryStock(shop, entry);
  const token = await shopToken(shop);

  // Um Pix novo substitui o anterior (ex.: o barbeiro mudou o desconto).
  await cancelPending(shop, entryId);

  const amountCents = pixRows[0].amountCents;
  const expiresAt = new Date(Date.now() + PIX_MINUTES * 60_000);
  const created = await prisma.pixCharge.create({
    data: {
      shopId: shop.id,
      queueEntryId: entryId,
      staffId: staff.id,
      amountCents,
      discountCents: discount,
      otherPayments: input.payments.filter((p) => p.method !== 'pix_auto'),
      qrCode: '',
      expiresAt,
    },
  });
  try {
    const mp = await createPixPayment(token, { amountCents, reference: `agendaai-pix-${created.id}`, minutes: PIX_MINUTES });
    const charge = await prisma.pixCharge.update({
      where: { id: created.id },
      data: { mpPaymentId: mp.id, qrCode: mp.qrCode, qrBase64: mp.qrBase64, ticketUrl: mp.ticketUrl },
    });
    await afterChange(shop);
    return toPanel(charge);
  } catch (e) {
    await prisma.pixCharge.delete({ where: { id: created.id } });
    throw e;
  }
}

async function cancelPending(shop: Shop, entryId: number) {
  const old = await prisma.pixCharge.findMany({ where: { shopId: shop.id, queueEntryId: entryId, status: 'pending' } });
  for (const c of old) {
    await prisma.pixCharge.update({ where: { id: c.id }, data: { status: 'cancelled' } });
    if (c.mpPaymentId && shop.mpAccessToken) await cancelPayment(await shopToken(shop), c.mpPaymentId).catch(() => {});
  }
}

export async function getCharge(shop: Shop, id: number) {
  const c = await prisma.pixCharge.findFirst({ where: { id, shopId: shop.id } });
  if (!c) throw new AppError(404, 'Cobrança Pix não encontrada');
  return c;
}

/**
 * Consulta o pagamento no Mercado Pago e aplica o resultado. Nunca confia no conteúdo do webhook:
 * o status vem sempre da API, com o token da própria barbearia.
 */
export async function refreshCharge(shop: Shop, charge: PixCharge): Promise<PixCharge> {
  if (charge.status !== 'pending' || !charge.mpPaymentId) return charge;
  const payment = await getPayment(await shopToken(shop), charge.mpPaymentId);
  if (payment.externalReference !== `agendaai-pix-${charge.id}`) return charge;

  if (payment.state === 'paid') return confirmCharge(shop, charge, payment.id);
  if (payment.state === 'cancelled' || payment.state === 'expired') {
    const expired = payment.state === 'expired' || charge.expiresAt <= new Date();
    const updated = await prisma.pixCharge.update({ where: { id: charge.id }, data: { status: expired ? 'expired' : 'cancelled' } });
    await afterChange(shop);
    return updated;
  }
  return charge;
}

async function confirmCharge(shop: Shop, charge: PixCharge, mpId: string) {
  // Update condicional: webhook e consulta podem chegar juntos, só um fecha o atendimento.
  const { count } = await prisma.pixCharge.updateMany({
    where: { id: charge.id, status: 'pending' },
    data: { status: 'paid', paidAt: new Date() },
  });
  const updated = await prisma.pixCharge.findUniqueOrThrow({ where: { id: charge.id } });
  if (!count) return updated;

  const entry = await prisma.queueEntry.findUnique({
    where: { id: charge.queueEntryId },
    include: { items: true, customer: { select: { id: true, name: true, phone: true } }, staff: { select: { id: true, name: true } } },
  });
  // Já fechado por outro caminho (ex.: cancelado à mão): o pagamento fica registrado só na cobrança.
  if (!entry || (entry.status !== 'in_service' && entry.status !== 'called')) {
    console.warn(`[pix] cobrança ${charge.id} paga, mas o atendimento ${charge.queueEntryId} já estava ${entry?.status}`);
    return updated;
  }
  const others = (Array.isArray(charge.otherPayments) ? charge.otherPayments : []) as { method: never; amountCents: number }[];
  const total = charge.amountCents + others.reduce((s, p) => s + p.amountCents, 0);
  await completeFinish(
    shop,
    charge.staffId,
    entry,
    { subtotal: total + charge.discountCents, discount: charge.discountCents, total },
    [...others, { method: 'pix_auto', amountCents: charge.amountCents, externalId: mpId }],
    { strictStock: false },
  );
  return updated;
}

export async function cancelCharge(shop: Shop, id: number) {
  const charge = await refreshCharge(shop, await getCharge(shop, id));
  if (charge.status === 'paid') throw new AppError(409, 'Esse Pix já foi pago');
  if (charge.status !== 'pending') return;
  await prisma.pixCharge.update({ where: { id }, data: { status: 'cancelled' } });
  if (charge.mpPaymentId) await cancelPayment(await shopToken(shop), charge.mpPaymentId).catch(() => {});
  await afterChange(shop);
}

/** Webhook do Mercado Pago: só diz "o pedido X mudou"; a gente consulta e aplica. */
export async function handleMpNotification(orderId: string) {
  const charge = await prisma.pixCharge.findFirst({ where: { mpPaymentId: orderId } });
  if (!charge) return;
  const shop = await prisma.shop.findUnique({ where: { id: charge.shopId } });
  if (!shop?.mpAccessToken) return;
  await refreshCharge(shop, charge);
}

/** Rede de segurança sem webhook (ex.: ambiente local): confere os Pix pendentes de tempos em tempos. */
export async function sweepPendingCharges() {
  const pending = await prisma.pixCharge.findMany({
    where: { status: 'pending', mpPaymentId: { not: null }, createdAt: { gt: new Date(Date.now() - 2 * 60 * 60_000) } },
    include: { shop: true },
    take: 50,
  });
  for (const c of pending) {
    try {
      const now = await refreshCharge(c.shop, c);
      if (now.status === 'pending' && c.expiresAt <= new Date(Date.now() - 5 * 60_000)) {
        // Venceu há mais de 5 minutos e o Mercado Pago não confirmou: encerra.
        await prisma.pixCharge.updateMany({ where: { id: c.id, status: 'pending' }, data: { status: 'expired' } });
        await afterChange(c.shop);
      }
    } catch (e) {
      console.warn(`[pix] falha ao consultar cobrança ${c.id}:`, (e as Error).message);
    }
  }
}
