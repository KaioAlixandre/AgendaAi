import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, brl, getToken, setToken } from '../lib/api';
import { useShopEvents } from '../lib/socket';
import type { Service } from '../lib/types';
import ShopHeader from '../components/ShopHeader';
import ServicePicker from '../components/ServicePicker';
import { statusLabel } from './ShopPage';

interface PanelEntry {
  id: number;
  name: string;
  phone: string | null;
  status: string;
  source: 'app' | 'manual';
  position: number | null;
  waitMin: number | null;
  staff: { id: number; name: string } | null;
  joinedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMin: number;
  totalCents: number;
  items: { name: string; priceCents: number; qty: number }[];
}

interface PanelData {
  shop: { name: string; slug: string; queueOpen: boolean; primaryColor: string };
  failedMessagesToday: number;
  active: PanelEntry[];
  finished: PanelEntry[];
  newcomerWaitMin: number;
}

interface Me {
  staff: { id: number; name: string; role: 'owner' | 'barber' };
}

const hhmm = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';

export default function PanelPage() {
  const navigate = useNavigate();
  const [me, setMe] = useState<Me | null>(null);
  const [data, setData] = useState<PanelData | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState<PanelEntry | null>(null);
  const [manualOpen, setManualOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<PanelData>('/panel/queue', { auth: 'staff' }));
    } catch (e) {
      if (!getToken('staff')) navigate('/painel/login');
      else setError((e as Error).message);
    }
  }, [navigate]);

  useEffect(() => {
    if (!getToken('staff')) return navigate('/painel/login');
    api<Me>('/panel/me', { auth: 'staff' }).then(setMe).catch(() => navigate('/painel/login'));
    api<Service[]>('/panel/services', { auth: 'staff' }).then(setServices).catch(() => {});
    load();
  }, [load, navigate]);

  useShopEvents(data?.shop.slug, () => load());

  async function run(fn: () => Promise<unknown>) {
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
  }

  if (!data || !me) return <div className="page center muted"><p>Carregando…</p></div>;

  const { shop, active, finished } = data;
  const mine = active.find((e) => e.staff?.id === me.staff.id && e.status !== 'waiting');
  const done = finished.filter((e) => e.status === 'done');
  const dayTotal = done.reduce((s, e) => s + e.totalCents, 0);

  return (
    <div className="page wide">
      <ShopHeader
        name={shop.name}
        color={shop.primaryColor}
        right={
          <>
            <span className="muted">{me.staff.name}</span>
            {me.staff.role === 'owner' && <Link className="btn ghost sm" to="/painel/config">⚙ Configurações</Link>}
            <button
              className="btn ghost sm"
              onClick={() => {
                setToken('staff', null);
                navigate('/painel/login');
              }}
            >
              Sair
            </button>
          </>
        }
      />

      <div className="toolbar">
        <button className="btn ok" disabled={busy || !!mine} onClick={() => run(() => api('/panel/queue/next', { method: 'POST', auth: 'staff' }))}>
          📣 Chamar próximo
        </button>
        <button className="btn ghost" onClick={() => setManualOpen(true)}>＋ Encaixe</button>
        <button
          className={`btn ${shop.queueOpen ? 'ghost' : ''}`}
          disabled={busy}
          onClick={() =>
            run(() => api('/panel/shop/queue-open', { method: 'PATCH', body: { open: !shop.queueOpen }, auth: 'staff' }))
          }
        >
          {shop.queueOpen ? '⏸ Pausar fila' : '▶ Abrir fila'}
        </button>
        <div className="spacer" />
        <span className={`badge ${shop.queueOpen ? 'open' : 'closed'}`}>{shop.queueOpen ? 'Fila aberta' : 'Fila pausada'}</span>
        <a className="btn ghost sm" href={`/tv/${shop.slug}`} target="_blank" rel="noreferrer">Modo TV</a>
        <Link className="btn ghost sm" to={`/b/${shop.slug}`} target="_blank">Página do cliente</Link>
      </div>

      {error && <div className="error">{error}</div>}
      {data.failedMessagesToday > 0 && (
        <div className="warn-box" style={{ marginBottom: 14 }}>
          ⚠ {data.failedMessagesToday} mensagem(ns) de WhatsApp falharam nas últimas 24h — alguns clientes podem não ter
          sido avisados.{' '}
          {me.staff.role === 'owner' ? <Link to="/painel/config">Ver detalhes</Link> : 'Avise o dono da barbearia.'}
        </div>
      )}

      <div className="panel-grid">
        <div>
          <div className="card">
            <h2>Fila de hoje ({active.filter((e) => e.status === 'waiting').length} aguardando • próximo a entrar espera ~{data.newcomerWaitMin} min)</h2>
            {active.length === 0 && <p className="muted">Ninguém na fila.</p>}
            <ul className="list">
              {active.map((e) => (
                <li key={e.id} style={e.id === mine?.id ? { background: '#fffbeb', margin: '0 -16px', padding: '12px 16px' } : undefined}>
                  <div className="pos">{e.position ?? '•'}</div>
                  <div className="grow">
                    <strong>{e.name}</strong> {e.source === 'manual' && <span className="muted">(encaixe)</span>}
                    <small>
                      {e.items.map((i) => i.name).join(' + ')} • {brl(e.totalCents)} • {e.durationMin} min
                      {e.status === 'waiting' && ` • espera ~${e.waitMin} min`}
                      {e.staff && e.status !== 'waiting' && ` • ${e.staff.name}`}
                      {e.startedAt && ` • desde ${hhmm(e.startedAt)}`}
                    </small>
                  </div>
                  <span className={`badge ${e.status}`}>{statusLabel(e.status)}</span>
                  <div className="btn-row">
                    {e.status === 'called' && (
                      <button className="btn sm" disabled={busy} onClick={() => run(() => api(`/panel/queue/${e.id}/start`, { method: 'POST', auth: 'staff' }))}>
                        Iniciar
                      </button>
                    )}
                    {e.status === 'in_service' && (
                      <button className="btn sm ok" disabled={busy} onClick={() => setFinishing(e)}>Finalizar</button>
                    )}
                    {(e.status === 'waiting' || e.status === 'called') && (
                      <button
                        className="btn sm ghost"
                        disabled={busy}
                        onClick={() => {
                          if (confirm(`Marcar ${e.name} como não compareceu? Ele sai da fila.`)) {
                            run(() => api(`/panel/queue/${e.id}/no-show`, { method: 'POST', auth: 'staff' }));
                          }
                        }}
                      >
                        Pular
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div>
          <div className="stats" style={{ marginBottom: 14 }}>
            <div className="stat"><div className="label">Atendidos hoje</div><div className="value">{done.length}</div></div>
            <div className="stat"><div className="label">Faturado hoje</div><div className="value" style={{ fontSize: '1.4rem' }}>{brl(dayTotal)}</div></div>
          </div>
          <div className="card">
            <h2>Encerrados hoje</h2>
            {finished.length === 0 && <p className="muted">Nada ainda.</p>}
            <ul className="list">
              {finished.map((e) => (
                <li key={e.id}>
                  <div className="grow">
                    {e.name}
                    <small>{e.items.map((i) => i.name).join(' + ')}{e.staff && ` • ${e.staff.name}`} {hhmm(e.finishedAt)}</small>
                  </div>
                  {e.status === 'done' && <span>{brl(e.totalCents)}</span>}
                  <span className={`badge ${e.status}`}>{statusLabel(e.status)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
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
      {manualOpen && (
        <ManualModal
          services={services}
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

const METHODS = [
  { value: 'pix_manual', label: 'Pix' },
  { value: 'cash', label: 'Dinheiro' },
  { value: 'debit', label: 'Débito' },
  { value: 'credit', label: 'Crédito' },
];

const toCents = (v: string) => Math.round(parseFloat(v.replace(',', '.') || '0') * 100);
const fromCents = (c: number) => (c / 100).toFixed(2).replace('.', ',');

function FinishModal({ entry, onClose, onDone }: { entry: PanelEntry; onClose: () => void; onDone: () => void }) {
  const [discount, setDiscount] = useState('0,00');
  const total = Math.max(0, entry.totalCents - toCents(discount));
  const [rows, setRows] = useState([{ method: 'pix_manual', amount: fromCents(entry.totalCents) }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const paid = rows.reduce((s, r) => s + toCents(r.amount), 0);
  const diff = total - paid;

  function setRow(i: number, patch: Partial<(typeof rows)[number]>) {
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  // Ao mudar o desconto com uma forma só, ajusta o valor automaticamente.
  function changeDiscount(v: string) {
    setDiscount(v);
    if (rows.length === 1) setRows([{ ...rows[0], amount: fromCents(Math.max(0, entry.totalCents - toCents(v))) }]);
  }

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await api(`/panel/queue/${entry.id}/finish`, {
        method: 'POST',
        auth: 'staff',
        body: {
          discountCents: toCents(discount),
          payments: rows.filter((r) => toCents(r.amount) > 0).map((r) => ({ method: r.method, amountCents: toCents(r.amount) })),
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
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Finalizar • {entry.name}</h2>
        {entry.items.map((i, k) => (
          <div className="totals" key={k}><span>{i.name}</span><span>{brl(i.priceCents * i.qty)}</span></div>
        ))}
        <label className="field" style={{ marginTop: 8 }}>
          <span>Desconto (R$)</span>
          <input value={discount} onChange={(e) => changeDiscount(e.target.value)} inputMode="decimal" />
        </label>
        <div className="totals big"><span>Total</span><span>{brl(total)}</span></div>

        <h2 style={{ marginTop: 14 }}>Pagamento</h2>
        {rows.map((r, i) => (
          <div className="pay-row" key={i}>
            <select value={r.method} onChange={(e) => setRow(i, { method: e.target.value })}>
              {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
            <input value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} inputMode="decimal" />
            <button className="btn ghost sm" disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <button
          className="btn ghost sm"
          onClick={() => setRows([...rows, { method: 'cash', amount: fromCents(Math.max(0, diff)) }])}
        >
          ＋ Dividir pagamento
        </button>
        {diff !== 0 && (
          <p style={{ color: 'var(--danger)' }}>
            {diff > 0 ? `Faltam ${brl(diff)}` : `Passou ${brl(-diff)} do total`}
          </p>
        )}
        {error && <div className="error" style={{ marginTop: 12 }}>{error}</div>}
        <div className="btn-row" style={{ marginTop: 14 }}>
          <button className="btn ok" disabled={busy || diff !== 0} onClick={confirm}>Confirmar pagamento</button>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

function ManualModal({ services, onClose, onDone }: { services: Service[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api('/panel/queue/manual', { method: 'POST', auth: 'staff', body: { name, phone, serviceIds: selected } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Encaixe manual</h2>
        {error && <div className="error">{error}</div>}
        <label className="field"><span>Nome</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">
          <span>WhatsApp (opcional, para receber avisos)</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </label>
        <ServicePicker services={services} selected={selected} onChange={setSelected} />
        <div className="btn-row">
          <button className="btn" disabled={busy || !name.trim() || !selected.length} onClick={save}>Adicionar à fila</button>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}
