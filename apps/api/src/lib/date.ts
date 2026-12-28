/** Data (YYYY-MM-DD) "de hoje" no fuso da barbearia. */
export function todayIn(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Diferença (min) entre o horário local do fuso e o UTC num instante. São Paulo → -180. */
export function offsetMinutes(timezone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** Instante em que "hoje" começou (00:00) no fuso da barbearia. */
export function startOfTodayIn(timezone: string, now = new Date()): Date {
  const guess = new Date(`${todayIn(timezone, now)}T00:00:00Z`);
  return new Date(guess.getTime() - offsetMinutes(timezone, guess) * 60_000);
}
