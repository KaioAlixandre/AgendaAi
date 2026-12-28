import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  Phone,
  Search,
  Smartphone,
  TrendingUp,
  Trophy,
  UserCheck,
  UserRound,
  Users,
} from 'lucide-react';
import { api, brl } from '../lib/api';
import PanelShell, { initials } from '../components/PanelShell';
import { formatPhone } from './StaffPage';

type Period = 'all' | 'day' | 'month' | 'year';

interface Client {
  key: string;
  customerId: number | null;
  name: string;
  phone: string | null;
  hasAccount: boolean;
  firstVisit: string | null;
  lastVisit: string | null;
  visitsAll: number;
  visits: number;
  totalCents: number;
  noShows: number;
}

const PERIODS: { id: Period; label: string }[] = [
  { id: 'all', label: 'Geral' },
  { id: 'day', label: 'Dia' },
  { id: 'month', label: 'Mês' },
  { id: 'year', label: 'Ano' },
];

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const PAGE_SIZE = 10;
const RANK_COLORS = ['#d97706', '#a8a29e', '#c2410c'];

/** YYYY-MM-DD de hoje no horário local do navegador. */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 2026-12-18 → 18/12/2026 */
const brDate = (iso: string) => iso.split('-').reverse().join('/');

function periodLabel(period: Period, date: string) {
  if (period === 'all') return 'todo o histórico';
  if (period === 'day') return brDate(date);
  if (period === 'month') return `${MONTHS[Number(date.slice(5, 7)) - 1]} de ${date.slice(0, 4)}`;
  return date.slice(0, 4);
}

function pageList(page: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const out: (number | '…')[] = [1];
  const left = Math.max(2, page - 1);
  const right = Math.min(total - 1, page + 1);
  if (left > 2) out.push('…');
  for (let p = left; p <= right; p++) out.push(p);
  if (right < total - 1) out.push('…');
  out.push(total);
  return out;
}

export default function ClientsPage() {
  return (
    <PanelShell title="Clientes" subtitle="Quem passou pela sua barbearia e quanto já gastou." mobileTitle>
      {() => <Clients />}
    </PanelShell>
  );
}

function Clients() {
  const [period, setPeriod] = useState<Period>('all');
  const [date, setDate] = useState(today);
  const [list, setList] = useState<Client[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    let alive = true;
    setError('');
    api<{ customers: Client[] }>(`/panel/customers?period=${period}&date=${date}`, { auth: 'staff' })
      .then((r) => alive && setList(r.customers))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [period, date]);

  // Ranking: mais atendimentos no período, depois quem gastou mais, depois quem veio por último.
  const ranked = useMemo(
    () =>
      [...(list ?? [])].sort(
        (a, b) =>
          b.visits - a.visits ||
          b.totalCents - a.totalCents ||
          (b.lastVisit ?? '').localeCompare(a.lastVisit ?? '') ||
          a.name.localeCompare(b.name),
      ),
    [list],
  );
  const rankOf = useMemo(() => new Map(ranked.map((c, i) => [c.key, i])), [ranked]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ranked;
    const digits = q.replace(/\D/g, '');
    return ranked.filter((c) => c.name.toLowerCase().includes(q) || (digits && c.phone?.includes(digits)));
  }, [ranked, search]);

  useEffect(() => setPage(1), [search, period, date]);

  if (!list) return <div className="pn-loading">{error || 'Carregando…'}</div>;

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * PAGE_SIZE;
  const rows = filtered.slice(start, start + PAGE_SIZE);

  const revenue = list.reduce((s, c) => s + c.totalCents, 0);
  const visits = list.reduce((s, c) => s + c.visits, 0);
  const activeCount = list.filter((c) => c.visits > 0).length;
  const avgTicket = visits ? revenue / visits : 0;
  const year = Number(date.slice(0, 4));
  const years = Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 4 + i);

  const rankBadge = (c: Client) => {
    const i = rankOf.get(c.key) ?? 0;
    return i < 3 && c.visits > 0 ? (
      <Trophy size={18} color={RANK_COLORS[i]} aria-label={`${i + 1}º lugar`} />
    ) : (
      <span className="cli-rank-n">{i + 1}</span>
    );
  };
  const waLink = (phone: string) => `https://wa.me/${phone}`;

  return (
    <div className="cli">
      {error && <div className="pn-error">{error}</div>}

      <div className="cli-kpis">
        <Kpi icon={<Users size={20} />} label="Total de clientes" value={String(list.length)} />
        <Kpi
          icon={<UserCheck size={20} />}
          label={period === 'all' ? 'Clientes atendidos' : 'Atendidos no período'}
          value={String(activeCount)}
        />
        <Kpi icon={<CalendarDays size={20} />} label="Atendimentos" value={String(visits)} />
        <Kpi icon={<TrendingUp size={20} />} label="Ticket médio" value={brl(Math.round(avgTicket))} />
      </div>

      <section className="pn-card cli-list">
        <div className="cli-filters">
          <div className="cli-period">
            <span className="cli-period-title">
              <CalendarDays size={18} /> Ranking por período
              {period !== 'all' && <small>({periodLabel(period, date)})</small>}
            </span>
            <div className="chips">
              {PERIODS.map((p) => (
                <button key={p.id} type="button" className={period === p.id ? 'on' : ''} onClick={() => setPeriod(p.id)}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {period === 'day' && (
            <input
              className="cli-input"
              type="date"
              value={date}
              max={today()}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              aria-label="Dia"
            />
          )}
          {period === 'month' && (
            <input
              className="cli-input"
              type="month"
              value={date.slice(0, 7)}
              onChange={(e) => e.target.value && setDate(`${e.target.value}-01`)}
              aria-label="Mês"
            />
          )}
          {period === 'year' && (
            <select className="cli-input" value={year} onChange={(e) => setDate(`${e.target.value}-01-01`)} aria-label="Ano">
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}

          <label className="cli-search">
            <Search size={18} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome ou telefone" />
          </label>
        </div>

        {filtered.length === 0 ? (
          <div className="pn-empty">
            <h2>
              {search ? 'Nenhum cliente encontrado' : list.length ? 'Ninguém atendido nesse período' : 'Nenhum cliente ainda'}
            </h2>
            <p>
              {search
                ? 'Tente buscar com outro nome ou número.'
                : list.length
                  ? 'Escolha outro período ou volte para Geral.'
                  : 'Os clientes aparecem aqui depois do primeiro atendimento finalizado.'}
            </p>
          </div>
        ) : (
          <>
            <div className="cli-table-wrap">
            <table className="cli-table">
              <thead>
                <tr>
                  <th className="center">#</th>
                  <th>Cliente</th>
                  <th>Contato</th>
                  <th className="center">Atendimentos{period !== 'all' && ` (${PERIODS.find((p) => p.id === period)!.label})`}</th>
                  <th className="right">Total gasto</th>
                  <th className="right">Ticket médio</th>
                  <th>Última visita</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.key}>
                    <td className="center">{rankBadge(c)}</td>
                    <td>
                      <div className="cli-who">
                        <div className={`cli-avatar ${c.hasAccount ? 'app' : ''}`}>{initials(c.name)}</div>
                        <div>
                          <strong>{c.name}</strong>
                          <span className="cli-sub">
                            {c.hasAccount ? (
                              <>
                                <Smartphone size={13} /> Conta no app
                              </>
                            ) : (
                              <>
                                <UserRound size={13} /> Encaixe
                              </>
                            )}
                            {c.noShows > 0 && (
                              <span className="pill sm no_show">
                                {c.noShows} {c.noShows === 1 ? 'falta' : 'faltas'}
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>
                      {c.phone ? (
                        <span className="cli-contact">
                          <Phone size={15} /> {formatPhone(c.phone)}
                          <a className="pn-icon-btn cli-wa" href={waLink(c.phone)} target="_blank" rel="noreferrer" title="Abrir no WhatsApp">
                            <MessageCircle size={17} />
                          </a>
                        </span>
                      ) : (
                        <span className="att-muted">–</span>
                      )}
                    </td>
                    <td className="center">
                      <span className={`cli-count ${c.visits ? 'on' : ''}`}>{c.visits}</span>
                    </td>
                    <td className="right strong">{brl(c.totalCents)}</td>
                    <td className="right">{c.visits ? brl(Math.round(c.totalCents / c.visits)) : '–'}</td>
                    <td>{c.lastVisit ? brDate(c.lastVisit) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>

            <ul className="cli-cards">
              {rows.map((c) => (
                <li key={c.key}>
                  <div className="cli-card-head">
                    <div className={`cli-avatar ${c.hasAccount ? 'app' : ''}`}>{initials(c.name)}</div>
                    <div className="grow">
                      <span className="cli-card-name">
                        {rankBadge(c)} <strong>{c.name}</strong>
                      </span>
                      {c.phone ? (
                        <span className="cli-contact">
                          <Phone size={14} /> {formatPhone(c.phone)}
                        </span>
                      ) : (
                        <span className="cli-sub">Sem telefone</span>
                      )}
                    </div>
                    {c.phone && (
                      <a className="pn-icon-btn cli-wa" href={waLink(c.phone)} target="_blank" rel="noreferrer" aria-label="Abrir no WhatsApp">
                        <MessageCircle size={20} />
                      </a>
                    )}
                  </div>
                  <div className="cli-card-stats">
                    <div>
                      <span>Atendimentos</span>
                      <strong className={c.visits ? 'accent' : ''}>{c.visits}</strong>
                    </div>
                    <div>
                      <span>Total gasto</span>
                      <strong>{brl(c.totalCents)}</strong>
                    </div>
                    <div>
                      <span>Última</span>
                      <strong>{c.lastVisit ? brDate(c.lastVisit).slice(0, 5) : '–'}</strong>
                    </div>
                  </div>
                  {c.noShows > 0 && (
                    <span className="pill sm no_show">
                      {c.noShows} {c.noShows === 1 ? 'falta' : 'faltas'}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        {filtered.length > 0 && (
          <div className="cli-foot">
            <span>
              Mostrando <strong>{start + 1}</strong>–<strong>{start + rows.length}</strong> de <strong>{filtered.length}</strong>{' '}
              {filtered.length === 1 ? 'cliente' : 'clientes'}
            </span>
            <span className="cli-revenue">
              Faturado: <strong>{brl(revenue)}</strong>
            </span>
            {totalPages > 1 && (
              <div className="cli-pages">
                <button onClick={() => setPage(safePage - 1)} disabled={safePage === 1} aria-label="Página anterior">
                  <ChevronLeft size={16} />
                </button>
                {pageList(safePage, totalPages).map((p, i) =>
                  p === '…' ? (
                    <span key={`e${i}`}>…</span>
                  ) : (
                    <button key={p} className={p === safePage ? 'on' : ''} onClick={() => setPage(p)}>
                      {p}
                    </button>
                  ),
                )}
                <button onClick={() => setPage(safePage + 1)} disabled={safePage === totalPages} aria-label="Próxima página">
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Kpi({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="pn-card cli-kpi">
      <span className="cli-kpi-icon">{icon}</span>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  );
}
