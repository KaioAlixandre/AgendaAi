import { useCallback, useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Crown, Lightbulb, Pencil, Phone, Plus, Power, Scissors, UserRound, Users } from 'lucide-react';
import { api } from '../lib/api';
import PanelShell, { initials, type PanelMe } from '../components/PanelShell';
import { Menu, Modal } from '../components/PanelUi';

interface Member {
  id: number;
  name: string;
  phone: string;
  role: 'owner' | 'barber';
  attends: boolean;
  active: boolean;
  doneToday: number;
}

const ROLE = { owner: 'Dono', barber: 'Barbeiro' } as const;

/** 5594992124707 → (94) 99212-4707 */
export function formatPhone(p: string) {
  const d = p.replace(/^55/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return p;
}

export default function StaffPage() {
  return (
    <PanelShell title="Barbeiros" subtitle="Quem tem acesso ao painel e quem está atendendo na fila." mobileTitle>
      {(me) => <Team me={me} />}
    </PanelShell>
  );
}

function Team({ me }: { me: PanelMe }) {
  const [list, setList] = useState<Member[] | null>(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState<Member | 'new' | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await api<Member[]>('/panel/staff', { auth: 'staff' }));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
  }

  if (me.staff.role !== 'owner') {
    return (
      <div className="pn-card pn-empty">
        <h2>Só o dono gerencia a equipe</h2>
        <p>Peça para o dono da barbearia cadastrar ou alterar barbeiros.</p>
      </div>
    );
  }
  if (!list) return <div className="pn-loading">{error || 'Carregando…'}</div>;

  const active = list.filter((m) => m.active);
  const inactive = list.filter((m) => !m.active);
  const setAttends = (m: Member, attends: boolean) =>
    run(() => api(`/panel/staff/${m.id}/attends`, { method: 'PATCH', auth: 'staff', body: { attends } }));
  const setActive = (m: Member, value: boolean) => {
    if (
      !value &&
      !confirm(
        `Desativar ${m.name}?\nEle perde o acesso ao painel e sai da fila. O histórico de atendimentos continua guardado e você pode reativar depois.`,
      )
    )
      return;
    run(() => api(`/panel/staff/${m.id}/active`, { method: 'PATCH', auth: 'staff', body: { active: value } }));
  };

  const card = (m: Member) => {
    const isMe = m.id === me.staff.id;
    return (
      <article key={m.id} className={`team-card ${m.active ? '' : 'off'}`}>
        <div className={`team-avatar ${m.role}`}>{initials(m.name)}</div>
        <div className="team-body">
          <div className="cat-card-head">
            <strong>
              {m.name}
              {isMe && <span className="team-you"> (você)</span>}
            </strong>
            <Menu
              items={[
                { label: 'Editar', icon: <Pencil size={16} />, fn: () => setEdit(m) },
                ...(isMe
                  ? []
                  : m.active
                    ? [{ label: 'Desativar acesso', icon: <Power size={16} />, danger: true, fn: () => setActive(m, false) }]
                    : [{ label: 'Reativar acesso', icon: <Power size={16} />, fn: () => setActive(m, true) }]),
              ]}
            />
          </div>
          <span className={`pill sm ${m.role === 'owner' ? 'called' : 'waiting'}`}>
            {m.role === 'owner' ? <Crown size={13} /> : <Scissors size={13} />} {ROLE[m.role]}
          </span>
          <span className="team-line">
            <Phone size={15} /> {formatPhone(m.phone)}
          </span>
          {m.active ? (
            <div className="team-foot">
              <span className="team-line">
                <CheckCircle2 size={15} /> {m.doneToday} {m.doneToday === 1 ? 'atendimento' : 'atendimentos'} hoje
              </span>
              <span className="cat-active">
                <span className={`pill sm ${m.attends ? 'open' : 'waiting'}`}>{m.attends ? 'Atendendo' : 'Não atende'}</span>
                <button
                  role="switch"
                  aria-checked={m.attends}
                  aria-label={`${m.attends ? 'Tirar' : 'Colocar'} ${m.name} na fila`}
                  className={`switch ${m.attends ? 'on' : ''}`}
                  onClick={() => setAttends(m, !m.attends)}
                >
                  <span />
                </button>
              </span>
            </div>
          ) : (
            <div className="team-foot">
              <span className="pill sm no_show">Sem acesso</span>
              <button className="pn-btn outline sm" onClick={() => setActive(m, true)}>
                Reativar
              </button>
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="cat">
      {error && <div className="pn-error">{error}</div>}

      <div className="cat-bar">
        <h2 className="team-count">
          <Users size={22} /> {active.length} {active.length === 1 ? 'pessoa ativa' : 'pessoas ativas'}
        </h2>
        <div className="grow" />
        <button className="pn-btn cat-new" onClick={() => setEdit('new')}>
          <Plus size={20} /> Adicionar barbeiro
        </button>
      </div>

      <div className="cat-top">
        <section className="team-sections">
          <div className="cat-grid">{active.map(card)}</div>
          {inactive.length > 0 && (
            <>
              <h3 className="team-sub">Desativados</h3>
              <div className="cat-grid">{inactive.map(card)}</div>
            </>
          )}
        </section>

        <aside className="cat-side">
          <div className="cat-summary">
            <h2 className="pn-card-title">
              <BarChart3 size={22} color="var(--primary)" /> Resumo
            </h2>
            <div className="cat-summary-row">
              <UserRound size={26} />
              <div>
                <span>Atendendo na fila</span>
                <strong>{active.filter((m) => m.attends).length}</strong>
              </div>
            </div>
            <div className="cat-summary-row">
              <CheckCircle2 size={26} />
              <div>
                <span>Atendimentos hoje</span>
                <strong>{active.reduce((s, m) => s + m.doneToday, 0)}</strong>
              </div>
            </div>
          </div>
          <div className="cat-tip">
            <h2 className="pn-card-title">
              <Lightbulb size={22} fill="#f59e0b" color="#b45309" /> Dica
            </h2>
            <p>
              Desligue "Atendendo" de quem faltou ou está de folga: o tempo de espera da fila é calculado pelo número de
              barbeiros atendendo.
            </p>
          </div>
        </aside>
      </div>

      <button className="pn-btn cat-fab" onClick={() => setEdit('new')}>
        <Plus size={20} /> Adicionar barbeiro
      </button>

      {edit && (
        <MemberModal
          item={edit === 'new' ? null : edit}
          isMe={edit !== 'new' && edit.id === me.staff.id}
          slug={me.shop.slug}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function MemberModal({
  item,
  isMe,
  slug,
  onClose,
  onSaved,
}: {
  item: Member | null;
  isMe: boolean;
  slug: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(item?.name ?? '');
  const [phone, setPhone] = useState(item ? formatPhone(item.phone) : '');
  const [role, setRole] = useState<Member['role']>(item?.role ?? 'barber');
  const [attends, setAttends] = useState(item?.attends ?? true);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError('');
    try {
      const body = { name, phone, role, attends, password };
      if (item) await api(`/panel/staff/${item.id}`, { method: 'PUT', auth: 'staff', body });
      else await api('/panel/staff', { method: 'POST', auth: 'staff', body });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={item ? 'Editar barbeiro' : 'Adicionar barbeiro'} onClose={onClose}>
      {error && <div className="pn-error">{error}</div>}
      <label className="pn-field">
        <span>Nome</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Rafael Souza" autoFocus />
      </label>
      <div className="form-2">
        <label className="pn-field">
          <span>Telefone (WhatsApp)</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="(11) 99999-0000" />
        </label>
        <label className="pn-field">
          <span>{item ? 'Nova senha' : 'Senha provisória'}</span>
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="text"
            autoComplete="off"
            placeholder={item ? 'Deixe em branco para manter' : 'Mínimo 4 caracteres'}
          />
        </label>
      </div>
      <div className="pn-field">
        <span>Papel</span>
        <div className="chips">
          <button type="button" className={role === 'barber' ? 'on' : ''} onClick={() => setRole('barber')}>
            Barbeiro
          </button>
          <button
            type="button"
            className={role === 'owner' ? 'on' : ''}
            onClick={() => setRole('owner')}
            disabled={isMe && role === 'owner'}
          >
            Dono
          </button>
        </div>
        <small className="att-muted">
          {role === 'owner'
            ? 'Dono vê tudo: caixa, relatórios, configurações e equipe.'
            : 'Barbeiro usa o atendimento e a fila, sem ver caixa, relatórios e configurações.'}
        </small>
      </div>
      <label className="pn-check">
        <input type="checkbox" checked={attends} onChange={(e) => setAttends(e.target.checked)} />
        Atende clientes (entra na conta da fila e pode chamar o próximo)
      </label>
      {!item && (
        <p className="team-hint">
          Ele entra no painel com o código da barbearia <strong>{slug}</strong>, o telefone e essa senha.
        </p>
      )}
      <div className="pn-modal-foot">
        <button className="pn-btn outline" onClick={onClose}>
          Cancelar
        </button>
        <button
          className="pn-btn"
          disabled={busy || name.trim().length < 2 || !phone.trim() || (!item && password.length < 4)}
          onClick={save}
        >
          {item ? 'Salvar alterações' : 'Adicionar'}
        </button>
      </div>
    </Modal>
  );
}
