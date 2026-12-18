import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, getToken } from '../lib/api';

interface Settings {
  notifyPositions: number;
  notifyMinutes: number;
  sendapiUrl: string;
  sendapiInstance: string;
  sendapiTokenSet: boolean;
  testPhone: string;
  provider: 'console' | 'sendapi';
}

interface Template {
  type: string;
  label: string;
  vars: string[];
  body: string;
  isCustom: boolean;
  preview: string;
}

interface Notification {
  id: number;
  label: string;
  phone: string;
  body: string;
  status: 'pending' | 'sent' | 'failed';
  providerStatus: string | null;
  attempts: number;
  lastError: string | null;
  createdAt: string;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Na fila',
  sent: 'Enviada',
  failed: 'Falhou',
};

/** Mostra mensagem de sucesso/erro de cada bloco. */
function useFeedback() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (fn: () => Promise<string | void>) => {
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ ok: true, text });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  const view: ReactNode = msg ? (
    <div className={msg.ok ? 'success' : 'error'} style={{ marginTop: 10 }}>{msg.text}</div>
  ) : null;
  return { run, view };
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const [s, setS] = useState<Settings | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!getToken('staff')) return navigate('/painel/login');
    api<Settings>('/panel/settings', { auth: 'staff' })
      .then(setS)
      .catch((e) => setError((e as Error).message));
  }, [navigate]);

  return (
    <div className="page wide">
      <div className="header">
        <Link to="/painel" className="btn ghost sm">← Painel</Link>
        <h1>Configurações</h1>
      </div>
      {error && <div className="error">{error}</div>}
      {s && (
        <div className="panel-grid">
          <div>
            <WhatsAppCard s={s} onSaved={(patch) => setS({ ...s, ...patch })} />
            <NotifyCard s={s} />
            <TemplatesCard />
          </div>
          <div>
            <MessagesCard />
          </div>
        </div>
      )}
    </div>
  );
}

function WhatsAppCard({ s, onSaved }: { s: Settings; onSaved: (p: Partial<Settings>) => void }) {
  const [url, setUrl] = useState(s.sendapiUrl);
  const [instance, setInstance] = useState(s.sendapiInstance);
  const [token, setToken] = useState('');
  const [phone, setPhone] = useState(s.testPhone);
  const save = useFeedback();
  const test = useFeedback();

  return (
    <div className="card">
      <h2>WhatsApp (send-api)</h2>
      {s.provider === 'console' && (
        <p className="warn-box">
          O servidor está em modo de desenvolvimento (<code>MESSAGE_PROVIDER=console</code>): as mensagens só aparecem no
          terminal da API. Troque para <code>sendapi</code> no .env para enviar de verdade.
        </p>
      )}
      <label className="field">
        <span>URL da send-api</span>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.seudominio.com.br" />
      </label>
      <label className="field">
        <span>ID da instância</span>
        <input value={instance} onChange={(e) => setInstance(e.target.value)} />
      </label>
      <label className="field">
        <span>Token da instância (Client-Token) {s.sendapiTokenSet && '• já configurado, deixe vazio para manter'}</span>
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
      </label>
      <button
        className="btn"
        onClick={() =>
          save.run(async () => {
            await api('/panel/settings/whatsapp', {
              method: 'PUT',
              auth: 'staff',
              body: { sendapiUrl: url, sendapiInstance: instance, sendapiToken: token },
            });
            setToken('');
            onSaved({ sendapiUrl: url, sendapiInstance: instance, sendapiTokenSet: true });
            return 'Salvo.';
          })
        }
      >
        Salvar
      </button>
      {save.view}

      <hr />
      <label className="field">
        <span>Enviar mensagem de teste para</span>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
      </label>
      <button
        className="btn ghost"
        onClick={() =>
          test.run(async () => {
            const r = await api<{ provider: string }>('/panel/settings/whatsapp/test', {
              method: 'POST',
              auth: 'staff',
              body: { phone },
            });
            return r.provider === 'console'
              ? 'Modo console: a mensagem apareceu só no terminal da API.'
              : 'A send-api aceitou a mensagem. Confira no WhatsApp.';
          })
        }
      >
        Enviar teste
      </button>
      {test.view}
    </div>
  );
}

function NotifyCard({ s }: { s: Settings }) {
  const [positions, setPositions] = useState(String(s.notifyPositions));
  const [minutes, setMinutes] = useState(String(s.notifyMinutes));
  const fb = useFeedback();
  return (
    <div className="card">
      <h2>Aviso "sua vez está chegando"</h2>
      <p className="muted" style={{ marginTop: 0 }}>Dispara no que acontecer primeiro.</p>
      <div className="stats">
        <label className="field">
          <span>Faltando N clientes</span>
          <input type="number" min={0} value={positions} onChange={(e) => setPositions(e.target.value)} />
        </label>
        <label className="field">
          <span>Ou faltando X minutos</span>
          <input type="number" min={0} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </label>
      </div>
      <button
        className="btn"
        onClick={() =>
          fb.run(async () => {
            await api('/panel/settings/notify', {
              method: 'PUT',
              auth: 'staff',
              body: { notifyPositions: Number(positions), notifyMinutes: Number(minutes) },
            });
            return 'Salvo.';
          })
        }
      >
        Salvar
      </button>
      {fb.view}
    </div>
  );
}

function TemplatesCard() {
  const [list, setList] = useState<Template[]>([]);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const fb = useFeedback();

  const load = useCallback(async () => {
    const t = await api<Template[]>('/panel/templates', { auth: 'staff' });
    setList(t);
    setEdit(Object.fromEntries(t.map((x) => [x.type, x.body])));
  }, []);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  async function save(type: string, body: string) {
    await fb.run(async () => {
      await api(`/panel/templates/${type}`, { method: 'PUT', auth: 'staff', body: { body } });
      await load();
      return 'Mensagem salva.';
    });
  }

  return (
    <div className="card">
      <h2>Mensagens automáticas</h2>
      {fb.view}
      {list.map((t) => (
        <div key={t.type} className="template">
          <div className="template-head">
            <strong>{t.label}</strong>
            {t.isCustom && <span className="badge called">personalizada</span>}
          </div>
          <textarea rows={4} value={edit[t.type] ?? ''} onChange={(e) => setEdit({ ...edit, [t.type]: e.target.value })} />
          <small className="muted">Variáveis: {t.vars.map((v) => `{${v}}`).join(' ')}</small>
          <details>
            <summary className="muted">Exemplo</summary>
            <pre className="preview">{t.preview}</pre>
          </details>
          <div className="btn-row">
            <button className="btn sm" disabled={edit[t.type] === t.body} onClick={() => save(t.type, edit[t.type])}>
              Salvar
            </button>
            {t.isCustom && (
              <button className="btn sm ghost" onClick={() => save(t.type, '')}>Voltar ao padrão</button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function MessagesCard() {
  const [filter, setFilter] = useState<'all' | 'failed'>('all');
  const [list, setList] = useState<Notification[]>([]);
  const fb = useFeedback();

  const load = useCallback(async () => {
    setList(await api<Notification[]>(`/panel/notifications?status=${filter}`, { auth: 'staff' }));
  }, [filter]);

  useEffect(() => {
    load().catch(() => {});
    const t = setInterval(() => load().catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div className="card">
      <h2>Mensagens enviadas</h2>
      <div className="tabs">
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Todas</button>
        <button className={filter === 'failed' ? 'on' : ''} onClick={() => setFilter('failed')}>Com falha</button>
      </div>
      {fb.view}
      {list.length === 0 && <p className="muted">Nenhuma mensagem.</p>}
      <ul className="list">
        {list.map((n) => (
          <li key={n.id} style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <strong>{n.label}</strong> <span className="muted">→ {n.phone}</span>
              <small title={n.body}>{n.body}</small>
              {n.lastError && <small style={{ color: 'var(--danger)', whiteSpace: 'normal' }}>{n.lastError}</small>}
              <small>
                {new Date(n.createdAt).toLocaleString('pt-BR')}
                {n.providerStatus && ` • send-api: ${n.providerStatus}`}
                {n.attempts > 1 && ` • ${n.attempts} tentativas`}
              </small>
            </div>
            <span className={`badge ${n.status === 'sent' ? 'done' : n.status === 'failed' ? 'no_show' : 'waiting'}`}>
              {STATUS_LABEL[n.status]}
            </span>
            {n.status === 'failed' && (
              <button
                className="btn sm ghost"
                onClick={() =>
                  fb.run(async () => {
                    await api(`/panel/notifications/${n.id}/retry`, { method: 'POST', auth: 'staff' });
                    await load();
                  })
                }
              >
                Reenviar
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
