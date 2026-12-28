import { describe, expect, it } from 'vitest';
import { estimateNewcomer, estimateQueue, publicName, shouldNotifyAlmost, type LogicEntry } from '../src/queue/logic';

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
