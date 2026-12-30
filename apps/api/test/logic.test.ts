import { describe, expect, it } from 'vitest';
import { estimateNewcomer, estimateQueue, nextPause, publicName, servicePhases, shouldNotifyAlmost, type LogicEntry } from '../src/queue/logic';

const now = new Date('2026-12-18T15:00:00Z');
const at = (minAgo: number) => new Date(now.getTime() - minAgo * 60_000);

describe('estimateQueue', () => {
  it('com 1 barbeiro livre, o primeiro espera 0 e os demais somam as durações', () => {
    const entries: LogicEntry[] = [
      { id: 1, status: 'waiting', joinedAt: at(10), durationMin: 30 },
      { id: 2, status: 'waiting', joinedAt: at(5), durationMin: 20 },
      { id: 3, status: 'waiting', joinedAt: at(1), durationMin: 10 },
    ];
    expect(estimateQueue(entries, 1, now)).toEqual([
      { id: 1, position: 1, waitMin: 0 },
      { id: 2, position: 2, waitMin: 30 },
      { id: 3, position: 3, waitMin: 50 },
    ]);
  });

  it('considera o tempo restante de quem está em atendimento', () => {
    const entries: LogicEntry[] = [
      { id: 1, status: 'in_service', joinedAt: at(40), startedAt: at(10), durationMin: 30 },
      { id: 2, status: 'waiting', joinedAt: at(5), durationMin: 20 },
    ];
    expect(estimateQueue(entries, 1, now)).toEqual([{ id: 2, position: 1, waitMin: 20 }]);
  });

  it('atendimento atrasado não gera espera negativa', () => {
    const entries: LogicEntry[] = [
      { id: 1, status: 'in_service', joinedAt: at(90), startedAt: at(60), durationMin: 30 },
      { id: 2, status: 'waiting', joinedAt: at(5), durationMin: 20 },
    ];
    expect(estimateQueue(entries, 1, now)[0].waitMin).toBe(0);
  });

  it('com 2 barbeiros, distribui para quem libera primeiro', () => {
    const entries: LogicEntry[] = [
      { id: 1, status: 'waiting', joinedAt: at(10), durationMin: 30 },
      { id: 2, status: 'waiting', joinedAt: at(9), durationMin: 20 },
      { id: 3, status: 'waiting', joinedAt: at(8), durationMin: 10 },
    ];
    expect(estimateQueue(entries, 2, now).map((e) => e.waitMin)).toEqual([0, 0, 20]);
  });

  it('chamado conta como barbeiro ocupado', () => {
    const entries: LogicEntry[] = [
      { id: 1, status: 'called', joinedAt: at(10), durationMin: 30 },
      { id: 2, status: 'waiting', joinedAt: at(5), durationMin: 20 },
    ];
    expect(estimateQueue(entries, 1, now)[0].waitMin).toBe(30);
  });

  it('ordena pela hora de entrada, não pela ordem do array', () => {
    const entries: LogicEntry[] = [
      { id: 2, status: 'waiting', joinedAt: at(1), durationMin: 10 },
      { id: 1, status: 'waiting', joinedAt: at(10), durationMin: 30 },
    ];
    expect(estimateQueue(entries, 1, now).map((e) => e.id)).toEqual([1, 2]);
  });
});

describe('química com pausa', () => {
  const quimica = { durationMin: 90, beforeMin: 30, pauseMin: 40 };
  const corte = { durationMin: 30, beforeMin: 0, pauseMin: 0 };
  const phases = servicePhases([quimica]);

  it('separa as etapas e põe os outros serviços depois da química', () => {
    expect(phases).toEqual([30, 40, 20]);
    expect(servicePhases([corte, quimica])).toEqual([30, 40, 50]);
    expect(servicePhases([quimica, quimica])).toEqual([30, 40, 50, 40, 20]);
    expect(servicePhases([corte])).toEqual([30]);
    expect([nextPause(phases, 0), nextPause(phases, 1), nextPause([30], 0)]).toEqual([40, null, null]);
  });

  const waiting = (id: number, durationMin: number, extra: Partial<LogicEntry> = {}): LogicEntry => ({
    id, status: 'waiting', joinedAt: at(10 - id), durationMin, ...extra,
  });
  const inChair = (extra: Partial<LogicEntry>): LogicEntry => ({
    id: 99, status: 'in_service', joinedAt: at(60), startedAt: at(10), durationMin: 90, phases, ...extra,
  });
  const waits = (list: LogicEntry[], barbers = 1) => estimateQueue(list, barbers, now).map((e) => e.waitMin);

  it('o próximo entra quando a aplicação termina, e a finalização passa na frente da fila', () => {
    // aplicação até 20; 1º de 20 a 50; 2º de 50 a 80 (produto vence aos 60); finalização 80 a 100; 3º aos 100.
    expect(waits([inChair({}), waiting(1, 30), waiting(2, 30), waiting(3, 30)])).toEqual([20, 50, 100]);
  });

  it('produto agindo não ocupa o barbeiro', () => {
    const e = inChair({ processingUntil: at(-25) });
    expect(waits([e, waiting(1, 30), waiting(2, 30)])).toEqual([0, 50]);
  });

  it('produto vencido passa na frente de quem aguarda', () => {
    expect(waits([inChair({ processingUntil: at(3) }), waiting(1, 30)])).toEqual([20]);
  });

  it('depois de retomar, só conta a finalização', () => {
    expect(waits([inChair({ startedAt: at(75), pausesDone: 1, resumedAt: at(5) }), waiting(1, 30)])).toEqual([15]);
  });

  it('pausa extra, fora do cadastro, não quebra a conta', () => {
    expect(waits([inChair({ pausesDone: 1, processingUntil: at(1) }), waiting(1, 30)])).toEqual([20]);
  });

  it('quem aguarda com química também libera o barbeiro na pausa', () => {
    expect(waits([waiting(1, 90, { phases }), waiting(2, 30), waiting(3, 30)])).toEqual([0, 30, 60]);
  });

  it('com 2 barbeiros, a volta ocupa só um', () => {
    expect(waits([inChair({ processingUntil: at(1) }), waiting(1, 30), waiting(2, 30)], 2)).toEqual([0, 20]);
  });
});

describe('estimateNewcomer', () => {
  it('fila vazia = 0 min', () => {
    expect(estimateNewcomer([], 1, now)).toBe(0);
  });
  it('soma tudo que está na frente', () => {
    const entries: LogicEntry[] = [
      { id: 1, status: 'in_service', joinedAt: at(20), startedAt: at(10), durationMin: 30 },
      { id: 2, status: 'waiting', joinedAt: at(5), durationMin: 20 },
    ];
    expect(estimateNewcomer(entries, 1, now)).toBe(40);
  });
});

describe('shouldNotifyAlmost', () => {
  const byPos = { notifyMode: 'positions' as const, notifyPositions: 2, notifyMinutes: 20 };
  const byMin = { notifyMode: 'minutes' as const, notifyPositions: 2, notifyMinutes: 20 };
  it('por posição: dispara ao chegar na posição, mesmo com espera longa', () => {
    expect(shouldNotifyAlmost({ id: 1, position: 2, waitMin: 60 }, byPos)).toBe(true);
  });
  it('por posição: ignora o tempo', () => {
    expect(shouldNotifyAlmost({ id: 1, position: 5, waitMin: 15 }, byPos)).toBe(false);
  });
  it('por tempo: dispara quando falta pouco, mesmo longe na fila', () => {
    expect(shouldNotifyAlmost({ id: 1, position: 5, waitMin: 15 }, byMin)).toBe(true);
  });
  it('por tempo: ignora a posição', () => {
    expect(shouldNotifyAlmost({ id: 1, position: 2, waitMin: 60 }, byMin)).toBe(false);
  });
});

describe('publicName', () => {
  it('abrevia o sobrenome', () => {
    expect(publicName('Kaio Alixandre Silva')).toBe('Kaio S.');
    expect(publicName('Ana')).toBe('Ana');
  });
});
