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
}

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
 * vai para o barbeiro que fica livre primeiro.
 *
 * @param barbers quantos barbeiros estão atendendo hoje (mínimo 1)
 */
export function estimateQueue(entries: LogicEntry[], barbers: number, now: Date): Estimate[] {
  const t0 = now.getTime();
  const freeAt: number[] = [];

  // Atendimentos em curso ocupam um barbeiro até terminarem.
  for (const e of entries) {
    if (e.status === 'in_service') {
      const start = (e.startedAt ?? now).getTime();
      freeAt.push(Math.max(t0, start + e.durationMin * MIN));
    }
  }
  // Chamados ainda vão começar: ocupam um barbeiro a partir de agora.
  for (const e of entries) {
    if (e.status === 'called') freeAt.push(t0 + e.durationMin * MIN);
  }
  // Barbeiros livres.
  const servers = Math.max(1, barbers, freeAt.length);
  while (freeAt.length < servers) freeAt.push(t0);
  // Se há mais ocupados que barbeiros, só os "barbers" primeiros a liberar contam.
  freeAt.sort((a, b) => a - b);

  const waiting = entries
    .filter((e) => e.status === 'waiting')
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime() || a.id - b.id);

  return waiting.map((e, i) => {
    freeAt.sort((a, b) => a - b);
    const start = freeAt[0];
    freeAt[0] = start + e.durationMin * MIN;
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
