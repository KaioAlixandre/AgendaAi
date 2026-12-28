import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  CreditCard,
  History,
  Lock,
  LockOpen,
  Minus,
  Package,
  Plus,
  QrCode,
  Receipt,
  RotateCcw,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { api, brl } from '../lib/api';
import { useShopEvent } from '../lib/socket';
import PanelShell, { usePanelMe, type PanelMe } from '../components/PanelShell';
import { Menu, Modal } from '../components/PanelUi';

type Method = 'pix_manual' | 'cash' | 'debit' | 'credit' | 'pix_auto';
type RowKind = 'opening' | 'service' | 'sale' | 'withdrawal' | 'deposit';

interface CashRow {
  key: string;
  kind: RowKind;
  id: number | null;
  at: string;
  title: string;
  detail: string | null;
  methods: { method: Method; amountCents: number }[];
  amountCents: number;
  refunded: boolean;
  by: string | null;
}

interface Session {
  id: number;
  openedAt: string;
  openedBy: string | null;
  openingCents: number;
  byMethod: Record<Method, number>;
  totalCents: number;
  depositsCents: number;
  withdrawalsCents: number;
  expectedCashCents: number;
  servicesCount: number;
  salesCount: number;
  ticketCents: number;
  rows: CashRow[];
}

interface Closed {
  id: number;
  openedAt: string;
  closedAt: string;
  openedBy: string | null;
  closedBy: string | null;
  totalCents: number;
  expectedCents: number;
  countedCents: number;
  differenceCents: number;
  notes: string | null;
}

type CashState =
  | { open: true; session: Session }
  | { open: false; pending: { count: number; amountCents: number }; history: Closed[] };

/** Pedido de produtos feito pelo cliente no app (retira e paga aqui). */
interface AppOrder {
  id: number;
  totalCents: number;
  createdAt: string;
  customer: { name: string; phone: string };
  items: { productId: number; name: string; priceCents: number; qty: number }[];
}

interface Product {
  id: number;
  name: string;
  priceCents: number;
  stockQty: number;
  imageUrl: string | null;
}

const METHOD: Record<Method, { label: string; color: string; icon: ReactNode }> = {
  pix_manual: { label: 'Pix', color: '#0d9488', icon: <QrCode size={16} /> },
  cash: { label: 'Dinheiro', color: '#15803d', icon: <Banknote size={16} /> },
  debit: { label: 'Débito', color: '#1d4ed8', icon: <CreditCard size={16} /> },
  credit: { label: 'Crédito', color: '#7c3aed', icon: <CreditCard size={16} /> },
  pix_auto: { label: 'Pix automático', color: '#0891b2', icon: <QrCode size={16} /> },
};
const PAY_METHODS: Method[] = ['pix_manual', 'cash', 'debit', 'credit'];

/** Formas que a barbearia aceita, na ordem do caixa. */
function useAcceptedMethods(): Method[] {
  const accepted = usePanelMe().shop.acceptedPayments as Method[];
  const list = PAY_METHODS.filter((m) => accepted.includes(m));
  return list.length ? list : PAY_METHODS;
}

/** "1.234,56" → 123456 */
export const toCents = (v: string) => {
  const n = parseFloat(v.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const fromCents = (c: number) => (c / 100).toFixed(2).replace('.', ',');
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dayMonth = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const signed = (c: number) => (c > 0 ? `+${brl(c)}` : c < 0 ? `−${brl(-c)}` : brl(0));

export default function CashPage() {
  return (
    <PanelShell title="Caixa" subtitle="Abertura, recebimentos do dia, sangrias e fechamento." mobileTitle>
      {(me) => <Cash me={me} />}
    </PanelShell>
  );
}

function Cash({ me }: { me: PanelMe }) {
  const [state, setState] = useState<CashState | null>(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState<'sale' | 'movement' | 'close' | null>(null);
  const [orders, setOrders] = useState<AppOrder[]>([]);
  const [charging, setCharging] = useState<AppOrder | null>(null);
  const isOwner = me.staff.role === 'owner';

  const loadOrders = useCallback(() => {
    api<AppOrder[]>('/panel/orders', { auth: 'staff' })
      .then(setOrders)
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      setState(await api<CashState>('/panel/cash', { auth: 'staff' }));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
    loadOrders();
  }, [loadOrders]);

  // Pedido novo chega na hora pelo socket.
  useShopEvent(me.shop.slug, 'orders:updated', loadOrders);

  useEffect(() => {
    load();
    // Atendimentos finalizados em outra tela também entram no caixa.
    const t = setInterval(load, 30_000);
    window.addEventListener('focus', load);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', load);
    };
  }, [load]);

  if (!state) return <div className="pn-loading">{error || 'Carregando…'}</div>;

  const done = () => {
    setModal(null);
    setCharging(null);
    load();
  };

  const cancelOrder = async (o: AppOrder) => {
    if (!confirm(`Cancelar o pedido #${o.id} de ${o.customer.name}?`)) return;
    try {
      await api(`/panel/orders/${o.id}/cancel`, { method: 'POST', auth: 'staff' });
    } catch (e) {
      setError((e as Error).message);
    }
    loadOrders();
  };

  return (
    <div className="cx">
      {error && <div className="pn-error">{error}</div>}
      {orders.length > 0 && (
        <section className="pn-card cx-orders">
          <h2 className="pn-card-title">
            <ShoppingBag size={20} color="var(--primary)" /> Pedidos do app para retirar
            <span className="cx-orders-count">{orders.length}</span>
          </h2>
          {!state.open && <p className="cx-orders-note">Abra o caixa para cobrar os pedidos.</p>}
          <ul>
            {orders.map((o) => (
              <li key={o.id}>
                <div className="grow">
                  <strong>#{o.id} · {o.customer.name}</strong>
                  <span>{o.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</span>
                  <small>{new Date(o.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small>
                </div>
                <strong className="cx-orders-total">{brl(o.totalCents)}</strong>
                <button className="pn-btn" disabled={!state.open} onClick={() => setCharging(o)}>Cobrar</button>
                <button className="pn-icon-btn" aria-label={`Cancelar pedido ${o.id}`} title="Cancelar pedido" onClick={() => cancelOrder(o)}>
                  <X size={18} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {state.open ? (
        <OpenView
          s={state.session}
          isOwner={isOwner}
          onAction={setModal}
          onRefund={async (row) => {
            if (!confirm(`Estornar "${row.title}" de ${brl(row.amountCents)}?\nO valor deixa de contar no caixa${row.kind === 'sale' ? ' e os produtos voltam ao estoque' : ''}.`)) return;
            try {
              await api(`/panel/cash/sales/${row.id}/refund`, { method: 'POST', auth: 'staff' });
            } catch (e) {
              setError((e as Error).message);
            }
            load();
          }}
        />
      ) : (
        <ClosedView pending={state.pending} history={state.history} isOwner={isOwner} onOpened={load} />
      )}

      {state.open && modal === 'sale' && <SaleModal onClose={() => setModal(null)} onDone={done} />}
      {state.open && charging && <SaleModal order={charging} onClose={() => setCharging(null)} onDone={done} />}
      {state.open && modal === 'movement' && (
        <MovementModal cashCents={state.session.expectedCashCents} onClose={() => setModal(null)} onDone={done} />
      )}
      {state.open && modal === 'close' && <CloseModal s={state.session} onClose={() => setModal(null)} onDone={done} />}
    </div>
  );
}

// ---------------------------------------------------------------- caixa fechado

function ClosedView({
  pending,
  history,
  isOwner,
  onOpened,
}: {
  pending: { count: number; amountCents: number };
  history: Closed[];
  isOwner: boolean;
  onOpened: () => void;
}) {
  const [opening, setOpening] = useState('100,00');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function open() {
    setBusy(true);
    setError('');
    try {
      await api('/panel/cash/open', { method: 'POST', auth: 'staff', body: { openingCents: toCents(opening) } });
      onOpened();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="pn-card cx-closed">
        <div className="cx-closed-icon">
          <Lock size={30} />
        </div>
        <h2>O caixa está fechado</h2>
        <p>Conte o dinheiro que está na gaveta para o troco e abra o caixa para começar a receber.</p>
        {error && <div className="pn-error">{error}</div>}
        <label className="pn-field cx-opening">
          <span>Troco inicial</span>
          <MoneyInput value={opening} onChange={setOpening} autoFocus />
        </label>
        <button className="pn-btn xl" disabled={busy} onClick={open}>
          <LockOpen size={22} /> Abrir caixa
        </button>
        {pending.count > 0 && (
          <p className="cx-pending">
            {pending.count} {pending.count === 1 ? 'recebimento de hoje' : 'recebimentos de hoje'} ({brl(pending.amountCents)}) feitos com o
            caixa fechado {pending.count === 1 ? 'vai entrar' : 'vão entrar'} neste caixa.
          </p>
        )}
      </section>

      {isOwner && (
        <section className="pn-card cx-table-card">
          <h2 className="pn-card-title cx-card-head">
            <History size={20} /> Últimos fechamentos
          </h2>
          {history.length === 0 ? (
            <p className="cx-empty">Nenhum fechamento ainda.</p>
          ) : (
            <>
              <div className="cx-table-wrap">
                <table className="cx-table">
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Aberto</th>
                      <th>Fechado por</th>
                      <th className="right">Total recebido</th>
                      <th className="right">Dinheiro esperado</th>
                      <th className="right">Contado</th>
                      <th className="right">Diferença</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={h.id} title={h.notes ?? undefined}>
                        <td className="strong">{dayMonth(h.closedAt)}</td>
                        <td>
                          {hhmm(h.openedAt)} – {hhmm(h.closedAt)}
                        </td>
                        <td>{h.closedBy ?? '–'}</td>
                        <td className="right strong">{brl(h.totalCents)}</td>
                        <td className="right">{brl(h.expectedCents)}</td>
                        <td className="right">{brl(h.countedCents)}</td>
                        <td className="right">
                          <Diff cents={h.differenceCents} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="cx-cards">
                {history.map((h) => (
                  <li key={h.id}>
                    <div className="grow">
                      <strong>
                        {dayMonth(h.closedAt)} · {hhmm(h.openedAt)}–{hhmm(h.closedAt)}
                      </strong>
                      <span>Fechado por {h.closedBy ?? '–'}</span>
                    </div>
                    <div className="cx-card-right">
                      <strong>{brl(h.totalCents)}</strong>
                      <Diff cents={h.differenceCents} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </>
  );
}

function Diff({ cents }: { cents: number }) {
  return <span className={`cx-diff ${cents < 0 ? 'neg' : cents > 0 ? 'pos' : 'zero'}`}>{cents === 0 ? 'Bateu' : signed(cents)}</span>;
}

// ---------------------------------------------------------------- caixa aberto

type Filter = 'all' | Method | 'moves';

function OpenView({
  s,
  isOwner,
  onAction,
  onRefund,
}: {
  s: Session;
  isOwner: boolean;
  onAction: (m: 'sale' | 'movement' | 'close') => void;
  onRefund: (row: CashRow) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const methods = (Object.keys(METHOD) as Method[]).filter((m) => s.byMethod[m] > 0 || PAY_METHODS.includes(m));
  const rows = useMemo(
    () =>
      s.rows.filter((r) =>
        filter === 'all'
          ? true
          : filter === 'moves'
            ? r.kind === 'withdrawal' || r.kind === 'deposit' || r.kind === 'opening'
            : (r.kind === 'service' || r.kind === 'sale') && r.methods.some((m) => m.method === filter),
      ),
    [s.rows, filter],
  );

  const isOut = (r: CashRow) => r.kind === 'withdrawal';
  const actionsFor = (r: CashRow) =>
    isOwner && (r.kind === 'service' || r.kind === 'sale') && !r.refunded && r.id
      ? [{ label: 'Estornar', icon: <RotateCcw size={16} />, danger: true, fn: () => onRefund(r) }]
      : [];
  const methodCell = (r: CashRow) =>
    r.methods.map((m, i) => (
      <span key={i} className="cx-method" style={{ color: METHOD[m.method].color }}>
        {METHOD[m.method].icon}
        <span>
          {METHOD[m.method].label}
          {r.methods.length > 1 && <small> {brl(m.amountCents)}</small>}
        </span>
      </span>
    ));
  const amount = (r: CashRow) => (
    <span className={`cx-amount ${r.refunded ? 'refunded' : isOut(r) ? 'out' : r.kind === 'opening' ? 'neutral' : 'in'}`}>
      {isOut(r) ? '−' : r.kind === 'opening' ? '' : '+'}
      {brl(r.amountCents)}
    </span>
  );

  return (
    <>
      <div className="cx-bar">
        <span className="pill lg open">
          <span className="dot" /> Caixa aberto
        </span>
        <span className="cx-bar-info">
          por <strong>{s.openedBy ?? '–'}</strong> às <strong>{hhmm(s.openedAt)}</strong>
        </span>
        <div className="grow" />
        <div className="cx-bar-actions">
          <button className="pn-btn" onClick={() => onAction('sale')}>
            <ShoppingBag size={18} /> Venda avulsa
          </button>
          <button className="pn-btn outline" onClick={() => onAction('movement')}>
            <Wallet size={18} /> Sangria / Suprimento
          </button>
          {isOwner && (
            <button className="pn-btn danger-outline" onClick={() => onAction('close')}>
              <Lock size={18} /> Fechar caixa
            </button>
          )}
        </div>
      </div>

      <div className="cli-kpis">
        <Kpi icon={<Receipt size={20} />} label="Total recebido" value={brl(s.totalCents)} />
        <Kpi
          icon={<Banknote size={20} />}
          label="Dinheiro em caixa"
          value={brl(s.expectedCashCents)}
          note={`inclui troco de ${brl(s.openingCents)}`}
        />
        <Kpi icon={<CreditCard size={20} />} label="Atendimentos" value={String(s.servicesCount)} note={s.salesCount > s.servicesCount ? `+ ${s.salesCount - s.servicesCount} venda(s) avulsa(s)` : undefined} />
        <Kpi icon={<TrendingUp size={20} />} label="Ticket médio" value={brl(s.ticketCents)} />
      </div>

      <section className="pn-card cx-split">
        <h2 className="pn-card-title">Por forma de pagamento</h2>
        <div className="cx-stack" role="img" aria-label="Divisão por forma de pagamento">
          {s.totalCents > 0 ? (
            methods
              .filter((m) => s.byMethod[m] > 0)
              .map((m) => (
                <span
                  key={m}
                  style={{ width: `${(s.byMethod[m] / s.totalCents) * 100}%`, background: METHOD[m].color }}
                  title={`${METHOD[m].label}: ${brl(s.byMethod[m])}`}
                />
              ))
          ) : (
            <span className="cx-stack-empty" />
          )}
        </div>
        <div className="cx-legend">
          {methods.map((m) => (
            <div key={m}>
              <span className="cx-legend-dot" style={{ background: METHOD[m].color }} />
              <span className="cx-legend-label">{METHOD[m].label}</span>
              <strong>{brl(s.byMethod[m])}</strong>
              <small>{s.totalCents ? Math.round((s.byMethod[m] / s.totalCents) * 100) : 0}%</small>
            </div>
          ))}
        </div>
        {(s.withdrawalsCents > 0 || s.depositsCents > 0) && (
          <p className="cx-moves-note">
            {s.depositsCents > 0 && (
              <span>
                <ArrowDownCircle size={15} /> Suprimentos {brl(s.depositsCents)}
              </span>
            )}
            {s.withdrawalsCents > 0 && (
              <span>
                <ArrowUpCircle size={15} /> Sangrias {brl(s.withdrawalsCents)}
              </span>
            )}
          </p>
        )}
      </section>

      <section className="pn-card cx-table-card">
        <div className="cx-card-head cx-moves-head">
          <h2 className="pn-card-title">Movimentações</h2>
          <div className="grow" />
          <div className="chips">
            <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
              Todas
            </button>
            {PAY_METHODS.map((m) => (
              <button key={m} className={filter === m ? 'on' : ''} onClick={() => setFilter(m)}>
                {METHOD[m].label}
              </button>
            ))}
            <button className={filter === 'moves' ? 'on' : ''} onClick={() => setFilter('moves')}>
              Sangria / Suprimento
            </button>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="cx-empty">Nenhuma movimentação {filter === 'all' ? 'ainda' : 'com esse filtro'}.</p>
        ) : (
          <>
            <div className="cx-table-wrap">
              <table className="cx-table">
                <thead>
                  <tr>
                    <th>Hora</th>
                    <th>Descrição</th>
                    <th>Forma</th>
                    <th className="right">Valor</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const actions = actionsFor(r);
                    return (
                      <tr key={r.key} className={r.refunded ? 'refunded' : ''}>
                        <td className="cx-time">{hhmm(r.at)}</td>
                        <td className="wrap">
                          <div className="cx-desc">
                            <KindIcon kind={r.kind} />
                            <div>
                              <strong>{r.title}</strong>
                              {r.detail && <span>{r.detail}</span>}
                            </div>
                            {r.refunded && <span className="pill sm no_show">Estornado</span>}
                          </div>
                        </td>
                        <td>
                          <div className="cx-methods">{methodCell(r)}</div>
                        </td>
                        <td className="right">{amount(r)}</td>
                        <td className="cx-menu">{actions.length > 0 && <Menu items={actions} />}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ul className="cx-cards">
              {rows.map((r) => {
                const actions = actionsFor(r);
                return (
                  <li key={r.key} className={r.refunded ? 'refunded' : ''}>
                    <KindIcon kind={r.kind} />
                    <div className="grow">
                      <strong>{r.title}</strong>
                      <span>
                        {hhmm(r.at)}
                        {r.detail ? ` · ${r.detail}` : ''}
                      </span>
                      <div className="cx-methods">{methodCell(r)}</div>
                    </div>
                    <div className="cx-card-right">
                      {amount(r)}
                      {r.refunded && <span className="pill sm no_show">Estornado</span>}
                      {actions.length > 0 && <Menu items={actions} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      <div className="cx-fab">
        <button className="pn-btn" onClick={() => onAction('sale')}>
          <ShoppingBag size={18} /> Venda
        </button>
        <button className="pn-btn outline" onClick={() => onAction('movement')}>
          <Wallet size={18} /> Sangria
        </button>
        {isOwner && (
          <button className="pn-btn danger-outline" onClick={() => onAction('close')}>
            <Lock size={18} /> Fechar
          </button>
        )}
      </div>
    </>
  );
}

function KindIcon({ kind }: { kind: RowKind }) {
  const map: Record<RowKind, ReactNode> = {
    opening: <LockOpen size={18} />,
    service: <Receipt size={18} />,
    sale: <ShoppingBag size={18} />,
    withdrawal: <ArrowUpCircle size={18} />,
    deposit: <ArrowDownCircle size={18} />,
  };
  return <span className={`cx-kind ${kind}`}>{map[kind]}</span>;
}

function Kpi({ icon, label, value, note }: { icon: ReactNode; label: string; value: string; note?: string }) {
  return (
    <div className="pn-card cli-kpi">
      <span className="cli-kpi-icon">{icon}</span>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        {note && <small className="cx-kpi-note">{note}</small>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- peças de formulário

function MoneyInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <div className="cx-money">
      <span>R$</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d,.]/g, ''))}
        onFocus={(e) => e.target.select()}
        inputMode="decimal"
        autoFocus={autoFocus}
      />
    </div>
  );
}

interface PayRow {
  method: Method;
  amount: string;
}

/** Formas de pagamento (com divisão), igual à cobrança do atendimento. */
function PaymentRows({ total, rows, setRows }: { total: number; rows: PayRow[]; setRows: (r: PayRow[]) => void }) {
  const accepted = useAcceptedMethods();
  const paid = rows.reduce((s, r) => s + toCents(r.amount), 0);
  const diff = total - paid;
  const setRow = (i: number, patch: Partial<PayRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="cx-pay">
      {rows.map((r, i) => (
        <div className="cx-pay-row" key={i}>
          <div className="chips">
            {accepted.map((m) => (
              <button key={m} type="button" className={r.method === m ? 'on' : ''} onClick={() => setRow(i, { method: m })}>
                {METHOD[m].label}
              </button>
            ))}
          </div>
          <MoneyInput value={r.amount} onChange={(v) => setRow(i, { amount: v })} />
          {rows.length > 1 && (
            <button className="pn-icon-btn" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remover forma">
              <X size={18} />
            </button>
          )}
        </div>
      ))}
      <button
        className="pn-btn outline sm"
        onClick={() =>
          setRows([...rows, { method: accepted.find((m) => m !== rows[rows.length - 1].method) ?? accepted[0], amount: fromCents(Math.max(0, diff)) }])
        }
      >
        <Plus size={16} /> Dividir pagamento
      </button>
      {diff !== 0 && <p className="cx-warn">{diff > 0 ? `Faltam ${brl(diff)}` : `Passou ${brl(-diff)} do total`}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- modais

function SaleModal({ order, onClose, onDone }: { order?: AppOrder; onClose: () => void; onDone: () => void }) {
  const [products, setProducts] = useState<Product[] | null>(null);
  // Cobrando um pedido do app: já vem com os produtos do pedido.
  const [cart, setCart] = useState<Record<number, number>>(() =>
    Object.fromEntries((order?.items ?? []).map((i) => [i.productId, i.qty])),
  );
  const [discount, setDiscount] = useState('0,00');
  const [pay, setPay] = useState<PayRow[]>([{ method: useAcceptedMethods()[0], amount: '0,00' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Product[]>('/panel/cash/products', { auth: 'staff' })
      .then(setProducts)
      .catch((e) => setError((e as Error).message));
  }, []);

  const lines = (products ?? []).filter((p) => cart[p.id]).map((p) => ({ p, qty: cart[p.id] }));
  const subtotal = lines.reduce((s, l) => s + l.p.priceCents * l.qty, 0);
  const total = Math.max(0, subtotal - toCents(discount));

  // Com uma forma só, o valor acompanha o total.
  useEffect(() => {
    setPay((rows) => (rows.length === 1 ? [{ ...rows[0], amount: fromCents(total) }] : rows));
  }, [total]);

  const setQty = (p: Product, qty: number) => {
    const q = Math.max(0, Math.min(qty, p.stockQty));
    setCart(({ [p.id]: _, ...rest }) => (q ? { ...rest, [p.id]: q } : rest));
  };
  const paid = pay.reduce((s, r) => s + toCents(r.amount), 0);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await api('/panel/cash/sales', {
        method: 'POST',
        auth: 'staff',
        body: {
          items: lines.map((l) => ({ productId: l.p.id, qty: l.qty })),
          discountCents: toCents(discount),
          payments: pay.filter((r) => toCents(r.amount) > 0).map((r) => ({ method: r.method, amountCents: toCents(r.amount) })),
          ...(order ? { orderId: order.id } : {}),
        },
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={order ? `Cobrar pedido #${order.id} · ${order.customer.name}` : 'Venda avulsa'} onClose={onClose}>
      <div className="cx-sale">
        {error && <div className="pn-error">{error}</div>}
        {!products ? (
          <p className="cx-empty">Carregando produtos…</p>
        ) : products.length === 0 ? (
          <p className="cx-empty">Nenhum produto ativo. Cadastre em Serviços e Produtos.</p>
        ) : (
          <div className="cx-products">
            {products.map((p) => {
              const qty = cart[p.id] ?? 0;
              const out = p.stockQty === 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`cx-product ${qty ? 'on' : ''}`}
                  disabled={out}
                  onClick={() => setQty(p, qty + 1)}
                >
                  <span className="cx-product-thumb">{p.imageUrl ? <img src={p.imageUrl} alt="" /> : <Package size={22} />}</span>
                  <strong>{p.name}</strong>
                  <span className="cx-product-price">{brl(p.priceCents)}</span>
                  <small className={p.stockQty <= 3 ? 'low' : ''}>{out ? 'Sem estoque' : `${p.stockQty} em estoque`}</small>
                  {qty > 0 && <span className="cx-product-qty">{qty}</span>}
                </button>
              );
            })}
          </div>
        )}

        {lines.length > 0 && (
          <div className="cx-cart">
            {lines.map(({ p, qty }) => (
              <div className="cx-cart-row" key={p.id}>
                <span className="grow">{p.name}</span>
                <div className="cx-stepper">
                  <button onClick={() => setQty(p, qty - 1)} aria-label="Menos">
                    {qty === 1 ? <Trash2 size={14} /> : <Minus size={14} />}
                  </button>
                  <span>{qty}</span>
                  <button onClick={() => setQty(p, qty + 1)} disabled={qty >= p.stockQty} aria-label="Mais">
                    <Plus size={14} />
                  </button>
                </div>
                <strong>{brl(p.priceCents * qty)}</strong>
              </div>
            ))}
            <div className="cx-cart-row">
              <span className="grow">Desconto</span>
              <MoneyInput value={discount} onChange={setDiscount} />
            </div>
            <div className="cx-cart-total">
              <span>Total</span>
              <strong>{brl(total)}</strong>
            </div>
            <h3 className="cx-sub">Pagamento</h3>
            <PaymentRows total={total} rows={pay} setRows={setPay} />
          </div>
        )}
      </div>
      <div className="pn-modal-foot">
        <button className="pn-btn outline" onClick={onClose}>
          Cancelar
        </button>
        <button className="pn-btn ok" disabled={busy || !lines.length || paid !== total || total <= 0} onClick={confirm}>
          Confirmar venda
        </button>
      </div>
    </Modal>
  );
}

function MovementModal({ cashCents, onClose, onDone }: { cashCents: number; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<'withdrawal' | 'deposit'>('withdrawal');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const value = toCents(amount);
  const tooMuch = type === 'withdrawal' && value > cashCents;

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api('/panel/cash/movements', { method: 'POST', auth: 'staff', body: { type, amountCents: value, reason } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Sangria / Suprimento" onClose={onClose}>
      {error && <div className="pn-error">{error}</div>}
      <div className="cx-type">
        <button className={type === 'withdrawal' ? 'on out' : ''} onClick={() => setType('withdrawal')}>
          <ArrowUpCircle size={22} />
          <strong>Sangria</strong>
          <small>Tirar dinheiro da gaveta</small>
        </button>
        <button className={type === 'deposit' ? 'on in' : ''} onClick={() => setType('deposit')}>
          <ArrowDownCircle size={22} />
          <strong>Suprimento</strong>
          <small>Colocar dinheiro (troco)</small>
        </button>
      </div>
      <div className="form-2">
        <label className="pn-field">
          <span>Valor</span>
          <MoneyInput value={amount} onChange={setAmount} autoFocus />
        </label>
        <div className="pn-field">
          <span>Dinheiro na gaveta agora</span>
          <div className="cx-readonly">{brl(cashCents)}</div>
        </div>
      </div>
      <label className="pn-field">
        <span>Motivo</span>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={120}
          placeholder={type === 'withdrawal' ? 'Ex.: pagamento do fornecedor' : 'Ex.: troco extra'}
        />
      </label>
      {tooMuch && <p className="cx-warn">Não há esse valor em dinheiro no caixa.</p>}
      <div className="pn-modal-foot">
        <button className="pn-btn outline" onClick={onClose}>
          Cancelar
        </button>
        <button className="pn-btn" disabled={busy || value <= 0 || reason.trim().length < 2 || tooMuch} onClick={save}>
          Registrar {type === 'withdrawal' ? 'sangria' : 'suprimento'}
        </button>
      </div>
    </Modal>
  );
}

function CloseModal({ s, onClose, onDone }: { s: Session; onClose: () => void; onDone: () => void }) {
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const diff = counted.trim() ? toCents(counted) - s.expectedCashCents : null;
  const others = PAY_METHODS.filter((m) => m !== 'cash').concat(s.byMethod.pix_auto ? ['pix_auto'] : []);

  async function close() {
    setBusy(true);
    setError('');
    try {
      await api('/panel/cash/close', { method: 'POST', auth: 'staff', body: { countedCents: toCents(counted), notes } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Fechar caixa" onClose={onClose}>
      {error && <div className="pn-error">{error}</div>}
      <div className="cx-expected">
        <span>Esperado em dinheiro</span>
        <strong>{brl(s.expectedCashCents)}</strong>
        <small>
          troco {brl(s.openingCents)} + entradas {brl(s.byMethod.cash)}
          {s.depositsCents > 0 && ` + suprimentos ${brl(s.depositsCents)}`} − sangrias {brl(s.withdrawalsCents)}
        </small>
      </div>
      <label className="pn-field">
        <span>Contado na gaveta</span>
        <MoneyInput value={counted} onChange={setCounted} autoFocus />
      </label>
      {diff !== null && (
        <div className={`cx-diff-box ${diff < 0 ? 'neg' : diff > 0 ? 'pos' : 'zero'}`}>
          {diff === 0 ? 'O caixa bateu certinho.' : `Diferença: ${signed(diff)} ${diff < 0 ? '(faltando)' : '(sobrando)'}`}
        </div>
      )}
      <div className="cx-others">
        <span>Outras formas (só para conferência)</span>
        {others.map((m) => (
          <div key={m}>
            <span className="cx-method" style={{ color: METHOD[m].color }}>
              {METHOD[m].icon} {METHOD[m].label}
            </span>
            <strong>{brl(s.byMethod[m])}</strong>
          </div>
        ))}
        <div className="cx-others-total">
          <span>Total recebido</span>
          <strong>{brl(s.totalCents)}</strong>
        </div>
      </div>
      <label className="pn-field">
        <span>Observações</span>
        <textarea className="cx-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} placeholder="Opcional" />
      </label>
      <div className="pn-modal-foot">
        <button className="pn-btn outline" onClick={onClose}>
          Voltar
        </button>
        <button className="pn-btn danger" disabled={busy || !counted.trim()} onClick={close}>
          Confirmar fechamento
        </button>
      </div>
    </Modal>
  );
}
