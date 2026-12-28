import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Check,
  Clock,
  Copy,
  KeyRound,
  MessageCircle,
  MessageSquareText,
  QrCode,
  RefreshCw,
  RotateCcw,
  Store,
  UserRound,
} from 'lucide-react';
import { api } from '../lib/api';
import PanelShell, { usePanelRefresh } from '../components/PanelShell';
import WhatsAppConnect from '../components/WhatsAppConnect';
import { CardHead, Switch, useFeedback } from '../components/CfgUi';
import { AddressCard, HoursCard, PaymentsCard, type Address, type Day } from '../components/OperationCards';
import type { PayMethod, PixKey, PixKeyType } from '../components/PanelShell';
import { ShopQrCard } from '../components/ShopQrCard';
import { ImagePicker } from './ServicesPage';

interface Settings {
  shop: { name: string; slug: string; logoUrl: string | null; primaryColor: string; queueOpen: boolean };
  address: Address;
  openingHours: Day[] | null;
  autoSchedule: boolean;
  schedule: { withinHours: boolean; label: string } | null;
  acceptedPayments: PayMethod[];
  publicUrl: string;
  pixKey: PixKey | null;
  mpConnected: boolean;
  staffName: string;
  notifyPositions: number;
  notifyMinutes: number;
  notifyMode: 'positions' | 'minutes';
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

type Tab = 'funcionamento' | 'conta' | 'whatsapp' | 'mensagens';

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'funcionamento', label: 'Funcionamento', icon: <Clock size={19} /> },
  { id: 'conta', label: 'Dados da conta', icon: <Store size={19} /> },
  { id: 'whatsapp', label: 'WhatsApp', icon: <MessageCircle size={19} /> },
  { id: 'mensagens', label: 'Mensagens', icon: <MessageSquareText size={19} /> },
];

const STATUS_LABEL: Record<string, string> = { pending: 'Na fila', sent: 'Enviada', failed: 'Falhou' };

export default function SettingsPage() {
  return (
    <PanelShell title="Configurações" subtitle="Funcionamento da fila, dados da barbearia e mensagens do WhatsApp." mobileTitle>
      {() => <SettingsContent />}
    </PanelShell>
  );
}

function SettingsContent() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get('aba')) ? params.get('aba') : 'funcionamento') as Tab;
  const [s, setS] = useState<Settings | null>(null);
  const [error, setError] = useState('');
  const activeTab = useRef<HTMLButtonElement>(null);
  // No celular as abas rolam para o lado: mantém a aba aberta visível.
  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);

  const load = useCallback(() => {
    api<Settings>('/panel/settings', { auth: 'staff' })
      .then(setS)
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="cfg">
      <nav className="cfg-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            ref={tab === t.id ? activeTab : undefined}
            className={tab === t.id ? 'on' : ''}
            onClick={() => setParams(t.id === 'funcionamento' ? {} : { aba: t.id }, { replace: true })}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {error && <div className="pn-error">{error}</div>}
      {!s ? (
        !error && <div className="pn-loading">Carregando…</div>
      ) : (
        <>
          {tab === 'funcionamento' && (
            <div className="cfg-grid">
              <div className="cfg-col">
                <StatusCard s={s} onChange={load} />
                <ShopQrCard name={s.shop.name} slug={s.shop.slug} color={s.shop.primaryColor} link={s.publicUrl} />
                <HoursCard hours={s.openingHours} onSaved={load} />
                <PaymentsCard accepted={s.acceptedPayments} />
              </div>
              <div className="cfg-col">
                <AddressCard address={s.address} onSaved={load} />
                <NotifyCard s={s} />
              </div>
            </div>
          )}
          {tab === 'conta' && (
            <div className="cfg-grid">
              <div className="cfg-col">
                <ShopCard s={s} onSaved={load} />
                <PixKeyCard s={s} onSaved={load} />
              </div>
              <PasswordCard name={s.staffName} />
            </div>
          )}
          {tab === 'whatsapp' && (
            <div className="cfg-grid">
              <div className="cfg-legacy">
                <WhatsAppConnect testPhone={s.testPhone} />
              </div>
              <SentCard />
            </div>
          )}
          {tab === 'mensagens' && <TemplatesCard />}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Funcionamento

/** Status da barbearia: aberta (clientes entram na fila) ou fechada. */
function StatusCard({ s, onChange }: { s: Settings; onChange: () => void }) {
  const [open, setOpen] = useState(s.shop.queueOpen);
  const [auto, setAuto] = useState(s.autoSchedule);
  // A tela recarrega as configurações (ex.: depois de salvar horários): acompanha o status novo.
  useEffect(() => setOpen(s.shop.queueOpen), [s.shop.queueOpen]);
  useEffect(() => setAuto(s.autoSchedule), [s.autoSchedule]);
  const fb = useFeedback();
  const link = `${window.location.origin}/b/${s.shop.slug}`;
  const sch = s.schedule;
  const autoOn = auto && !!sch;
  // Avisa quando o status não bate com o horário cadastrado.
  const off = sch && open !== sch.withinHours;
  const mismatch = off
    ? autoOn
      ? `${open ? 'Aberta' : 'Fechada'} à mão. O automático volta a valer no próximo horário de ${open ? 'fechar' : 'abrir'}.`
      : open
        ? 'Está aberta fora do horário cadastrado.'
        : 'Está fechada dentro do horário de funcionamento.'
    : null;
  return (
    <section className="pn-card cfg-card">
      <CardHead icon={<Store size={22} />} title="Status da barbearia" text="Aberta, os clientes entram na fila pelo link ou QR Code. Fechada, ninguém entra." />
      <div className={`status-box ${open ? 'on' : ''}`}>
        <div>
          <strong>{open ? 'Barbearia aberta' : 'Barbearia fechada'}</strong>
          <small>
            {open
              ? autoOn && sch.withinHours
                ? `Clientes conseguem entrar na fila. Fecha sozinha às ${sch.label.slice(-5)}.`
                : 'Clientes conseguem entrar na fila agora.'
              : autoOn && !sch.withinHours
                ? `Ninguém entra pelo app agora. ${sch.label} sozinha.`
                : 'Ninguém consegue entrar pelo app até você abrir.'}
          </small>
        </div>
        <Switch
          on={open}
          label={open ? 'Fechar a barbearia' : 'Abrir a barbearia'}
          onClick={() =>
            fb.run(async () => {
              await api('/panel/shop/queue-open', { method: 'PATCH', auth: 'staff', body: { open: !open } });
              setOpen(!open);
              onChange();
            })
          }
        />
      </div>
      <div className="cfg-row">
        <div>
          <strong>Abrir e fechar sozinha</strong>
          <small>
            {!sch
              ? 'Cadastre o horário de funcionamento abaixo para usar.'
              : auto
                ? `Segue o horário cadastrado. Agora: ${sch.label.charAt(0).toLowerCase()}${sch.label.slice(1)}.`
                : `Desligado: você abre e fecha na mão. Pelo horário: ${sch.label.charAt(0).toLowerCase()}${sch.label.slice(1)}.`}
          </small>
          {mismatch && <small className="status-warn">{mismatch}</small>}
        </div>
        <Switch
          on={auto}
          disabled={!sch}
          label={auto ? 'Desligar abrir e fechar sozinha' : 'Ligar abrir e fechar sozinha'}
          onClick={() =>
            fb.run(async () => {
              const r = await api<{ queueOpen: boolean; changed: boolean }>('/panel/settings/auto-schedule', {
                method: 'PUT',
                auth: 'staff',
                body: { enabled: !auto },
              });
              setAuto(!auto);
              setOpen(r.queueOpen);
              onChange();
              if (!auto && r.changed) return r.queueOpen ? 'Automático ligado: a barbearia abriu, está no horário.' : 'Automático ligado: a barbearia fechou, está fora do horário.';
            })
          }
        />
      </div>
      <div className="cfg-row">
        <div>
          <strong>Link da fila</strong>
          <small className="cfg-mono">{link}</small>
        </div>
        <CopyButton text={link} />
      </div>
      <div className="cfg-row">
        <div>
          <strong>Modo TV</strong>
          <small>Mostra a fila numa TV da barbearia.</small>
        </div>
        <a className="pn-btn outline sm" href={`/tv/${s.shop.slug}`} target="_blank" rel="noreferrer">
          Abrir
        </a>
      </div>
      {fb.view}
    </section>
  );
}

function NotifyCard({ s }: { s: Settings }) {
  const [mode, setMode] = useState(s.notifyMode);
  const [positions, setPositions] = useState(String(s.notifyPositions));
  const [minutes, setMinutes] = useState(String(s.notifyMinutes));
  const fb = useFeedback();
  const num = (v: string, max: number) => v.replace(/\D/g, '').slice(0, String(max).length);
  return (
    <section className="pn-card cfg-card">
      <CardHead
        icon={<Clock size={22} />}
        title='Aviso "sua vez está chegando"'
        text="Escolha quando o cliente recebe o aviso no WhatsApp para voltar à barbearia."
      />
      <div className="notify-opts" role="radiogroup">
        <label className={`notify-opt ${mode === 'positions' ? 'on' : ''}`}>
          <input type="radio" name="notifyMode" checked={mode === 'positions'} aria-label="Pela posição na fila" onChange={() => setMode('positions')} />
          <div>
            <strong>Pela posição na fila</strong>
            <span className="notify-rule">
              Avisar quando chegar na
              <input
                aria-label="Posição na fila"
                inputMode="numeric"
                value={positions}
                disabled={mode !== 'positions'}
                onChange={(e) => setPositions(num(e.target.value, 20))}
              />
              ª posição
            </span>
            <small className="att-muted">Simples de entender, mas o tempo real muda com o número de barbeiros atendendo.</small>
          </div>
        </label>
        <label className={`notify-opt ${mode === 'minutes' ? 'on' : ''}`}>
          <input type="radio" name="notifyMode" checked={mode === 'minutes'} aria-label="Pelo tempo de espera" onChange={() => setMode('minutes')} />
          <div>
            <strong>Pelo tempo de espera</strong>
            <span className="notify-rule">
              Avisar quando faltarem
              <input
                aria-label="Minutos de espera"
                inputMode="numeric"
                value={minutes}
                disabled={mode !== 'minutes'}
                onChange={(e) => setMinutes(num(e.target.value, 240))}
              />
              minutos
            </span>
            <small className="att-muted">Usa a duração dos serviços e os barbeiros atendendo para estimar a espera.</small>
          </div>
        </label>
      </div>
      {fb.view}
      <div className="cfg-foot">
        <button
          className="pn-btn"
          disabled={mode === 'positions' ? !Number(positions) : !Number(minutes)}
          onClick={() =>
            fb.run(async () => {
              await api('/panel/settings/notify', {
                method: 'PUT',
                auth: 'staff',
                body: { notifyMode: mode, notifyPositions: Number(positions), notifyMinutes: Number(minutes) },
              });
              return 'Aviso salvo.';
            })
          }
        >
          Salvar
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Dados da conta

function ShopCard({ s, onSaved }: { s: Settings; onSaved: () => void }) {
  const refresh = usePanelRefresh();
  const [name, setName] = useState(s.shop.name);
  const [logoUrl, setLogoUrl] = useState(s.shop.logoUrl);
  const fb = useFeedback();
  const changed = name.trim() !== s.shop.name || logoUrl !== s.shop.logoUrl;
  return (
    <section className="pn-card cfg-card">
      <CardHead icon={<Store size={22} />} title="Dados da barbearia" text="Nome e logo aparecem para os clientes, no painel e na TV." />
      <div className="form-row">
        <ImagePicker url={logoUrl} onChange={setLogoUrl} />
        <div className="grow">
          <label className="pn-field">
            <span>Nome da barbearia</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </label>
          <div className="pn-field">
            <span>Código da barbearia (usado no login da equipe)</span>
            <div className="cfg-readonly">
              <span className="cfg-mono">{s.shop.slug}</span>
              <CopyButton text={s.shop.slug} />
            </div>
          </div>
        </div>
      </div>
      {fb.view}
      <div className="cfg-foot">
        <button
          className="pn-btn"
          disabled={!changed || name.trim().length < 2}
          onClick={() =>
            fb.run(async () => {
              await api('/panel/settings/shop', { method: 'PUT', auth: 'staff', body: { name: name.trim(), logoUrl } });
              await refresh();
              onSaved();
              return 'Dados salvos.';
            })
          }
        >
          Salvar alterações
        </button>
      </div>
    </section>
  );
}

const PIX_TYPES: { id: PixKeyType; label: string; placeholder: string }[] = [
  { id: 'phone', label: 'Celular', placeholder: '(11) 91234-5678' },
  { id: 'cpf', label: 'CPF', placeholder: '000.000.000-00' },
  { id: 'cnpj', label: 'CNPJ', placeholder: '00.000.000/0000-00' },
  { id: 'email', label: 'E-mail', placeholder: 'contato@barbearia.com.br' },
  { id: 'random', label: 'Aleatória', placeholder: 'Copie do app do banco' },
];

function PixKeyCard({ s, onSaved }: { s: Settings; onSaved: () => void }) {
  const refresh = usePanelRefresh();
  const saved = s.pixKey;
  const [type, setType] = useState<PixKeyType>(saved?.type ?? 'phone');
  const [key, setKey] = useState(saved?.key ?? '');
  const [name, setName] = useState(saved?.name ?? '');
  const fb = useFeedback();
  const changed = key.trim() !== (saved?.key ?? '') || name.trim() !== (saved?.name ?? '') || (!!saved && type !== saved.type);

  async function save(value: string) {
    const r = await api<{ pixKey: PixKey | null }>('/panel/settings/pix-key', {
      method: 'PUT',
      auth: 'staff',
      body: { type, key: value, name: name.trim() },
    });
    setKey(r.pixKey?.key ?? '');
    setName(r.pixKey?.name ?? '');
    await refresh();
    onSaved();
  }

  return (
    <section className="pn-card cfg-card">
      <CardHead
        icon={<QrCode size={22} />}
        title="Chave Pix"
        text={
          s.mpConnected
            ? 'O Mercado Pago está conectado: ao finalizar, o Filux usa o QR Code. Esta chave aparece se você desconectar.'
            : 'Aparece para o barbeiro ao finalizar o atendimento e pode ser enviada no WhatsApp do cliente.'
        }
      />
      <div className="pn-field">
        <span>Tipo da chave</span>
        <div className="chips">
          {PIX_TYPES.map((t) => (
            <button key={t.id} type="button" className={type === t.id ? 'on' : ''} aria-pressed={type === t.id} onClick={() => setType(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <label className="pn-field">
        <span>Chave</span>
        <input
          value={key}
          onChange={(e) => setKey(e.target.value)}
          maxLength={100}
          inputMode={type === 'phone' ? 'tel' : type === 'cpf' ? 'numeric' : type === 'email' ? 'email' : 'text'}
          placeholder={PIX_TYPES.find((t) => t.id === type)!.placeholder}
        />
      </label>
      <label className="pn-field">
        <span>Nome do titular (opcional, o cliente confere antes de pagar)</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      </label>
      {fb.view}
      <div className="cfg-foot">
        {saved && (
          <button
            className="pn-btn outline"
            onClick={() => {
              if (!confirm('Remover a chave Pix? Ela deixa de aparecer ao finalizar os atendimentos.')) return;
              fb.run(async () => {
                await save('');
                return 'Chave Pix removida.';
              });
            }}
          >
            Remover
          </button>
        )}
        <button
          className="pn-btn"
          disabled={!changed || !key.trim()}
          onClick={() =>
            fb.run(async () => {
              await save(key.trim());
              return 'Chave Pix salva.';
            })
          }
        >
          Salvar chave
        </button>
      </div>
    </section>
  );
}

function PasswordCard({ name }: { name: string }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const fb = useFeedback();
  const mismatch = confirm.length > 0 && next !== confirm;
  return (
    <section className="pn-card cfg-card">
      <CardHead icon={<KeyRound size={22} />} title="Minha senha" text="Troque a senha que você usa para entrar no painel." />
      <p className="cfg-who">
        <UserRound size={16} /> {name}
      </p>
      <label className="pn-field">
        <span>Senha atual</span>
        <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
      </label>
      <div className="form-2">
        <label className="pn-field">
          <span>Nova senha</span>
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" placeholder="Mínimo 4 caracteres" />
        </label>
        <label className="pn-field">
          <span>Repita a nova senha</span>
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </label>
      </div>
      {mismatch && <div className="pn-error">As senhas não são iguais.</div>}
      {fb.view}
      <div className="cfg-foot">
        <button
          className="pn-btn"
          disabled={!current || next.length < 4 || next !== confirm}
          onClick={() =>
            fb.run(async () => {
              await api('/panel/me/password', { method: 'PUT', auth: 'staff', body: { current, next } });
              setCurrent('');
              setNext('');
              setConfirm('');
              return 'Senha alterada.';
            })
          }
        >
          Alterar senha
        </button>
      </div>
    </section>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="pn-btn outline sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => {});
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={15} /> : <Copy size={15} />} {done ? 'Copiado' : 'Copiar'}
    </button>
  );
}

// ---------------------------------------------------------------- WhatsApp

function SentCard() {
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
    <section className="pn-card cfg-card">
      <CardHead icon={<MessageCircle size={22} />} title="Mensagens enviadas" text="As últimas 50 mensagens do WhatsApp e se chegaram ao cliente." />
      <div className="chips">
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
          Todas
        </button>
        <button className={filter === 'failed' ? 'on' : ''} onClick={() => setFilter('failed')}>
          Com falha
        </button>
      </div>
      {fb.view}
      {list.length === 0 ? (
        <p className="cfg-empty">Nenhuma mensagem{filter === 'failed' ? ' com falha' : ''}.</p>
      ) : (
        <ul className="cfg-sent">
          {list.map((n) => (
            <li key={n.id}>
              <div className="grow">
                <strong>
                  {n.label} <span className="att-muted">→ {n.phone}</span>
                </strong>
                <small title={n.body}>{n.body}</small>
                {n.lastError && <small className="cfg-err">{n.lastError}</small>}
                <small className="att-muted">
                  {new Date(n.createdAt).toLocaleString('pt-BR')}
                  {n.providerStatus && ` · ${n.providerStatus}`}
                  {n.attempts > 1 && ` · ${n.attempts} tentativas`}
                </small>
              </div>
              <div className="cfg-sent-side">
                <span className={`pill sm ${n.status === 'sent' ? 'done' : n.status === 'failed' ? 'no_show' : 'waiting'}`}>
                  {STATUS_LABEL[n.status]}
                </span>
                {n.status === 'failed' && (
                  <button
                    className="pn-btn outline sm"
                    onClick={() =>
                      fb.run(async () => {
                        await api(`/panel/notifications/${n.id}/retry`, { method: 'POST', auth: 'staff' });
                        await load();
                      })
                    }
                  >
                    <RefreshCw size={14} /> Reenviar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Mensagens

function TemplatesCard() {
  const [list, setList] = useState<Template[] | null>(null);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState('');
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
      setSaved(type);
      setTimeout(() => setSaved(''), 2000);
    });
  }

  return (
    <div className="cfg-templates">
      <p className="cfg-intro">
        Estas são as mensagens que o Filux envia sozinho pelo WhatsApp. Use as variáveis entre chaves, como <code>{'{nome}'}</code>, para
        colocar os dados de cada cliente.
      </p>
      {fb.view}
      {!list && <div className="pn-loading">Carregando…</div>}
      {list?.map((t) => (
        <section key={t.type} className="pn-card cfg-template">
          <div className="cfg-template-head">
            <strong>{t.label}</strong>
            {t.isCustom ? <span className="pill sm called">Personalizada</span> : <span className="pill sm waiting">Padrão</span>}
          </div>
          <div className="cfg-template-body">
            <div>
              <textarea rows={5} value={edit[t.type] ?? ''} onChange={(e) => setEdit({ ...edit, [t.type]: e.target.value })} />
              <div className="cfg-vars">
                {t.vars.map((v) => (
                  <button key={v} type="button" onClick={() => setEdit({ ...edit, [t.type]: `${edit[t.type] ?? ''}{${v}}` })}>
                    {`{${v}}`}
                  </button>
                ))}
              </div>
            </div>
            <div className="cfg-preview">
              <span>Exemplo</span>
              <div className="cfg-bubble">{t.preview}</div>
            </div>
          </div>
          <div className="cfg-foot">
            {t.isCustom && (
              <button className="pn-btn outline sm" onClick={() => save(t.type, '')}>
                <RotateCcw size={14} /> Voltar ao padrão
              </button>
            )}
            <button className="pn-btn sm" disabled={edit[t.type] === t.body} onClick={() => save(t.type, edit[t.type])}>
              {saved === t.type ? (
                <>
                  <Check size={14} /> Salvo
                </>
              ) : (
                'Salvar'
              )}
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
