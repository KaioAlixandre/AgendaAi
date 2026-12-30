/**
 * Regras puras da fila (sem banco), para serem testadas isoladamente.
 */

export type LogicStatus = 'waiting' | 'called' | 'in_service';

export interface LogicEntry {
  id: number;
  status: LogicStatus;
  joinedAt: Date;
  startedAt?: Date | null;
  calledAt?: Date | null;
  durationMin: number;
  /** Etapas alternadas [trabalho, pausa, trabalho…] de quem tem química. Sem isso, durationMin direto. */
  phases?: number[];
  /** Pausas já encerradas e quando o barbeiro retomou. */
  pausesDone?: number;
  resumedAt?: Date | null;
  /** Produto agindo agora: até quando. O barbeiro está livre. */
  processingUntil?: Date | null;
}

/**
 * Etapas de um atendimento: [trabalho, pausa, trabalho, …], sempre começando e terminando em trabalho.
 * Os serviços sem pausa entram depois da química (o cliente costuma lavar e só então cortar).
 */
export function servicePhases(items: { durationMin: number; beforeMin: number; pauseMin: number }[]): number[] {
  const phases = [0];
  for (const i of items.filter((x) => x.pauseMin > 0)) {
    phases[phases.length - 1] += i.beforeMin;
    phases.push(i.pauseMin, Math.max(0, i.durationMin - i.beforeMin - i.pauseMin));
  }
  for (const i of items.filter((x) => x.pauseMin <= 0)) phases[phases.length - 1] += i.durationMin;
  return phases;
}

/** Tempo da próxima pausa prevista, ou null se não falta nenhuma. */
export const nextPause = (phases: number[], pausesDone: number): number | null => phases[pausesDone * 2 + 1] ?? null;

export interface Estimate {
  id: number;
  /** Posição entre os que aguardam (1 = próximo). */
  position: number;
  /** Minutos estimados até ser atendido. */
  waitMin: number;
}

const MIN = 60_000;

/**
 * Simula a fila única: cada barbeiro fica livre num instante; o próximo da fila
 * vai para o barbeiro que fica livre primeiro. Durante a pausa de uma química o barbeiro
 * atende a fila, e quem está com o produto vencido passa na frente de quem aguarda.
 *
 * @param barbers quantos barbeiros estão atendendo hoje (mínimo 1)
 */
export function estimateQueue(entries: LogicEntry[], barbers: number, now: Date): Estimate[] {
  const t0 = now.getTime();
  const freeAt: number[] = [];
  /** Clientes em pausa: quando podem ser retomados e as etapas que faltam. */
  const returning: { readyAt: number; phases: number[] }[] = [];

  const phasesOf = (e: LogicEntry) => e.phases ?? [e.durationMin];
  /** Etapas que faltam depois de `done` pausas. Pausa extra, fora do previsto, repete a última etapa. */
  const after = (e: LogicEntry, done: number) => {
    const all = phasesOf(e);
    return all.slice(Math.min(done * 2, all.length - 1));
  };
  /** Trabalha a primeira etapa até `end`; se depois vem pausa, agenda a volta. */
  const work = (phases: number[], end: number) => {
    if (phases.length > 1) returning.push({ readyAt: end + phases[1] * MIN, phases: phases.slice(2) });
    return end;
  };

  for (const e of entries) {
    if (e.status === 'in_service' && e.processingUntil) {
      // Produto agindo não ocupa barbeiro.
      returning.push({ readyAt: Math.max(t0, e.processingUntil.getTime()), phases: after(e, (e.pausesDone ?? 0) + 1) });
    } else if (e.status === 'in_service') {
      // Atendimentos em curso ocupam um barbeiro até o fim da etapa.
      const phases = after(e, e.pausesDone ?? 0);
      const start = (e.resumedAt ?? e.startedAt ?? now).getTime();
      freeAt.push(work(phases, Math.max(t0, start + phases[0] * MIN)));
    } else if (e.status === 'called') {
      // Chamados ainda vão começar: ocupam um barbeiro a partir de agora.
      const phases = phasesOf(e);
      freeAt.push(work(phases, t0 + phases[0] * MIN));
    }
  }
  // Barbeiros livres.
  const servers = Math.max(1, barbers, freeAt.length);
  while (freeAt.length < servers) freeAt.push(t0);

  const waiting = entries
    .filter((e) => e.status === 'waiting')
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime() || a.id - b.id);

  return waiting.map((e, i) => {
    for (;;) {
      freeAt.sort((a, b) => a - b);
      returning.sort((a, b) => a.readyAt - b.readyAt);
      if (!returning.length || returning[0].readyAt > freeAt[0]) break;
      const back = returning.shift()!;
      freeAt[0] = work(back.phases, freeAt[0] + back.phases[0] * MIN);
    }
    const start = freeAt[0];
    const phases = phasesOf(e);
    freeAt[0] = work(phases, start + phases[0] * MIN);
    return { id: e.id, position: i + 1, waitMin: Math.round((start - t0) / MIN) };
  });
}

/** Espera estimada para quem entrasse agora no fim da fila. */
export function estimateNewcomer(entries: LogicEntry[], barbers: number, now: Date): number {
  const ghost: LogicEntry = {
    id: Number.MAX_SAFE_INTEGER,
    status: 'waiting',
    joinedAt: new Date(8.64e15),
    durationMin: 0,
  };
  const est = estimateQueue([...entries, ghost], barbers, now);
  return est[est.length - 1].waitMin;
}

/**
 * Deve disparar o aviso "volte para a barbearia"? A barbearia escolhe uma regra:
 * pela posição na fila ou pelo tempo estimado que falta.
 */
export function shouldNotifyAlmost(
  est: Estimate,
  cfg: { notifyMode: 'positions' | 'minutes'; notifyPositions: number; notifyMinutes: number },
): boolean {
  return cfg.notifyMode === 'positions' ? est.position <= cfg.notifyPositions : est.waitMin <= cfg.notifyMinutes;
}

/** Nome curto para telas públicas: "Kaio A." */
export function publicName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/**
 * Resposta automática do WhatsApp: no máximo uma por período de fila aberta e uma por
 * período de fila fechada. Responde se o contato nunca foi respondido, se a última resposta
 * foi com a fila no outro estado, ou se ela foi antes da fila abrir/fechar pela última vez.
 */
export function shouldAutoReply(
  last: { lastOpen: boolean; lastRepliedAt: Date } | null,
  queueOpen: boolean,
  queueOpenChangedAt: Date | null,
): boolean {
  if (!last) return true;
  if (last.lastOpen !== queueOpen) return true;
  return queueOpenChangedAt != null && last.lastRepliedAt < queueOpenChangedAt;
}

/** Fila fechada à mão como pausa (ex.: almoço), e o motivo para o cliente. */
export function pauseInfo(shop: { queueOpen: boolean; pausedAt: Date | null; pauseReason: string | null }) {
  const paused = !shop.queueOpen && shop.pausedAt != null;
  return { paused, pauseReason: paused ? shop.pauseReason : null };
}
