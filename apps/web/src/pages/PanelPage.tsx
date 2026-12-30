import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  FlaskConical,
  List,
  Megaphone,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Smartphone,
  Tv,
  UserPlus,
  Users,
  QrCode,
  X,
} from 'lucide-react';
import { api, brl } from '../lib/api';
import { useShopEvents } from '../lib/socket';
import type { Service } from '../lib/types';
import PanelShell, { initials, type PanelMe } from '../components/PanelShell';
import { FinishModal, ManualModal, PauseModal, PixModal } from '../components/QueueModals';
import { ProcessingList, ProcessingModal, isDue, minutesLeft, useDueAlarm, useSecondClock } from '../components/Processing';
import type { PixCharge } from '../lib/types';

interface PanelEntry {
  id: number;
  name: string;
  phone: string | null;
  status: 'waiting' | 'called' | 'in_service' | 'processing' | 'done' | 'no_show' | 'cancelled';
  source: 'app' | 'manual';
  position: number | null;
  waitMin: number | null;
  staff: { id: number; name: string } | null;
  joinedAt: string;
  calledAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMin: number;
  /** Produto agindo até esta hora */
  processingUntil: string | null;
  /** Próxima pausa prevista no cadastro do serviço */
  nextPauseMin: number | null;
  /** Quanto o barbeiro fica preso até a primeira pausa ou o fim */
  firstWorkMin: number;
  totalCents: number;
  items: { name: string; priceCents: number; qty: number }[];
  pixPending: { id: number; amountCents: number } | null;
}

interface TeamMember {
  id: number;
  name: string;
  state: 'free' | 'calling' | 'in_service';
  customer: string | null;
  processing: number;
}

interface PanelData {
  shop: {
    name: string;
    slug: string;
    queueOpen: boolean;
    paused: boolean;
    pauseReason: string | null;
    primaryColor: string;
    logoUrl: string | null;
  };
  team: TeamMember[];
  failedMessagesToday: number;
  active: PanelEntry[];
  finished: PanelEntry[];
  newcomerWaitMin: number;
}

const STATUS_LABEL: Record<PanelEntry['status'], string> = {
  waiting: 'Aguardando',
  called: 'Chamado',
  in_service: 'Em atendimento',
  processing: 'Produto agindo',
  done: 'Finalizado',
  no_show: 'Não veio',
  cancelled: 'Saiu',
};

const TEAM_LABEL: Record<TeamMember['state'], string> = {
  free: 'Livre',
  calling: 'Chamando',
  in_service: 'Em atendimento',
};

const hhmm = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const services = (e: PanelEntry) => e.items.map((i) => i.name).join(' + ');

/** Relógio que atualiza a cada 30s, para os "há X min". */
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
const minutesSince = (iso: string | null, now: number) =>
  iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000)) : 0;

export default function PanelPage() {
  return (
    <PanelShell title="Atendimento" titleExtra={<QueueBadgeSlot />} actions={<TopActionsSlot />} mobileHeaderExtra={<QueueBadgeSlot mobile />}>
      {(me) => <Attendance me={me} />}
    </PanelShell>
  );
}

// O topo é renderizado pela moldura, mas o estado da fila vive na página:
// os "slots" leem de um store simples compartilhado.
type Store = { data: PanelData | null; toggle: () => void; busy: boolean };
const store = { current: { data: null, toggle: () => {}, busy: false } as Store, listeners: new Set<() => void>() };
function publish(s: Store) {
  store.current = s;
  store.listeners.forEach((l) => l());
}
function useStore() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    store.listeners.add(l);
    return () => {
      store.listeners.delete(l);
    };
  }, []);
  return store.current;
}

function QueueBadgeSlot({ mobile }: { mobile?: boolean }) {
  const { data, toggle, busy } = useStore();
  if (!data) return null;
  const { queueOpen: open, paused, pauseReason } = data.shop;
  const label = open ? 'Fila aberta' : paused ? 'Fila pausada' : 'Fila fechada';
  const tone = open ? 'open' : paused ? 'called' : 'closed';
  const title = paused && pauseReason ? `Motivo: ${pauseReason}` : undefined;
  if (mobile) {
    // No celular o selo também serve para pausar/abrir (pausar abre a janela do motivo).
    return (
      <button
        className={`pill pill-btn ${tone}`}
        title={title}
        disabled={busy}
        onClick={() => (open || confirm('Abrir a fila?')) && toggle()}
      >
        <span className="dot" /> {label}
      </button>
    );
  }
  return (
    <span className={`pill lg ${tone}`} title={title}>
      <span className="dot" /> {label}
      {title && <small style={{ fontWeight: 500 }}>· {pauseReason}</small>}
    </span>
  );
}

function TopActionsSlot() {
  const { data, toggle, busy } = useStore();
  if (!data) return null;
  return (
    <>
      <button className="pn-btn outline" disabled={busy} onClick={toggle}>
        {data.shop.queueOpen ? (
          <><Pause size={18} fill="var(--primary)" color="var(--primary)" /> Pausar fila</>
        ) : (
          <><Play size={18} fill="var(--green)" color="var(--green)" /> Abrir fila</>
        )}
      </button>
      <a className="pn-btn outline" href={`/tv/${data.shop.slug}`} target="_blank" rel="noreferrer">
        <Tv size={18} /> Modo TV
      </a>
    </>
  );
}

function Attendance({ me }: { me: PanelMe }) {
  const [data, setData] = useState<PanelData | null>(null);
  const [svc, setSvc] = useState<Service[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState<PanelEntry | null>(null);
  const [pixView, setPixView] = useState<{ name: string; charge: PixCharge } | null>(null);

  // Reabre o QR de um Pix que ainda espera pagamento.
  async function openPix(e: PanelEntry) {
    if (!e.pixPending) return;
    try {
      setPixView({ name: e.name, charge: await api<PixCharge>(`/panel/pix/${e.pixPending.id}`, { auth: 'staff' }) });
    } catch (err) {
      alert((err as Error).message);
    }
  }
  const [manualOpen, setManualOpen] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [askProcessing, setAskProcessing] = useState<PanelEntry | null>(null);
  const now = useNow();
  // Quem vence primeiro aparece primeiro.
  const processing = useMemo(
    () =>
      (data?.active ?? [])
        .filter((e) => e.status === 'processing')
        .sort((a, b) => new Date(a.processingUntil!).getTime() - new Date(b.processingUntil!).getTime()),
    [data],
  );
  const myProcessing = useMemo(() => processing.filter((e) => e.staff?.id === me.staff.id), [processing, me.staff.id]);
  const clock = useSecondClock(processing.length > 0);
  useDueAlarm(myProcessing, clock);

  const load = useCallback(async () => {
    try {
      setData(await api<PanelData>('/panel/queue', { auth: 'staff' }));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    api<Service[]>('/panel/services', { auth: 'staff' }).then(setSvc).catch(() => {});
  }, [load]);

  useShopEvents(me.shop.slug, () => load(), () => load());

  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      setBusy(true);
      setError('');
      try {
        await fn();
        await load();
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  const toggle = useCallback(() => {
    if (!data) return;
    // Pausar pergunta o motivo; abrir é direto.
    if (data.shop.queueOpen) setPausing(true);
    else run(() => api('/panel/shop/queue-open', { method: 'PATCH', body: { open: true }, auth: 'staff' }));
  }, [data, run]);

  useEffect(() => {
    publish({ data, toggle, busy });
  }, [data, toggle, busy]);
  useEffect(() => () => publish({ data: null, toggle: () => {}, busy: false }), []);

  if (!data) return <div className="pn-loading">{error || 'Carregando…'}</div>;

  const waiting = data.active.filter((e) => e.status === 'waiting');
  const inProgress = data.active.filter((e) => e.status !== 'waiting');
  const mine = inProgress.find((e) => e.staff?.id === me.staff.id && e.status !== 'processing');
  const done = data.finished.filter((e) => e.status === 'done');
  const dayTotal = done.reduce((s, e) => s + e.totalCents, 0);
  // Na lista: primeiro quem está sendo atendido/chamado, depois a fila na ordem.
  const rows = [...inProgress, ...waiting];

  const callNext = () => run(() => api('/panel/queue/next', { method: 'POST', auth: 'staff' }));
  const start = (e: PanelEntry) => run(() => api(`/panel/queue/${e.id}/start`, { method: 'POST', auth: 'staff' }));
  const startProcessing = (e: PanelEntry, minutes: number) =>
    run(() => api(`/panel/queue/${e.id}/processing`, { method: 'POST', auth: 'staff', body: { minutes } }));
  const adjustProcessing = (e: { id: number }, delta: number) =>
    run(() => api(`/panel/queue/${e.id}/processing/adjust`, { method: 'POST', auth: 'staff', body: { delta } }));
  const resume = (e: { id: number; name: string; staff: { id: number; name: string } | null }) => {
    if (e.staff && e.staff.id !== me.staff.id && !confirm(`Assumir o atendimento de ${e.name}? Ele passa de ${e.staff.name} para você.`)) return;
    run(() => api(`/panel/queue/${e.id}/resume`, { method: 'POST', auth: 'staff' }));
  };
  // Com você livre: produto vencido vem antes da fila; se ainda não venceu, avisa se o próximo cabe na pausa.
  const back = mine ? undefined : myProcessing[0];
  const backDue = back && isDue(back, clock) ? back : undefined;
  const next = waiting[0];
  const over = back && !backDue && next ? next.firstWorkMin - minutesLeft(back, clock) : null;
  const noShow = (e: PanelEntry) => {
    if (confirm(`Marcar ${e.name} como não compareceu? Ele sai da fila e recebe um aviso.`)) {
      run(() => api(`/panel/queue/${e.id}/no-show`, { method: 'POST', auth: 'staff' }));
    }
  };

  return (
    <div className="att">
      {error && <div className="pn-error">{error}</div>}

      {/* Ações principais */}
      <div className="att-actions">
        {backDue ? (
          <>
            <button className="pn-btn xl att-call" disabled={busy} onClick={() => resume(backDue)}>
              <Play size={26} fill="#fff" /> <span className="att-call-name">Retomar {backDue.name.split(' ')[0]}</span>
            </button>
            {waiting.length > 0 && (
              <button className="pn-btn outline att-manual" disabled={busy} onClick={callNext}>
                <Megaphone size={20} /> Chamar próximo
              </button>
            )}
          </>
        ) : (
          <button className="pn-btn xl att-call" disabled={busy || !!mine || waiting.length === 0} onClick={callNext}>
            <Megaphone size={28} /> Chamar próximo
          </button>
        )}
        <button className="pn-btn outline att-manual" onClick={() => setManualOpen(true)}>
          <Plus size={22} color="var(--primary)" /> Encaixe
        </button>
        <div className="att-summary">
          <Users size={34} className="att-summary-icon" />
          <div>
            <strong>{waiting.length} aguardando</strong>
            <span>Próximo a entrar: ~{data.newcomerWaitMin} min</span>
          </div>
        </div>
        <div className="att-summary-m">
          <Users size={18} /> {waiting.length} aguardando • Próximo: ~{data.newcomerWaitMin} min
        </div>
      </div>

      {over !== null && back && (
        <p className={`att-fit ${over > 0 ? 'over' : ''}`} role="status">
          <Clock size={18} />
          <span>
            <b>{next.name}</b>, {services(next)} ({next.firstWorkMin} min):{' '}
            {over > 0 ? `passa ${over} min da hora de retirar o produto de ${back.name}.` : `cabe na pausa de ${back.name}.`}
          </span>
        </p>
      )}

      <div className="att-grid">
        <div className="att-left">
          {/* Meu atendimento */}
          <section className={`att-mine ${mine ? '' : 'empty'}`}>
            <div className="att-mine-head">
              <span className="att-dot" />
              <strong>Meu atendimento</strong>
              <div className="grow" />
              {mine && <MineTimer entry={mine} now={now} className="att-timer-desk" />}
            </div>
            {mine ? (
              <>
                <div className="att-mine-body">
                  <div className="att-avatar">{initials(mine.name)}</div>
                  <div className="att-mine-info">
                    <strong>{mine.name}</strong>
                    <span>
                      {services(mine)} • {mine.durationMin} min • {brl(mine.totalCents)}
                    </span>
                    <MineTimer entry={mine} now={now} className="att-timer-mob" />
                  </div>
                </div>
                <div className="att-mine-btns">
                  {mine.status === 'called' ? (
                    <>
                      <button className="pn-btn" disabled={busy} onClick={() => start(mine)}>
                        <Play size={16} fill="#fff" /> Iniciar atendimento
                      </button>
                      <button className="pn-btn danger-outline" disabled={busy} onClick={() => noShow(mine)}>
                        <X size={18} /> Não compareceu
                      </button>
                    </>
                  ) : mine.pixPending ? (
                    <button className="pn-btn" disabled={busy} onClick={() => openPix(mine)}>
                      <QrCode size={18} /> Aguardando Pix de {brl(mine.pixPending.amountCents)}
                    </button>
                  ) : (
                    <>
                      {mine.nextPauseMin !== null && (
                        <button className="pn-btn" disabled={busy} onClick={() => startProcessing(mine, mine.nextPauseMin!)}>
                          <FlaskConical size={18} /> Produto agindo ({mine.nextPauseMin} min)
                        </button>
                      )}
                      <button className={`pn-btn ${mine.nextPauseMin !== null ? 'outline' : 'ok'}`} disabled={busy} onClick={() => setFinishing(mine)}>
                        <CheckCircle2 size={18} /> Finalizar e cobrar
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : (
              <p className="att-mine-none">
                Nenhum cliente com você agora.{' '}
                {backDue ? `Retome ${backDue.name}: o tempo do produto acabou.` : waiting.length > 0 ? 'Toque em “Chamar próximo” para chamar o primeiro da fila.' : 'A fila está vazia.'}
              </p>
            )}
          </section>

          <ProcessingList
            entries={processing}
            myId={me.staff.id}
            now={clock}
            busy={busy}
            current={mine?.name}
            onResume={resume}
            onAdjust={adjustProcessing}
          />

          {/* Fila */}
          <section className="pn-card att-queue">
            <h2 className="pn-card-title">
              <List size={20} /> Fila de clientes
            </h2>
            {rows.length === 0 ? (
              <p className="att-muted">Ninguém na fila agora.</p>
            ) : (
              <>
                <table className="att-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Cliente</th>
                      <th>Serviço(s)</th>
                      <th className="col-dur">Duração</th>
                      <th className="col-value">Valor</th>
                      <th>Espera estimada</th>
                      <th className="col-joined">Entrada</th>
                      <th>Status</th>
                      <th aria-label="Ações" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((e) => (
                      <tr key={e.id} className={e.id === mine?.id ? 'mine' : ''}>
                        <td className="num">{e.position ?? '–'}</td>
                        <td className="wrap">
                          <span className="att-name">{e.name}</span>
                          {e.source === 'manual' && <span className="att-tag" title="Encaixe manual"><UserPlus size={13} /></span>}
                          {e.source === 'app' && <span className="att-tag" title="Entrou pelo app"><Smartphone size={13} /></span>}
                        </td>
                        <td className="wrap">{services(e)}</td>
                        <td className="col-dur">{e.durationMin} min</td>
                        <td className="col-value">{brl(e.totalCents)}</td>
                        <td>{e.status === 'waiting' ? `~${e.waitMin} min` : e.staff?.name ?? '–'}</td>
                        <td className="col-joined">{hhmm(e.joinedAt)}</td>
                        <td>
                          <span className={`pill ${e.status}`}>{STATUS_LABEL[e.status]}</span>
                        </td>
                        <td>
                          <RowMenu entry={e} busy={busy} onStart={start} onFinish={(e) => (e.pixPending ? openPix(e) : setFinishing(e))} onNoShow={noShow} onProcessing={setAskProcessing} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Versão celular da lista */}
                <ul className="att-cards">
                  {rows.map((e) => (
                    <li key={e.id}>
                      <span className="att-pos">{e.position ?? '•'}</span>
                      <div className="grow">
                        <strong>{e.name}</strong>
                        <span>
                          {brl(e.totalCents)} • {e.durationMin} min
                        </span>
                      </div>
                      <span className={`pill ${e.status}`}>{STATUS_LABEL[e.status]}</span>
                      <RowMenu entry={e} busy={busy} onStart={start} onFinish={(e) => (e.pixPending ? openPix(e) : setFinishing(e))} onNoShow={noShow} onProcessing={setAskProcessing} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {data.failedMessagesToday > 0 &&
            (me.staff.role === 'owner' ? (
              <Link to="/painel/config" className="pn-alert">
                <AlertCircle size={20} fill="#f59e0b" color="#fff" />
                <span className="grow">
                  {data.failedMessagesToday} {data.failedMessagesToday === 1 ? 'mensagem' : 'mensagens'} de WhatsApp
                  falharam hoje • Ver detalhes
                </span>
                <ChevronRight size={18} />
              </Link>
            ) : (
              <div className="pn-alert">
                <AlertCircle size={20} fill="#f59e0b" color="#fff" />
                <span className="grow">
                  {data.failedMessagesToday} mensagens de WhatsApp falharam hoje. Avise o dono da barbearia.
                </span>
              </div>
            ))}
        </div>

        {/* Coluna da direita */}
        <aside className="att-right">
          <div className="pn-card att-kpi">
            <span><BarChart3 size={20} color="var(--primary)" /> Atendidos hoje</span>
            <strong>{done.length}</strong>
          </div>
          <div className="pn-card att-kpi">
            <span><Coins size={20} color="#d97706" /> Faturado hoje</span>
            <strong>{brl(dayTotal)}</strong>
          </div>
          <div className="pn-card att-team">
            <h2 className="pn-card-title"><Users size={18} /> Equipe</h2>
            {data.team.map((t) => (
              <div key={t.id} className="att-member">
                <span className={`att-status ${t.state}`} />
                <div>
                  <strong>{t.name}</strong>
                  <span className={`att-state ${t.state}`}>{TEAM_LABEL[t.state]}</span>
                  {t.processing > 0 && <span className="att-muted"> • {t.processing} com produto agindo</span>}
                </div>
              </div>
            ))}
          </div>
          <FinishedCard finished={data.finished} />
        </aside>
      </div>

      {finishing && (
        <FinishModal
          entry={finishing}
          onClose={() => setFinishing(null)}
          onDone={() => {
            setFinishing(null);
            load();
          }}
        />
      )}
      {pixView && (
        <PixModal
          name={pixView.name}
          initial={pixView.charge}
          onClose={() => {
            setPixView(null);
            load();
          }}
          onPaid={() => {
            setPixView(null);
            load();
          }}
          onBack={() => {
            const e = data?.active.find((x) => x.id === pixView.charge.entryId);
            setPixView(null);
            if (e) setFinishing({ ...e, pixPending: null });
            load();
          }}
        />
      )}
      {askProcessing && (
        <ProcessingModal
          name={askProcessing.name}
          onClose={() => setAskProcessing(null)}
          onStart={(minutes) => {
            startProcessing(askProcessing, minutes);
            setAskProcessing(null);
          }}
        />
      )}
      {pausing && (
        <PauseModal
          onClose={() => setPausing(false)}
          onDone={() => {
            setPausing(false);
            load();
          }}
        />
      )}
      {manualOpen && (
        <ManualModal
          services={svc}
          onClose={() => setManualOpen(false)}
          onDone={() => {
            setManualOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function MineTimer({ entry, now, className }: { entry: PanelEntry; now: number; className: string }) {
  return (
    <span className={`pill ${entry.status} ${className}`}>
      <Clock size={15} />
      {entry.status === 'called'
        ? `Chamado há ${minutesSince(entry.calledAt, now)} min`
        : `Em atendimento há ${minutesSince(entry.startedAt, now)} min`}
    </span>
  );
}

/** Menu "…" de cada linha, com as ações possíveis no status atual. */
function RowMenu({
  entry,
  busy,
  onStart,
  onFinish,
  onNoShow,
  onProcessing,
}: {
  entry: PanelEntry;
  busy: boolean;
  onStart: (e: PanelEntry) => void;
  onFinish: (e: PanelEntry) => void;
  onNoShow: (e: PanelEntry) => void;
  onProcessing: (e: PanelEntry) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (ev: MouseEvent) => {
      if (!ref.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const actions: { label: string; fn: () => void; danger?: boolean }[] = [];
  if (entry.status === 'called') actions.push({ label: 'Iniciar atendimento', fn: () => onStart(entry) });
  if (entry.status === 'in_service' && !entry.pixPending) actions.push({ label: 'Produto agindo…', fn: () => onProcessing(entry) });
  if (entry.status === 'in_service' || entry.status === 'processing') actions.push({ label: 'Finalizar e cobrar', fn: () => onFinish(entry) });
  if (entry.status === 'waiting' || entry.status === 'called') {
    actions.push({ label: 'Não compareceu', fn: () => onNoShow(entry), danger: true });
  }
  if (entry.phone) {
    actions.push({ label: 'Abrir WhatsApp', fn: () => window.open(`https://wa.me/${entry.phone}`, '_blank') });
  }
  if (actions.length === 0) return null;

  return (
    <div className="row-menu" ref={ref}>
      <button className="pn-icon-btn" disabled={busy} onClick={() => setOpen(!open)} aria-label="Ações">
        <MoreHorizontal size={18} />
      </button>
      {open && (
        <div className="row-menu-pop">
          {actions.map((a) => (
            <button
              key={a.label}
              className={a.danger ? 'danger' : ''}
              onClick={() => {
                setOpen(false);
                a.fn();
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FinishedCard({ finished }: { finished: PanelEntry[] }) {
  const [open, setOpen] = useState(false);
  const noShow = finished.filter((e) => e.status === 'no_show').length;
  const left = finished.filter((e) => e.status === 'cancelled').length;
  return (
    <div className="pn-card att-kpi">
      <button className="att-kpi-btn" onClick={() => setOpen(!open)}>
        <span><CheckCircle2 size={20} fill="var(--green)" color="#fff" /> Encerrados hoje</span>
        <ChevronRight size={18} className={open ? 'rot' : ''} />
      </button>
      <strong>{finished.length}</strong>
      {(noShow > 0 || left > 0) && (
        <small className="att-muted">
          {plural(finished.length - noShow - left, 'finalizado', 'finalizados')}
          {noShow ? ` • ${plural(noShow, 'não veio', 'não vieram')}` : ''}
          {left ? ` • ${plural(left, 'saiu', 'saíram')}` : ''}
        </small>
      )}
      {open && (
        <ul className="att-finished">
          {finished.map((e) => (
            <li key={e.id}>
              <span className="att-muted">{hhmm(e.finishedAt ?? e.joinedAt)}</span>
              <span className="grow">{e.name}</span>
              {e.status === 'done' ? <span>{brl(e.totalCents)}</span> : <span className={`pill ${e.status}`}>{STATUS_LABEL[e.status]}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
