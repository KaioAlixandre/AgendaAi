import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LogOut, Pencil, Phone, ShoppingBag, UserRound, X } from 'lucide-react';
import { api, brl, getToken } from '../lib/api';
import type { HistoryItem, MyOrder } from '../lib/types';
import { shopInitials } from './ShopNav';

interface Profile {
  name: string;
  phone: string;
}

/** 5511912345678 -> (11) 91234-5678 */
const formatPhone = (p: string) => p.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');

/** Pedidos de produtos esperando retirada (Início e Perfil). */
export function PendingOrders({ orders, busy, onCancel }: { orders: MyOrder[]; busy: boolean; onCancel: (o: MyOrder) => void }) {
  if (!orders.length) return null;
  return (
    <section className="sp-card sp-orders">
      <h3><ShoppingBag size={20} /> Seus pedidos para retirar</h3>
      {orders.map((o) => (
        <div key={o.id} className="sp-order">
          <div>
            <b>Pedido #{o.id}</b>
            <span>{o.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</span>
            <small>Aguardando retirada · pague na barbearia</small>
          </div>
          <strong>{brl(o.totalCents)}</strong>
          <button className="sp-icon-btn" aria-label={`Cancelar pedido ${o.id}`} title="Cancelar pedido" disabled={busy} onClick={() => onCancel(o)}>
            <X size={18} />
          </button>
        </div>
      ))}
    </section>
  );
}

function HistoryList({ items }: { items: HistoryItem[] }) {
  return (
    <ul className="sp-history">
      {items.map((h) => (
        <li key={h.key}>
          <div>
            <b>{h.items.join(', ')}</b>
            <small>
              {new Date(h.date).toLocaleDateString('pt-BR')}
              {h.type === 'order' ? ' · Pedido retirado' : h.staffName ? ` · com ${h.staffName}` : ''}
            </small>
          </div>
          <strong>{brl(h.totalCents)}</strong>
        </li>
      ))}
    </ul>
  );
}

/** Atendimentos já concluídos (aba Serviços). `refresh` muda quando um atendimento começa ou termina. */
export function DoneServices({ slug, refresh, onExpired }: { slug: string; refresh: number; onExpired: () => void }) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api<{ history: HistoryItem[] }>(`/shops/${slug}/history/me`, { auth: 'customer' })
      .then((r) => {
        if (!alive) return;
        setItems(r.history.filter((h) => h.type === 'visit'));
        setError('');
      })
      .catch((e) => {
        if (!alive) return;
        if (!getToken('customer')) onExpired();
        else setError((e as Error).message);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, refresh]);

  if (error) return <div className="sp-alert error" role="alert">{error}</div>;
  if (!items) return <p className="sp-empty">Carregando…</p>;
  if (!items.length) return <p className="sp-empty">Seus atendimentos concluídos vão aparecer aqui.</p>;
  return <div className="sp-card"><HistoryList items={items} /></div>;
}

/** Aba Perfil da página da barbearia: dados do cliente, histórico e sair. */
export default function CustomerProfile({
  slug,
  logged,
  customer: profile,
  onChange,
  onLogout,
  children,
}: {
  slug: string;
  logged: boolean;
  customer: Profile | null;
  onChange: (p: Profile) => void;
  onLogout: () => void;
  children?: ReactNode;
}) {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!logged) return;
    let alive = true;
    api<{ history: HistoryItem[] }>(`/shops/${slug}/history/me`, { auth: 'customer' })
      .then((h) => alive && setHistory(h.history))
      .catch((e) => {
        if (!alive) return;
        if (!getToken('customer')) onLogout(); // login vencido
        else setError((e as Error).message);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, logged]);

  if (!logged) {
    return (
      <section className="sp-card sp-guest sp-narrow">
        <div className="sp-avatar"><UserRound size={28} /></div>
        <h2>Entre para ver seu perfil</h2>
        <p>Seus dados e o histórico de atendimentos nesta barbearia ficam aqui.</p>
        <Link className="sp-btn" to={`/b/${slug}/entrar?aba=perfil`}>Entrar ou criar conta</Link>
      </section>
    );
  }
  if (!profile) return <p className="sp-empty">{error || 'Carregando…'}</p>;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onChange(await api<Profile>('/customer/me', { method: 'PUT', body: { name }, auth: 'customer' }));
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sp-profile sp-narrow">
      <section className="sp-card">
        <div className="sp-profile-head">
          <div className="sp-avatar">{shopInitials(profile.name)}</div>
          <h2>Olá, {profile.name.split(' ')[0]}!</h2>
          <p><Phone size={15} /> {formatPhone(profile.phone)}</p>
        </div>
        {editing ? (
          <form onSubmit={save}>
            {error && <div className="sp-alert error">{error}</div>}
            <label htmlFor="sp-name">Nome</label>
            <input id="sp-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" minLength={2} maxLength={80} required />
            <div className="sp-row">
              <button className="sp-btn" disabled={busy}>Salvar</button>
              <button type="button" className="sp-btn ghost" onClick={() => { setEditing(false); setError(''); }}>Cancelar</button>
            </div>
          </form>
        ) : (
          <div className="sp-row center">
            <button className="sp-btn ghost" onClick={() => { setName(profile.name); setEditing(true); }}>
              <Pencil size={17} /> Editar nome
            </button>
            <button className="sp-btn ghost" onClick={onLogout}>
              <LogOut size={17} /> Sair da conta
            </button>
          </div>
        )}
      </section>

      {children}

      <section className="sp-card">
        <h3>Seu histórico</h3>
        {history.length === 0 ? (
          <p className="sp-empty">Seus atendimentos e pedidos retirados vão aparecer aqui.</p>
        ) : (
          <HistoryList items={history} />
        )}
      </section>
    </div>
  );
}
