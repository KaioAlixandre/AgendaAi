import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  ExternalLink,
  MessageCircleWarning,
  QrCode,
  Smartphone,
  Unplug,
  Wallet,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import PanelShell, { usePanelRefresh, type PanelMe } from '../components/PanelShell';

interface MpState {
  /** A plataforma (Filux) já cadastrou a aplicação do Mercado Pago no .env */
  appConfigured: boolean;
  connected: boolean;
  nickname: string | null;
  userId: string | null;
  connectedAt: string | null;
  /** A API tem endereço público https: o Mercado Pago avisa na hora quando o cliente paga */
  webhook: boolean;
}

const PROBLEMAS = [
  { icon: MessageCircleWarning, title: 'Comprovante no WhatsApp', text: 'O cliente manda print, você confere no banco e o próximo da fila espera.' },
  { icon: Clock3, title: 'Valor digitado errado', text: 'Chave Pix na parede e valor digitado na hora: sobra diferença no caixa.' },
  { icon: Wallet, title: 'Caixa que não bate', text: 'Pix recebido fora do sistema não aparece no fechamento do dia.' },
] as const;

const BENEFICIOS = [
  { icon: QrCode, title: 'QR Code com o valor certo', text: 'Gerado na hora de finalizar, já com desconto e produtos.' },
  { icon: Zap, title: 'Confirma sozinho', text: 'Quando o cliente paga, o atendimento fecha e entra no caixa.' },
  { icon: Smartphone, title: 'Também no celular do cliente', text: 'O QR e o copia e cola aparecem na página dele.' },
] as const;

export default function PaymentsPage() {
  return (
    <PanelShell title="Pagamentos" subtitle="Receba no Pix com QR Code gerado na hora de finalizar o atendimento." mobileTitle>
      {(me) => <Payments me={me} />}
    </PanelShell>
  );
}

function Payments({ me }: { me: PanelMe }) {
  const refresh = usePanelRefresh();
  const [state, setState] = useState<MpState | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    try {
      setState(await api<MpState>('/panel/payments/mercadopago', { auth: 'staff' }));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }

  useEffect(() => {
    if (me.staff.role !== 'owner') return;
    // Volta do Mercado Pago: ?mp=ok ou ?mp=erro&motivo=...
    const params = new URLSearchParams(window.location.search);
    const mp = params.get('mp');
    if (mp) {
      const motivo = params.get('motivo');
      window.history.replaceState({}, '', window.location.pathname);
      setMsg(
        mp === 'ok'
          ? { ok: true, text: 'Mercado Pago conectado! Ao finalizar um atendimento, escolha "Pix QR Code".' }
          : { ok: false, text: `Não foi possível conectar o Mercado Pago${motivo ? ` (${motivo})` : ''}. Tente de novo.` },
      );
      if (mp === 'ok') refresh();
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.staff.role]);

  if (me.staff.role !== 'owner') {
    return (
      <div className="pn-card pn-empty">
        <h2>Só o dono configura os pagamentos</h2>
      </div>
    );
  }
  if (!state) return <div className="pn-loading">{msg?.text || 'Carregando…'}</div>;

  async function connect() {
    setBusy(true);
    setMsg(null);
    try {
      const { url } = await api<{ url: string }>('/panel/payments/mercadopago/connect', { auth: 'staff' });
      window.location.href = url;
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!confirm('Desconectar o Mercado Pago? O Pix com QR Code deixa de aparecer ao finalizar até você conectar de novo.')) return;
    setBusy(true);
    setMsg(null);
    try {
      await api('/panel/payments/mercadopago', { method: 'DELETE', auth: 'staff' });
      await load();
      await refresh();
      setMsg({ ok: true, text: 'Mercado Pago desconectado.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const alert = msg && <div className={msg.ok ? 'pn-success' : 'pn-error'}>{msg.text}</div>;

  if (!state.connected) {
    return (
      <div className="mp">
        {alert}
        <section className="mp-hero">
          <span className="mp-brand">Mercado Pago</span>
          <h2>Receba no Pix sem conferir comprovante</h2>
          <p>
            Conecte a conta Mercado Pago da barbearia. Ao finalizar o atendimento, o Filux gera o QR Code com o valor certo
            e fecha o atendimento sozinho quando o cliente paga.
          </p>
          <div className="mp-hero-actions">
            <button className="mp-btn light" disabled={!state.appConfigured || busy} onClick={connect}>
              {busy ? 'Abrindo…' : 'Conectar Mercado Pago'} <ArrowRight size={18} />
            </button>
            <small>
              {state.appConfigured
                ? 'Você entra na sua conta Mercado Pago e autoriza o Filux. Leva menos de 2 minutos.'
                : 'Em preparação na plataforma. Fale com o suporte para liberar.'}
            </small>
          </div>
        </section>

        <section>
          <p className="mp-eyebrow">Por que conectar</p>
          <h3 className="mp-h3">O que atrasa a fila no caixa</h3>
          <div className="mp-cards">
            {PROBLEMAS.map((p) => (
              <div key={p.title} className="pn-card mp-card">
                <span className="mp-card-icon">
                  <p.icon size={18} />
                </span>
                <h4>{p.title}</h4>
                <p>{p.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <p className="mp-eyebrow">Benefícios</p>
          <h3 className="mp-h3">O que muda com o Mercado Pago no Filux</h3>
          <div className="mp-cards">
            {BENEFICIOS.map((b) => (
              <div key={b.title} className="pn-card mp-card">
                <span className="mp-card-icon">
                  <b.icon size={18} />
                </span>
                <h4>{b.title}</h4>
                <p>{b.text}</p>
              </div>
            ))}
          </div>
          <p className="mp-fine">
            O dinheiro cai direto na conta Mercado Pago da barbearia, com a taxa do Mercado Pago para Pix (cerca de 0,99%). O
            Filux não recebe nem guarda o valor. A conta precisa ter uma chave Pix cadastrada.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="mp">
      {alert}
      <section className="pn-card mp-account">
        <div className="mp-account-head">
          <span className="mp-account-icon">
            <CheckCircle2 size={22} />
          </span>
          <div className="grow">
            <h2>Conta Mercado Pago</h2>
            <p>Conectada e pronta para gerar Pix ao finalizar os atendimentos.</p>
          </div>
          <span className="mp-pill">Pix ativo</span>
        </div>
        <dl className="mp-facts">
          <div>
            <dt>Conta</dt>
            <dd>{state.nickname || '—'}</dd>
          </div>
          <div>
            <dt>ID Mercado Pago</dt>
            <dd className="mono">{state.userId || '—'}</dd>
          </div>
          <div>
            <dt>Conectada em</dt>
            <dd>{state.connectedAt ? new Date(state.connectedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</dd>
          </div>
        </dl>
        <div className="mp-actions">
          <button className="mp-btn" disabled={busy || !state.appConfigured} onClick={connect}>
            <ExternalLink size={16} /> Reconectar conta
          </button>
          <button className="pn-btn danger-outline" disabled={busy} onClick={disconnect}>
            <Unplug size={16} /> Desconectar
          </button>
        </div>
      </section>

      <section className="pn-card mp-how">
        <h2 className="pn-card-title">Como usar</h2>
        <ol>
          <li>
            No Atendimento, toque em <b>Finalizar e cobrar</b>.
          </li>
          <li>
            Escolha <b>Pix QR Code (Mercado Pago)</b> e toque em <b>Gerar QR Code do Pix</b>.
          </li>
          <li>Mostre o QR para o cliente. Ele também aparece na página do cliente, com o copia e cola.</li>
          <li>Quando o pagamento cai, o atendimento fecha sozinho e o valor entra no caixa.</li>
        </ol>
        {!state.webhook && (
          <p className="mp-fine warn">
            Neste servidor o Mercado Pago não consegue avisar o pagamento na hora (falta um endereço público https). O Filux
            confere sozinho, então a confirmação pode levar até 20 segundos.
          </p>
        )}
      </section>
    </div>
  );
}
