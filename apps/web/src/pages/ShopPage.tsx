import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, brl, getToken, ord, setToken } from '../lib/api';
import { useShopEvents } from '../lib/socket';
import type { MyEntry, PublicQueue, PublicShop } from '../lib/types';
import ShopHeader from '../components/ShopHeader';
import ServicePicker from '../components/ServicePicker';

export default function ShopPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<PublicShop | null>(null);
  const [me, setMe] = useState<MyEntry | null>(null);
  const [logged, setLogged] = useState(!!getToken('customer'));
  const [selected, setSelected] = useState<number[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);

  const loadMe = useCallback(async () => {
    if (!getToken('customer')) return setMe(null);
    try {
      const r = await api<{ entry: MyEntry | null }>(`/shops/${slug}/queue/me`, { auth: 'customer' });
      setMe(r.entry);
    } catch {
      setLogged(!!getToken('customer'));
    }
  }, [slug]);

  useEffect(() => {
    api<PublicShop>(`/shops/${slug}`)
      .then(setData)
      .catch(() => setNotFound(true));
    loadMe();
  }, [slug, loadMe]);

  useShopEvents(slug, (queue: PublicQueue) => {
    setData((d) => (d ? { ...d, queue } : d));
    loadMe();
  });

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const join = () =>
    run(async () => {
      if (!getToken('customer')) return navigate(`/b/${slug}/entrar`);
      const r = await api<{ entry: MyEntry }>(`/shops/${slug}/queue`, {
        method: 'POST',
        body: { serviceIds: selected },
        auth: 'customer',
      });
      setMe(r.entry);
      setSelected([]);
    });

  const saveServices = () =>
    run(async () => {
      const r = await api<{ entry: MyEntry }>(`/shops/${slug}/queue/me`, {
        method: 'PUT',
        body: { serviceIds: selected },
        auth: 'customer',
      });
      setMe(r.entry);
      setEditing(false);
    });

  const leave = () =>
    run(async () => {
      if (!confirm('Sair da fila? Você perde sua posição.')) return;
      await api(`/shops/${slug}/queue/me`, { method: 'DELETE', auth: 'customer' });
      setMe(null);
    });

  const logout = () => {
    setToken('customer', null);
    setLogged(false);
    setMe(null);
  };

  if (notFound) return <div className="page center"><p>Barbearia não encontrada.</p></div>;
  if (!data) return <div className="page center muted"><p>Carregando…</p></div>;

  const { shop, services, queue } = data;
  const total = services.filter((s) => selected.includes(s.id)).reduce((a, s) => a + s.priceCents, 0);

  return (
    <div className="page">
      <ShopHeader
        name={shop.name}
        logoUrl={shop.logoUrl}
        color={shop.primaryColor}
        right={
          logged ? (
            <button className="btn ghost sm" onClick={logout}>Sair</button>
          ) : (
            <Link className="btn ghost sm" to={`/b/${slug}/entrar`}>Entrar</Link>
          )
        }
      />

      {error && <div className="error">{error}</div>}

      {me ? (
        <>
          <div className={`card position ${me.status === 'called' ? 'called' : ''}`}>
            {me.status === 'waiting' && (
              <>
                <div className="muted">Você é o</div>
                <div className="big">{ord(me.position ?? 0)}</div>
                <div className="muted" style={{ marginTop: 8 }}>
                  da fila • espera estimada <strong>~{me.waitMin} min</strong>
                </div>
                <p className="muted" style={{ fontSize: '.9rem' }}>
                  Pode sair à vontade. Avisamos no seu WhatsApp quando estiver perto da sua vez.
                </p>
              </>
            )}
            {me.status === 'called' && (
              <>
                <div className="big" style={{ fontSize: '2.4rem' }}>É a sua vez! ✂️</div>
                <p>{me.staffName ? `${me.staffName} está te chamando.` : 'Pode vir.'}</p>
              </>
            )}
            {me.status === 'in_service' && (
              <>
                <div className="big" style={{ fontSize: '2rem' }}>Em atendimento</div>
                <p className="muted">{me.staffName}</p>
              </>
            )}
          </div>

          <div className="card">
            <h2>Seus serviços</h2>
            {editing ? (
              <>
                <ServicePicker services={services} selected={selected} onChange={setSelected} />
                <div className="btn-row">
                  <button className="btn" disabled={busy || !selected.length} onClick={saveServices}>Salvar</button>
                  <button className="btn ghost" onClick={() => setEditing(false)}>Cancelar</button>
                </div>
              </>
            ) : (
              <>
                <ul className="list">
                  {me.items.map((i) => (
                    <li key={i.refId}>
                      <div className="grow">{i.name}</div>
                      <span>{brl(i.priceCents)}</span>
                    </li>
                  ))}
                </ul>
                <div className="totals big"><span>Total</span><span>{brl(me.totalCents)}</span></div>
                {me.status === 'waiting' && (
                  <div className="btn-row" style={{ marginTop: 12 }}>
                    <button
                      className="btn ghost"
                      onClick={() => {
                        setSelected(me.items.map((i) => i.refId));
                        setEditing(true);
                      }}
                    >
                      Trocar serviços
                    </button>
                    <button className="btn danger" disabled={busy} onClick={leave}>Sair da fila</button>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        <>
          <div style={{ marginBottom: 12 }}>
            <span className={`badge ${queue.open ? 'open' : 'closed'}`}>
              {queue.open ? 'Fila aberta' : 'Fila fechada'}
            </span>
          </div>
          <div className="stats" style={{ marginBottom: 14 }}>
            <div className="stat">
              <div className="label">Na sua frente</div>
              <div className="value">{queue.waitingCount}</div>
            </div>
            <div className="stat">
              <div className="label">Espera estimada</div>
              <div className="value">~{queue.newcomerWaitMin}<small style={{ fontSize: '1rem' }}> min</small></div>
            </div>
          </div>

          {queue.open ? (
            <div className="card">
              <h2>Escolha os serviços</h2>
              <ServicePicker services={services} selected={selected} onChange={setSelected} />
              <button className="btn block" disabled={busy || !selected.length} onClick={join}>
                {logged ? 'Entrar na fila' : 'Entrar e pegar meu lugar'}
                {total > 0 && ` • ${brl(total)}`}
              </button>
            </div>
          ) : (
            <div className="card center muted">A fila está fechada agora. Volte mais tarde!</div>
          )}
        </>
      )}

      {queue.entries.length > 0 && (
        <div className="card">
          <h2>Fila agora</h2>
          <ul className="list">
            {queue.entries.map((e) => (
              <li key={e.id} style={me?.id === e.id ? { fontWeight: 700 } : undefined}>
                <div className="pos">{e.position ?? '•'}</div>
                <div className="grow">
                  {e.name}
                  {me?.id === e.id && ' (você)'}
                </div>
                <span className={`badge ${e.status}`}>{statusLabel(e.status)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function statusLabel(s: string) {
  return (
    {
      waiting: 'Aguardando',
      called: 'Chamado',
      in_service: 'Atendendo',
      done: 'Finalizado',
      no_show: 'Não veio',
      cancelled: 'Saiu',
    } as Record<string, string>
  )[s] ?? s;
}
