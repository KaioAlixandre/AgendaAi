import { describe, expect, it } from 'vitest';
import { lastDays, percentChange, periodRange } from '../src/lib/report-period';

const TZ = 'America/Sao_Paulo';
// Domingo, 20/12/2026 15:00 em São Paulo (UTC-3).
const now = new Date('2026-12-20T18:00:00Z');

describe('periodRange', () => {
  it('diário começa e termina à meia-noite local', () => {
    const r = periodRange('daily', {}, TZ, now);
    expect(r.start?.toISOString()).toBe('2026-12-20T03:00:00.000Z');
    expect(r.end?.toISOString()).toBe('2026-12-21T03:00:00.000Z');
    expect(r.label).toBe('20/12/2026');
  });
  it('semanal vai de segunda a domingo da semana atual', () => {
    const r = periodRange('weekly', {}, TZ, now);
    expect(r.start?.toISOString()).toBe('2026-12-14T03:00:00.000Z');
    expect(r.end?.toISOString()).toBe('2026-12-21T03:00:00.000Z');
    expect(r.label).toBe('Semana de 14/12 a 20/12');
  });
  it('mensal vira o ano em dezembro', () => {
    const r = periodRange('monthly', { month: 12, year: 2026 }, TZ, now);
    expect(r.start?.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(r.end?.toISOString()).toBe('2027-01-01T03:00:00.000Z');
    expect(r.label).toBe('Dezembro de 2026');
  });
  it('geral não tem limites', () => {
    expect(periodRange('all', {}, TZ, now)).toMatchObject({ start: null, end: null });
  });
});

describe('apoio', () => {
  it('variação percentual', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(0, 0)).toBe(0);
    expect(percentChange(10, 0)).toBeNull();
  });
  it('últimos 7 dias terminam hoje', () => {
    const d = lastDays(TZ, 7, now);
    expect(d[0]).toEqual({ key: '2026-12-14', label: 'Seg 14' });
    expect(d[6]).toEqual({ key: '2026-12-20', label: 'Dom 20' });
  });
});
