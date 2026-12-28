import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, QrCode, RefreshCw, Send, Smartphone, Trash2, Unplug, Webhook } from 'lucide-react';
import { api } from '../lib/api';
import { useShopEvent } from '../lib/socket';
import { usePanelMe } from './PanelShell';

interface WaStatus {
  serverReady: boolean;
  provider: 'console' | 'sendapi';
  configured: boolean;
  instanceId: string | null;
  status: string;
  connected: boolean;
  phoneNumber: string | null;
  qrCode: string | null;
  webhookUrl: string | null;
  webhookConfigured: boolean;
  publicUrlMissing: boolean;
  webhookError?: string;
  message?: string;
}

const formatPhone = (p: string) => {
  const d = p.replace(/\D/g, '');
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p;
};

/** Conexão do WhatsApp da barbearia: cria a instância, mostra o QR Code e configura o webhook. */
export default function WhatsAppConnect({ testPhone }: { testPhone: string }) {
  const me = usePanelMe();
  const [st, setSt] = useState<WaStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [polling, setPolling] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [phone, setPhone] = useState(testPhone);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setPolling(false);
  }, []);

  const apply = useCallback(
    (data: WaStatus) => {
      setSt(data);
      if (data.connected) stopPolling();
      if (data.webhookError) setMsg({ ok: false, text: `Webhook: ${data.webhookError}` });
    },
    [stopPolling],
  );

  const load = useCallback(async () => {
    try {
      apply(await api<WaStatus>('/panel/whatsapp/status', { auth: 'staff' }));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }, [apply]);

  const startPolling = useCallback(() => {
    stopPolling();
    setPolling(true);
    timer.current = setInterval(async () => {
      try {
        const data = await api<WaStatus>('/panel/whatsapp/qrcode', { auth: 'staff' });
        apply(data);
        if (data.connected) setMsg({ ok: true, text: 'WhatsApp conectado com sucesso!' });
      } catch {
        /* silencioso durante a espera */
      }
    }, 2500);
  }, [apply, stopPolling]);

  useEffect(() => {
    load();
    return stopPolling;
  }, [load, stopPolling]);

  // O webhook avisa quando o número conecta/desconecta, mesmo com a tela aberta parada.
  useShopEvent(me.shop.slug, 'whatsapp:updated', () => load());

  async function act(fn: () => Promise<WaStatus>, after?: (d: WaStatus) => void) {
    setBusy(true);
    setMsg(null);
    try {
      const data = await fn();
      apply(data);
      if (data.message && !data.webhookError) setMsg({ ok: true, text: data.message });
      after?.(data);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const setup = () =>
    act(
      () => api<WaStatus>('/panel/whatsapp/setup', { method: 'POST', auth: 'staff' }),
      (d) => !d.connected && startPolling(),
    );
  const refreshQr = () =>
    act(
      () => api<WaStatus>('/panel/whatsapp/qrcode/refresh', { method: 'POST', auth: 'staff' }),
      (d) => !d.connected && startPolling(),
    );
  const disconnect = () => {
    if (!confirm('Desconectar o WhatsApp desta barbearia? Os clientes deixam de receber os avisos até conectar de novo.')) return;
    stopPolling();
    act(() => api<WaStatus>('/panel/whatsapp/disconnect', { method: 'POST', auth: 'staff' }));
  };
  const remove = () => {
    if (!confirm('Remover a instância do WhatsApp? Isso não pode ser desfeito: será preciso criar outra e ler o QR Code de novo.')) return;
    stopPolling();
    act(() => api<WaStatus>('/panel/whatsapp/instance', { method: 'DELETE', auth: 'staff' }));
  };
  const sendTest = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ provider: string }>('/panel/settings/whatsapp/test', { method: 'POST', auth: 'staff', body: { phone } });
      setMsg({
        ok: true,
        text: r.provider === 'console' ? 'Modo console: a mensagem apareceu só no terminal da API.' : 'Mensagem enviada. Confira no WhatsApp.',
      });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  if (!st) {
    return (
      <div className="card wa">
        <h2>WhatsApp</h2>
        <p className="att-muted"><Loader2 size={16} className="spin" /> Carregando…</p>
        {msg && <div className={msg.ok ? 'success' : 'error'}>{msg.text}</div>}
      </div>
    );
  }

  const waitingQr = !st.connected && !!st.qrCode;
  const label = st.connected ? 'Conectado' : waitingQr ? 'Aguardando leitura do QR Code' : st.configured ? 'Desconectado' : 'Não configurado';
  const tone = st.connected ? 'ok' : waitingQr ? 'wait' : 'off';

  return (
    <div className="card wa">
      <h2>WhatsApp</h2>
      <p className="att-muted" style={{ marginTop: -4 }}>
        Conecte o WhatsApp da barbearia para os clientes receberem os avisos da fila automaticamente.
      </p>

      {!st.serverReady && (
        <p className="warn-box">
          O servidor ainda não tem a conta da send-api. Defina <code>SENDAPI_EMAIL</code> e <code>SENDAPI_PASSWORD</code> no
          .env da API e reinicie.
        </p>
      )}
      {st.provider === 'console' && (
        <p className="warn-box">
          Modo de desenvolvimento (<code>MESSAGE_PROVIDER=console</code>): mesmo conectado, as mensagens só aparecem no terminal
          da API. Troque para <code>sendapi</code> no .env para enviar de verdade.
        </p>
      )}

      <div className={`wa-status ${tone}`}>
        {st.connected ? <CheckCircle2 size={22} /> : <Smartphone size={22} />}
        <div>
          <strong>{label}</strong>
          {st.connected && st.phoneNumber && <span>Número: {formatPhone(st.phoneNumber)}</span>}
          {st.instanceId && <span className="mono">Instância: {st.instanceId}</span>}
          {st.configured && (
            <span className="wa-hook">
              <Webhook size={13} />
              Webhook:{' '}
              {st.webhookConfigured
                ? 'configurado'
                : st.publicUrlMissing
                  ? 'precisa do endereço público da API (PUBLIC_API_URL)'
                  : 'será configurado ao conectar'}
            </span>
          )}
          {polling && !st.connected && (
            <span>
              <Loader2 size={13} className="spin" /> Aguardando conexão…
            </span>
          )}
        </div>
      </div>

      {waitingQr && (
        <div className="wa-qr">
          <div className="wa-qr-title">
            <QrCode size={17} /> Escaneie com o WhatsApp
          </div>
          <img src={st.qrCode!} alt="QR Code para conectar o WhatsApp" />
          <p>
            No celular da barbearia, abra o WhatsApp → <b>Aparelhos conectados</b> → <b>Conectar um aparelho</b> e aponte para este
            QR Code.
          </p>
        </div>
      )}

      <div className="wa-actions">
        {(!st.configured || (!st.connected && !st.qrCode)) && (
          <button className="pn-btn ok" onClick={setup} disabled={busy || !st.serverReady}>
            {busy ? <Loader2 size={17} className="spin" /> : <QrCode size={17} />}
            {st.configured ? 'Conectar WhatsApp' : 'Criar e conectar WhatsApp'}
          </button>
        )}
        {st.configured && !st.connected && (
          <button className="pn-btn outline" onClick={refreshQr} disabled={busy || !st.serverReady}>
            <RefreshCw size={17} /> Atualizar QR
          </button>
        )}
        {st.connected && (
          <button className="pn-btn outline" onClick={disconnect} disabled={busy}>
            <Unplug size={17} /> Desconectar
          </button>
        )}
        {st.configured && (
          <button className="pn-btn danger-outline" onClick={remove} disabled={busy}>
            <Trash2 size={17} /> Remover instância
          </button>
        )}
        <button className="pn-btn outline wa-reload" onClick={load} disabled={busy}>
          <RefreshCw size={17} /> Atualizar status
        </button>
      </div>

      {msg && <div className={msg.ok ? 'success' : 'error'} style={{ marginTop: 12 }}>{msg.text}</div>}

      {st.connected && (
        <div className="wa-test">
          <label className="field">
            <span>Enviar mensagem de teste para</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
          </label>
          <button className="pn-btn outline" onClick={sendTest} disabled={busy || !phone}>
            <Send size={16} /> Enviar teste
          </button>
        </div>
      )}
    </div>
  );
}
