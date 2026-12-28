import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Download,
  Eye,
  Lightbulb,
  ListChecks,
  MessageCircle,
  RefreshCw,
  Rocket,
  Scissors,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { api, brl } from '../lib/api';
import PanelShell from '../components/PanelShell';

// ------------------------------------------------------------------ tipos

type Period = 'all' | 'daily' | 'weekly' | 'monthly' | 'yearly';
type Method = 'pix_manual' | 'pix_auto' | 'cash' | 'debit' | 'credit';

interface Metrics {
  revenueCents: number;
  salesCount: number;
  servicesDone: number;
  ticketCents: number;
  byMethod: Record<Method, number>;
}

interface Overview {
  today: Metrics & { revenueChange: number | null; servicesChange: number | null; ticketChange: number | null };
  yesterday: { revenueCents: number; servicesDone: number };
  status: Record<'waiting' | 'called' | 'in_service' | 'done' | 'no_show' | 'cancelled', number>;
  waitingNow: number;
  queueOpen: boolean;
  week: { key: string; label: string; revenueCents: number; servicesDone: number }[];
  topService: { name: string; qty: number } | null;
}

interface Summary extends Metrics {
  label: string;
  joinedCount: number;
  noShowCount: number;
  peakHours: { hour: number; joined: number }[];
}

interface Ranking {
  label: string;
  rows: { name: string; qty: number; revenueCents: number; share: number }[];
}

interface Engagement {
  label: string;
  whatsapp: { uniquePeople: number; totalMessages: number };
  visits: { uniqueVisitors: number; totalAccesses: number };
  joinedByApp: number;
}

// ------------------------------------------------------------------ período

const PERIOD_LABEL: Record<Period, string> = {
  all: 'Geral',
  daily: 'Diário',
  weekly: 'Semanal',
  monthly: 'Mensal',
  yearly: 'Anual',
};
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/** Hoje (YYYY-MM-DD) no fuso de Brasília. */
const todayKey = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

interface PeriodState {
  period: Period;
  date: string;
  month: number;
  year: number;
}

function usePeriod(initial: Period): [PeriodState, (p: Partial<PeriodState>) => void, string] {
  const t = todayKey();
  const [s, setS] = useState<PeriodState>({ period: initial, date: t, month: Number(t.slice(5, 7)), year: Number(t.slice(0, 4)) });
  const set = useCallback((p: Partial<PeriodState>) => setS((old) => ({ ...old, ...p })), []);
  const q = new URLSearchParams({ period: s.period });
  if (s.period === 'daily') {
    q.set('year', s.date.slice(0, 4));
    q.set('month', String(Number(s.date.slice(5, 7))));
    q.set('day', String(Number(s.date.slice(8, 10))));
  } else if (s.period === 'monthly') {
    q.set('month', String(s.month));
    q.set('year', String(s.year));
  } else if (s.period === 'yearly') {
    q.set('year', String(s.year));
  }
  return [s, set, q.toString()];
}

function PeriodPicker({ state, set, options }: { state: PeriodState; set: (p: Partial<PeriodState>) => void; options: Period[] }) {
  const today = todayKey();
  const thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: 5 }, (_, i) => thisYear - i);
  return (
    <div className="rp-period">
      <div className="chips" role="radiogroup" aria-label="Período">
        {options.map((p) => (
          <button key={p} role="radio" aria-checked={state.period === p} className={state.period === p ? 'on' : ''} onClick={() => set({ period: p })}>
            {PERIOD_LABEL[p]}
          </button>
        ))}
      </div>
      {state.period === 'daily' && (
        <input
          type="date"
          className="rp-select"
          value={state.date}
          max={today}
          onChange={(e) => e.target.value && set({ date: e.target.value })}
          aria-label="Dia"
        />
      )}
      {state.period === 'monthly' && (
        <select className="rp-select" value={state.month} onChange={(e) => set({ month: Number(e.target.value) })} aria-label="Mês">
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>{m}</option>
          ))}
        </select>
      )}
      {(state.period === 'monthly' || state.period === 'yearly') && (
        <select className="rp-select" value={state.year} onChange={(e) => set({ year: Number(e.target.value) })} aria-label="Ano">
          {years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      )}
    </div>
  );
}

/** Busca que refaz quando a chave muda; mantém o dado anterior enquanto carrega. */
function useReport<T>(path: string, tick: number) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<T>(path, { auth: 'staff' })
      .then((d) => alive && (setData(d), setError('')))
      .catch((e) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [path, tick]);
  return { data, loading, error };
}

// ------------------------------------------------------------------ peças

function Change({ value, suffix = 'que ontem' }: { value: number | null; suffix?: string }) {
  if (value === null) return <small className="rp-change">Sem movimento ontem</small>;
  if (value === 0) return <small className="rp-change">Igual a ontem</small>;
  const up = value > 0;
  return (
    <small className={`rp-change ${up ? 'up' : 'down'}`}>
      {up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
      {up ? '+' : ''}
      {value.toLocaleString('pt-BR')}% {suffix}
    </small>
  );
}

function Kpi({ icon, label, value, children }: { icon: ReactNode; label: string; value: string; children?: ReactNode }) {
  return (
    <div className="pn-card rp-kpi">
      <span className="rp-kpi-label">
        {icon} {label}
      </span>
      <strong>{value}</strong>
      {children}
    </div>
  );
}

function Tile({ icon, label, value, detail, tone }: { icon: ReactNode; label: string; value: string; detail?: ReactNode; tone: string }) {
  return (
    <div className={`rp-tile ${tone}`}>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        {detail && <small>{detail}</small>}
      </div>
      {icon}
    </div>
  );
}

function Section({ title, text, icon, right, children }: { title: string; text?: string; icon: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="pn-card rp-section">
      <div className="rp-section-head">
        <div className="cfg-head">
          <span className="cfg-head-icon">{icon}</span>
          <div>
            <h2>{title}</h2>
            {text && <p>{text}</p>}
          </div>
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Loading() {
  return (
    <div className="rp-loading" aria-live="polite">
      <RefreshCw size={22} className="spin" /> Carregando…
    </div>
  );
}

/** Topo do eixo arredondado para cima (1, 2, 2,5 ou 5 × 10ⁿ), com metade inteira quando possível. */
function niceMax(v: number) {
  if (v <= 0) return 0;
  if (v <= 10) return Math.ceil(v / 2) * 2;
  const mag = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= v)!;
  return step * mag;
}

/**
 * Barras verticais de uma série (cor da barbearia). Passe o mouse ou o foco do teclado
 * numa coluna para ver o valor; uma tabela escondida lê os mesmos dados para leitores de tela.
 */
function BarChart({
  data,
  format,
  caption,
  valueLabel,
}: {
  data: { label: string; value: number; detail?: string }[];
  format: (v: number) => string;
  caption: string;
  valueLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  if (!data.length || max === 0) return <p className="rp-empty">Nenhum movimento no período.</p>;
  return (
    <figure className="rp-chart">
      <div className="rp-chart-grid" aria-hidden="true">
        <span>{format(max)}</span>
        <span>{format(max / 2)}</span>
      </div>
      <div className="rp-bars" aria-hidden="true" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => (
          <div
            key={d.label}
            className={`rp-bar-col ${hover === i ? 'on' : ''}`}
            tabIndex={0}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
          >
            <div className="rp-bar-track">
              {d.value > 0 && <div className="rp-bar" style={{ height: `${(d.value / max) * 100}%` }} />}
            </div>
            <span className="rp-bar-label">{d.label}</span>
            {hover === i && (
              <div className="rp-tip" role="tooltip">
                <strong>{format(d.value)}</strong>
                <span>{d.label}</span>
                {d.detail && <span>{d.detail}</span>}
              </div>
            )}
          </div>
        ))}
      </div>
      <figcaption className="sr-only">{caption}</figcaption>
      <table className="sr-only">
        <thead>
          <tr>
            <th>Período</th>
            <th>{valueLabel}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <td>{d.label}</td>
              <td>{format(d.value)}{d.detail ? ` (${d.detail})` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

const METHOD_LABEL: Record<Method, string> = {
  pix_manual: 'Pix',
  pix_auto: 'Pix automático',
  cash: 'Dinheiro',
  debit: 'Débito',
  credit: 'Crédito',
};

const STATUS: { key: keyof Overview['status']; label: string; cls: string }[] = [
  { key: 'waiting', label: 'Aguardando', cls: 'waiting' },
  { key: 'called', label: 'Chamados', cls: 'called' },
  { key: 'in_service', label: 'Em atendimento', cls: 'in_service' },
  { key: 'done', label: 'Finalizados', cls: 'open' },
  { key: 'no_show', label: 'Não compareceram', cls: 'closed' },
  { key: 'cancelled', label: 'Cancelados', cls: 'waiting' },
];

const RANKINGS = [
  { key: 'services', title: 'Serviços mais vendidos', entity: 'Serviço', qty: 'Vezes', empty: 'Nenhum serviço realizado no período.' },
  { key: 'products', title: 'Produtos mais vendidos', entity: 'Produto', qty: 'Unidades', empty: 'Nenhum produto vendido no período.' },
  { key: 'barbers', title: 'Ranking dos barbeiros', entity: 'Barbeiro', qty: 'Atendimentos', empty: 'Nenhum atendimento finalizado no período.' },
] as const;

/** CSV com ";" e BOM: abre direto no Excel em português. */
function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '\ufeff' + [header, ...rows].map((r) => r.map(esc).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const money = (c: number) => (c / 100).toFixed(2).replace('.', ',');

// ------------------------------------------------------------------ página

export default function ReportsPage() {
  const [tick, setTick] = useState(0);
  const [updatedAt, setUpdatedAt] = useState(new Date());
  const refresh = () => {
    setTick((t) => t + 1);
    setUpdatedAt(new Date());
  };
  return (
    <PanelShell
      title="Relatórios"
      subtitle="Faturamento, atendimentos, engajamento e rankings da sua barbearia."
      mobileTitle
      actions={
        <div className="rp-actions">
          <small>Atualizado às {updatedAt.toLocaleTimeString('pt-BR')}</small>
          <button className="pn-btn outline" onClick={refresh}>
            <RefreshCw size={18} /> Atualizar
          </button>
        </div>
      }
    >
      {(me) =>
        me.staff.role !== 'owner' ? (
          <div className="pn-card pn-empty">
            <h2>Só o dono vê os relatórios</h2>
          </div>
        ) : (
          <Reports tick={tick} onRefresh={refresh} />
        )
      }
    </PanelShell>
  );
}

function Reports({ tick, onRefresh }: { tick: number; onRefresh: () => void }) {
  const overview = useReport<Overview>('/panel/reports/overview', tick);

  const [engP, setEngP, engQ] = usePeriod('all');
  const engagement = useReport<Engagement>(`/panel/reports/engagement?${engQ}`, tick);

  const [sumP, setSumP, sumQ] = usePeriod('weekly');
  const summary = useReport<Summary>(`/panel/reports/summary?${sumQ}`, tick);

  const [rankIdx, setRankIdx] = useState(0);
  const rk = RANKINGS[rankIdx];
  const [rankP, setRankP, rankQ] = usePeriod('all');
  const ranking = useReport<Ranking>(`/panel/reports/ranking?type=${rk.key}&${rankQ}`, tick);

  if (overview.error && !overview.data) {
    return (
      <div className="pn-card pn-empty">
        <h2>Não foi possível carregar os relatórios</h2>
        <p>{overview.error}</p>
        <button className="pn-btn" onClick={onRefresh}>Tentar de novo</button>
      </div>
    );
  }
  if (!overview.data) return <Loading />;
  const o = overview.data;
  const s = summary.data;
  const e = engagement.data;

  return (
    <div className="rp">
      {/* Hoje */}
      <div className="rp-kpis">
        <Kpi icon={<Coins size={20} color="#15803d" />} label="Faturamento hoje" value={brl(o.today.revenueCents)}>
          <Change value={o.today.revenueChange} />
        </Kpi>
        <Kpi icon={<Scissors size={20} color="var(--primary)" />} label="Atendimentos hoje" value={String(o.today.servicesDone)}>
          <Change value={o.today.servicesChange} />
        </Kpi>
        <Kpi icon={<Target size={20} color="#7c3aed" />} label="Ticket médio hoje" value={brl(o.today.ticketCents)}>
          <Change value={o.today.ticketChange} />
        </Kpi>
        <Kpi icon={<Users size={20} color="#b45309" />} label="Na fila agora" value={String(o.waitingNow)}>
          <small className="rp-change">{o.queueOpen ? 'Fila aberta' : 'Fila fechada'}</small>
        </Kpi>
      </div>

      {/* Engajamento */}
      <Section
        icon={<MessageCircle size={22} />}
        title="Engajamento"
        text="Quem mandou mensagem no WhatsApp da barbearia, quem abriu a página da fila e quantos entraram pelo app."
        right={<PeriodPicker state={engP} set={setEngP} options={['all', 'daily', 'monthly', 'yearly']} />}
      >
        {engagement.loading && !e ? (
          <Loading />
        ) : e ? (
          <div className={`rp-tiles three ${engagement.loading ? 'stale' : ''}`}>
            <Tile
              tone="green"
              icon={<MessageCircle size={32} />}
              label="Pessoas que mandaram mensagem"
              value={String(e.whatsapp.uniquePeople)}
              detail={<>Mensagens recebidas: <b>{e.whatsapp.totalMessages}</b></>}
            />
            <Tile
              tone="indigo"
              icon={<Eye size={32} />}
              label="Pessoas que abriram a página"
              value={String(e.visits.uniqueVisitors)}
              detail={<>Total de acessos: <b>{e.visits.totalAccesses}</b></>}
            />
            <Tile
              tone="amber"
              icon={<CalendarCheck size={32} />}
              label="Entraram na fila pelo app"
              value={String(e.joinedByApp)}
              detail={e.label}
            />
          </div>
        ) : (
          <div className="pn-error">{engagement.error}</div>
        )}
      </Section>

      {/* Status de hoje */}
      <Section icon={<ListChecks size={22} />} title="Atendimentos de hoje" text="Situação de quem entrou na fila hoje.">
        <div className="rp-status">
          {STATUS.map((st) => (
            <div key={st.key} className="rp-status-item">
              <span className={`pill ${st.cls}`}>
                <span className="dot" /> {st.label}
              </span>
              <strong>{o.status[st.key]}</strong>
            </div>
          ))}
        </div>
      </Section>

      <div className="rp-two">
        {/* Últimos 7 dias */}
        <Section icon={<TrendingUp size={22} />} title="Faturamento dos últimos 7 dias" text="Passe o mouse nas barras para ver o valor do dia.">
          <BarChart
            data={o.week.map((d) => ({
              label: d.label,
              value: d.revenueCents,
              detail: `${d.servicesDone} atendimento${d.servicesDone === 1 ? '' : 's'}`,
            }))}
            format={(v) => brl(Math.round(v))}
            caption="Faturamento por dia nos últimos 7 dias"
            valueLabel="Faturamento"
          />
        </Section>

        {/* Resumo por período */}
        <Section
          icon={<Coins size={22} />}
          title="Resumo de faturamento"
          text={s?.label}
          right={<PeriodPicker state={sumP} set={setSumP} options={['daily', 'weekly', 'monthly', 'yearly']} />}
        >
          {summary.loading && !s ? (
            <Loading />
          ) : s ? (
            <div className={summary.loading ? 'stale' : ''}>
              <div className="rp-tiles">
                <Tile tone="green" icon={<Coins size={28} />} label="Faturamento" value={brl(s.revenueCents)} />
                <Tile
                  tone="blue"
                  icon={<Scissors size={28} />}
                  label="Atendimentos"
                  value={String(s.servicesDone)}
                  detail={<>Vendas no caixa: <b>{s.salesCount}</b></>}
                />
                <Tile tone="purple" icon={<Target size={28} />} label="Ticket médio" value={brl(s.ticketCents)} />
              </div>
              <h3 className="rp-sub">Formas de pagamento</h3>
              {s.revenueCents === 0 ? (
                <p className="rp-empty">Nenhum recebimento no período.</p>
              ) : (
                <ul className="rp-methods">
                  {(Object.keys(METHOD_LABEL) as Method[])
                    .filter((m) => s.byMethod[m] > 0)
                    .sort((a, b) => s.byMethod[b] - s.byMethod[a])
                    .map((m) => {
                      const pct = Math.round((s.byMethod[m] / s.revenueCents) * 100);
                      return (
                        <li key={m}>
                          <span>{METHOD_LABEL[m]}</span>
                          <div className="rp-meter" aria-hidden="true">
                            <div style={{ width: `${pct}%` }} />
                          </div>
                          <strong>{brl(s.byMethod[m])}</strong>
                          <small>{pct}%</small>
                        </li>
                      );
                    })}
                </ul>
              )}
            </div>
          ) : (
            <div className="pn-error">{summary.error}</div>
          )}
        </Section>
      </div>

      {/* Horários de pico */}
      <Section
        icon={<Clock size={22} />}
        title="Horários de pico"
        text={s ? `Quantas pessoas entraram na fila em cada hora · ${s.label}` : undefined}
      >
        {s ? (
          <>
            <BarChart
              data={s.peakHours.map((h) => ({ label: `${String(h.hour).padStart(2, '0')}h`, value: h.joined }))}
              format={(v) => `${Math.round(v)} pessoa${Math.round(v) === 1 ? '' : 's'}`}
              caption="Entradas na fila por hora do dia"
              valueLabel="Entradas na fila"
            />
            {s.joinedCount > 0 && (
              <p className="rp-note">
                {s.joinedCount} entradas na fila no período
                {s.noShowCount > 0 && ` · ${s.noShowCount} não compareceram (${Math.round((s.noShowCount / s.joinedCount) * 100)}%)`}. O
                período segue o filtro do Resumo de faturamento.
              </p>
            )}
          </>
        ) : (
          <Loading />
        )}
      </Section>

      {/* Rankings */}
      <section className="pn-card rp-section">
        <div className="rp-section-head">
          <div className="rp-rank-title">
            <button className="pn-icon-btn" aria-label="Ranking anterior" onClick={() => setRankIdx((rankIdx + RANKINGS.length - 1) % RANKINGS.length)}>
              <ChevronLeft size={20} />
            </button>
            <h2>
              <Trophy size={20} color="var(--primary)" /> {rk.title}
            </h2>
            <button className="pn-icon-btn" aria-label="Próximo ranking" onClick={() => setRankIdx((rankIdx + 1) % RANKINGS.length)}>
              <ChevronRight size={20} />
            </button>
          </div>
          <button
            className="pn-btn outline"
            disabled={!ranking.data?.rows.length}
            title="Baixar planilha (abre no Excel)"
            onClick={() =>
              ranking.data &&
              downloadCsv(
                `${rk.key}-${ranking.data.label.replace(/[^\w\d]+/g, '-').toLowerCase()}.csv`,
                ['Posição', rk.entity, rk.qty, 'Valor (R$)', 'Participação (%)'],
                ranking.data.rows.map((r, i) => [i + 1, r.name, r.qty, money(r.revenueCents), String(r.share).replace('.', ',')]),
              )
            }
          >
            <Download size={18} /> Exportar planilha
          </button>
        </div>
        <PeriodPicker state={rankP} set={setRankP} options={['all', 'daily', 'weekly', 'monthly', 'yearly']} />
        {ranking.loading && !ranking.data ? (
          <Loading />
        ) : ranking.data && ranking.data.rows.length ? (
          <div className={`rp-table-wrap ${ranking.loading ? 'stale' : ''}`}>
            <table className="rp-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{rk.entity}</th>
                  <th className="num">{rk.qty}</th>
                  <th className="num">Valor</th>
                  <th>Participação</th>
                </tr>
              </thead>
              <tbody>
                {ranking.data.rows.map((r, i) => (
                  <tr key={r.name + i}>
                    <td>
                      <span className={`rp-pos ${i < 3 ? 'top' : ''}`}>{i + 1}</span>
                    </td>
                    <td>{r.name}</td>
                    <td className="num">{r.qty}</td>
                    <td className="num">{brl(r.revenueCents)}</td>
                    <td>
                      <div className="rp-share">
                        <div className="rp-meter" aria-hidden="true">
                          <div style={{ width: `${r.share}%` }} />
                        </div>
                        <small>{r.share.toLocaleString('pt-BR')}%</small>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rk.key !== 'barbers' && <p className="rp-note">Valor pelo preço de tabela, antes de descontos.</p>}
          </div>
        ) : (
          <p className="rp-empty">{ranking.error || rk.empty}</p>
        )}
      </section>

      {/* Insights e próximas ações */}
      <div className="rp-two">
        <div className="cat-tip rp-insights">
          <h2 className="pn-card-title">
            <Lightbulb size={22} fill="#f59e0b" color="#b45309" /> Destaques
          </h2>
          <ul>
            {o.today.revenueChange !== null && o.today.revenueChange > 10 && (
              <li>
                <Rocket size={18} color="#15803d" /> O faturamento de hoje está {o.today.revenueChange.toLocaleString('pt-BR')}% maior que ontem!
              </li>
            )}
            {o.topService && (
              <li>
                <Trophy size={18} color="var(--primary)" /> O serviço mais pedido é <b>{o.topService.name}</b>, com {o.topService.qty}{' '}
                {o.topService.qty === 1 ? 'vez' : 'vezes'}.
              </li>
            )}
            {o.today.ticketCents > 0 && (
              <li>
                <Target size={18} color="#7c3aed" /> O ticket médio de hoje é {brl(o.today.ticketCents)}.
              </li>
            )}
            {e && e.whatsapp.uniquePeople > 0 && (
              <li>
                <MessageCircle size={18} color="#15803d" /> {e.whatsapp.uniquePeople} pessoa{e.whatsapp.uniquePeople === 1 ? '' : 's'} mandaram
                mensagem no WhatsApp ({e.label.toLowerCase()}).
              </li>
            )}
            {!o.topService && o.today.revenueCents === 0 && <li>Os destaques aparecem conforme a barbearia atende.</li>}
          </ul>
        </div>
        <div className="pn-card rp-insights">
          <h2 className="pn-card-title">
            <ListChecks size={22} color="var(--primary)" /> Próximas ações
          </h2>
          <ul>
            {o.waitingNow > 5 && (
              <li>
                <AlertTriangle size={18} color="#b45309" /> Há {o.waitingNow} pessoas na fila agora. Se possível, coloque mais um barbeiro
                atendendo.
              </li>
            )}
            {o.queueOpen && o.today.servicesDone === 0 && o.status.waiting === 0 && (
              <li>
                <TrendingUp size={18} color="#c2410c" /> Ainda não houve atendimentos hoje. Divulgue o link da fila no WhatsApp e no Instagram.
              </li>
            )}
            {o.status.no_show > 0 && (
              <li>
                <AlertTriangle size={18} color="#b45309" /> {o.status.no_show} cliente{o.status.no_show === 1 ? '' : 's'} não
                compareceram hoje. O aviso "sua vez está chegando" pode ser enviado mais cedo em Configurações.
              </li>
            )}
            <li>
              <CheckCircle2 size={18} color="#57534e" /> Acompanhe os relatórios todo dia para saber os melhores horários e serviços.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
