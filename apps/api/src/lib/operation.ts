import type { PaymentMethod, Prisma, Shop } from '@prisma/client';
import { z } from 'zod';
import { AppError } from './errors.js';

/** Formas que a equipe registra na mão (o Pix automático vem do gateway, não é escolhido aqui). */
export const MANUAL_METHODS = ['pix_manual', 'cash', 'debit', 'credit'] as const;
export type ManualMethod = (typeof MANUAL_METHODS)[number];

const METHOD_LABEL: Record<ManualMethod, string> = {
  pix_manual: 'Pix',
  cash: 'Dinheiro',
  debit: 'Cartão de débito',
  credit: 'Cartão de crédito',
};

export const acceptedPaymentsSchema = z
  .array(z.enum(MANUAL_METHODS))
  .min(1, 'Deixe pelo menos uma forma de pagamento ativa')
  .transform((list) => MANUAL_METHODS.filter((m) => list.includes(m)));

export function acceptedPayments(shop: Pick<Shop, 'acceptedPayments'>): ManualMethod[] {
  const parsed = acceptedPaymentsSchema.safeParse(shop.acceptedPayments);
  return parsed.success ? parsed.data : [...MANUAL_METHODS];
}

/** Recusa pagamento numa forma que a barbearia desativou. O Pix automático depende do Mercado Pago conectado. */
export function assertAccepted(shop: Pick<Shop, 'acceptedPayments'> & { mpAccessToken?: string | null }, methods: PaymentMethod[]) {
  if (methods.includes('pix_auto') && !shop.mpAccessToken) {
    throw new AppError(400, 'Conecte o Mercado Pago em Pagamentos para cobrar no Pix automático');
  }
  const ok = acceptedPayments(shop) as PaymentMethod[];
  const bad = methods.find((m) => m !== 'pix_auto' && !ok.includes(m));
  if (bad) {
    const label = METHOD_LABEL[bad as ManualMethod] ?? bad;
    throw new AppError(400, `${label} não está entre as formas de pagamento aceitas`);
  }
}

// ---------------------------------------------------------------- horários

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido');

export const openingHoursSchema = z
  .array(z.object({ open: z.boolean(), start: time, end: time }))
  .length(7)
  .superRefine((days, ctx) => {
    days.forEach((d, i) => {
      if (d.open && d.end <= d.start) {
        ctx.addIssue({ code: 'custom', path: [i], message: `${DAY_NAMES[i]}: o fechamento precisa ser depois da abertura` });
      }
    });
  });
export type OpeningHours = z.infer<typeof openingHoursSchema>;

export const DAY_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export function openingHours(shop: Pick<Shop, 'openingHours'>): OpeningHours | null {
  const parsed = openingHoursSchema.safeParse(shop.openingHours);
  return parsed.success ? parsed.data : null;
}

/** Dia da semana (0 = domingo) e minutos do dia no fuso da barbearia. */
function localNow(timezone: string, now: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/**
 * Situação pelo horário cadastrado: se está no expediente agora e um texto curto
 * para o cliente ("Aberto até 19:00", "Abre amanhã às 09:00").
 */
export function scheduleStatus(shop: Pick<Shop, 'openingHours' | 'timezone'>, now = new Date()) {
  const hours = openingHours(shop);
  if (!hours) return null;
  const { day, minutes } = localNow(shop.timezone, now);
  const today = hours[day];
  if (today.open && minutes >= toMin(today.start) && minutes < toMin(today.end)) {
    return { withinHours: true, label: `Aberto até ${today.end}` };
  }
  if (today.open && minutes < toMin(today.start)) {
    return { withinHours: false, label: `Abre hoje às ${today.start}` };
  }
  for (let i = 1; i <= 7; i++) {
    const d = (day + i) % 7;
    if (hours[d].open) {
      const when = i === 1 ? 'amanhã' : DAY_NAMES[d].toLowerCase();
      return { withinHours: false, label: `Abre ${when} às ${hours[d].start}` };
    }
  }
  return { withinHours: false, label: 'Sem horário de funcionamento cadastrado' };
}

/**
 * Horários em texto para WhatsApp, juntando dias seguidos iguais e começando pela segunda:
 * "Segunda a Sexta: 09:00 às 19:00\nSábado: 08:00 às 14:00\nDomingo: fechado".
 */
export function formatOpeningHours(shop: Pick<Shop, 'openingHours'>): string {
  const hours = openingHours(shop);
  if (!hours) return 'Horário não cadastrado';
  const order = [1, 2, 3, 4, 5, 6, 0];
  const text = (d: number) => (hours[d].open ? `${hours[d].start} às ${hours[d].end}` : 'fechado');
  const lines: string[] = [];
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && text(order[j + 1]) === text(order[i])) j++;
    const days = i === j ? DAY_NAMES[order[i]] : `${DAY_NAMES[order[i]]} a ${DAY_NAMES[order[j]]}`;
    lines.push(`${days}: ${text(order[i])}`);
    i = j + 1;
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- endereço

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

export const addressSchema = z.object({
  zip: z
    .string()
    .transform((v) => v.replace(/\D/g, ''))
    .refine((v) => v === '' || v.length === 8, 'CEP precisa ter 8 dígitos')
    .transform((v) => v || null)
    .nullable()
    .optional(),
  street: optText(150),
  number: optText(20),
  complement: optText(100),
  district: optText(100),
  city: optText(100),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^[A-Z]{2}$/.test(v), 'Estado: use a sigla, ex. SP')
    .transform((v) => v || null)
    .nullable()
    .optional(),
  reference: optText(150),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

export function addressData(a: z.infer<typeof addressSchema>): Prisma.ShopUpdateInput {
  const hasPoint = a.latitude != null && a.longitude != null;
  return {
    addressZip: a.zip ?? null,
    addressStreet: a.street ?? null,
    addressNumber: a.number ?? null,
    addressComplement: a.complement ?? null,
    addressDistrict: a.district ?? null,
    addressCity: a.city ?? null,
    addressState: a.state ?? null,
    addressReference: a.reference ?? null,
    latitude: hasPoint ? Number(a.latitude!.toFixed(7)) : null,
    longitude: hasPoint ? Number(a.longitude!.toFixed(7)) : null,
  };
}

export function addressOf(shop: Shop) {
  return {
    zip: shop.addressZip,
    street: shop.addressStreet,
    number: shop.addressNumber,
    complement: shop.addressComplement,
    district: shop.addressDistrict,
    city: shop.addressCity,
    state: shop.addressState,
    reference: shop.addressReference,
    latitude: shop.latitude,
    longitude: shop.longitude,
  };
}

/** Endereço numa linha, para a página do cliente. */
export function addressLine(shop: Shop): string | null {
  const street = [shop.addressStreet, shop.addressNumber].filter(Boolean).join(', ');
  const city = [shop.addressCity, shop.addressState].filter(Boolean).join(' - ');
  const line = [street, shop.addressComplement, shop.addressDistrict, city].filter(Boolean).join(' · ');
  return line || null;
}

/** O que o cliente vê da operação da barbearia (endereço, horários, pagamentos). */
export function publicOperation(shop: Shop) {
  const hasPoint = shop.latitude != null && shop.longitude != null;
  const line = addressLine(shop);
  return {
    address: line
      ? {
          line,
          reference: shop.addressReference,
          mapsUrl: hasPoint
            ? `https://www.google.com/maps/search/?api=1&query=${shop.latitude},${shop.longitude}`
            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(line)}`,
        }
      : null,
    hours: openingHours(shop),
    schedule: scheduleStatus(shop),
    payments: acceptedPayments(shop).map((m) => METHOD_LABEL[m]),
  };
}
