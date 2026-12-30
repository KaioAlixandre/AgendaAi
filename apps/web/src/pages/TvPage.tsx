import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useShopEvents } from '../lib/socket';
import type { PublicQueue, PublicShop } from '../lib/types';

export default function TvPage() {
  const { slug } = useParams();
  const [data, setData] = useState<PublicShop | null>(null);

  const load = () =>
    api<PublicShop>(`/shops/${slug}`).then((d) => {
      setData(d);
      document.documentElement.style.setProperty('--primary', d.shop.primaryColor);
    });

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useShopEvents(slug, (queue: PublicQueue) => setData((d) => (d ? { ...d, queue } : d)), () => load().catch(() => {}));

  if (!data) return <div className="tv">Carregando…</div>;
  const { shop, queue } = data;
  const now = queue.entries.filter((e) => e.status === 'called' || e.status === 'in_service');
  const processing = queue.entries.filter((e) => e.status === 'processing');
  const waiting = queue.entries.filter((e) => e.status === 'waiting');

  return (
    <div className="tv">
      <h1>
        {shop.logoUrl && <img src={shop.logoUrl} alt="" style={{ height: '6vh', borderRadius: 8 }} />}
        {shop.name}
        <span style={{ marginLeft: 'auto', fontSize: '1.8vw', color: queue.open ? '#86efac' : '#fca5a5' }}>
          {queue.open
            ? `Fila aberta • espera ~${queue.newcomerWaitMin} min`
            : queue.paused
              ? `Fila pausada${queue.pauseReason ? ` • ${queue.pauseReason}` : ''}`
              : 'Fila fechada'}
        </span>
      </h1>
      <div className="cols">
        <div>
          <h2>Atendendo agora</h2>
          {now.length === 0 && <p style={{ color: '#78716c' }}>—</p>}
          {now.map((e) => (
            <div className="now" key={e.id}>
              {e.name}
              <small>{e.status === 'called' ? `Chamado • ${e.staffName ?? ''}` : `Em atendimento • ${e.staffName ?? ''}`}</small>
            </div>
          ))}
          {processing.length > 0 && (
            <>
              <h2 style={{ marginTop: '4vh' }}>Produto agindo</h2>
              {processing.map((e) => (
                <div className="row" key={e.id}>
                  <span>{e.name}</span>
                  <span style={{ color: '#a8a29e' }}>{e.staffName}</span>
                </div>
              ))}
            </>
          )}
        </div>
        <div>
          <h2>Próximos</h2>
          {waiting.length === 0 && <p style={{ color: '#78716c' }}>Ninguém aguardando</p>}
          {waiting.slice(0, 8).map((e) => (
            <div className="row" key={e.id}>
              <span>{e.position}º &nbsp; {e.name}</span>
              <span style={{ color: '#a8a29e' }}>{e.position === 1 ? 'Próximo' : `~${e.waitMin} min`}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
