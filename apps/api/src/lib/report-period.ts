import { offsetMinutes } from './date.js';

export type ReportPeriod = 'all' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** Data e hora locais de um instante no fuso da barbearia. */
export function localParts(timezone: string, at: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    weekday: 'short',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { year, month, day, hour: Number(get('hour')) % 24, weekday, key: `${get('year')}-${get('month')}-${get('day')}` };
}

/** 00:00 do dia (ano, mês 1-12, dia; aceita estouro, ex. dia 32) no fuso da barbearia. */
export function zonedMidnight(timezone: string, year: number, month: number, day: number): Date {
  const utc = Date.UTC(year, month - 1, day);
  let at = utc - offsetMinutes(timezone, new Date(utc)) * 60_000;
  // Segunda passada corrige dias de troca de horário de verão.
  at = utc - offsetMinutes(timezone, new Date(at)) * 60_000;
  return new Date(at);
}

const pad = (n: number) => String(n).padStart(2, '0');

export interface PeriodRange {
  period: ReportPeriod;
  /** Início (inclusive) e fim (exclusivo); null em "Geral". */
  start: Date | null;
  end: Date | null;
  label: string;
}

/**
 * Intervalo do período no fuso da barbearia. Sem dia/mês/ano informados, usa o atual.
 * Semanal = semana atual, de segunda a domingo.
 */
export function periodRange(
  period: ReportPeriod,
  opts: { day?: number; month?: number; year?: number },
  timezone: string,
  now = new Date(),
): PeriodRange {
  const today = localParts(timezone, now);
  const year = opts.year ?? today.year;
  const month = opts.month ?? today.month;
  const day = opts.day ?? today.day;
  switch (period) {
    case 'daily':
      return {
        period,
        start: zonedMidnight(timezone, year, month, day),
        end: zonedMidnight(timezone, year, month, day + 1),
        label: `${pad(day)}/${pad(month)}/${year}`,
      };
    case 'weekly': {
      const back = (today.weekday + 6) % 7; // dias desde segunda
      const startDay = today.day - back;
      const first = new Date(Date.UTC(today.year, today.month - 1, startDay));
      const last = new Date(Date.UTC(today.year, today.month - 1, startDay + 6));
      return {
        period,
        start: zonedMidnight(timezone, today.year, today.month, startDay),
        end: zonedMidnight(timezone, today.year, today.month, startDay + 7),
        label: `Semana de ${pad(first.getUTCDate())}/${pad(first.getUTCMonth() + 1)} a ${pad(last.getUTCDate())}/${pad(last.getUTCMonth() + 1)}`,
      };
    }
    case 'monthly':
      return {
        period,
        start: zonedMidnight(timezone, year, month, 1),
        end: zonedMidnight(timezone, year, month + 1, 1),
        label: `${MONTHS[month - 1]} de ${year}`,
      };
    case 'yearly':
      return {
        period,
        start: zonedMidnight(timezone, year, 1, 1),
        end: zonedMidnight(timezone, year + 1, 1, 1),
        label: String(year),
      };
    default:
      return { period: 'all', start: null, end: null, label: 'Todo o período' };
  }
}

/** Filtro Prisma de data para o intervalo. */
export function rangeWhere(r: { start: Date | null; end: Date | null }) {
  return r.start && r.end ? { gte: r.start, lt: r.end } : undefined;
}

/** Variação percentual (null quando não há base de comparação). */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** Os últimos `days` dias (hoje por último) com rótulo curto: "Seg 14". */
export function lastDays(timezone: string, days: number, now = new Date()) {
  const t = localParts(timezone, now);
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(Date.UTC(t.year, t.month - 1, t.day - (days - 1 - i)));
    const key = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    return { key, label: `${WEEKDAYS[d.getUTCDay()]} ${pad(d.getUTCDate())}` };
  });
}
