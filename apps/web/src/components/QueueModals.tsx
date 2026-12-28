import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Copy, QrCode, Send } from 'lucide-react';
import { api, brl } from '../lib/api';
import type { PixCharge, Service } from '../lib/types';
import ServicePicker from './ServicePicker';
import { usePanelMe, type PixKey } from './PanelShell';
import { Modal } from './PanelUi';

export interface FinishEntry {
  id: number;
  name: string;
  phone: string | null;
  totalCents: number;
  items: { name: string; priceCents: number; qty: number }[];
  pixPending?: { id: number; amountCents: number } | null;
}

const PIX_AUTO = { value: 'pix_auto', label: 'Pix QR Code (Mercado Pago)' };
const METHODS = [
  { value: 'pix_manual', label: 'Pix' },
  { value: 'cash', label: 'Dinheiro' },
  { value: 'debit', label: 'Débito' },
  { value: 'credit', label: 'Crédito' },
];

const toCents = (v: string) => Math.round(parseFloat(v.replace(',', '.') || '0') * 100);
const fromCents = (c: number) => (c / 100).toFixed(2).replace('.', ',');

const KEY_LABEL: Record<PixKey['type'], string> = { cpf: 'CPF', cnpj: 'CNPJ', phone: 'Celular', email: 'E-mail', random: 'Chave aleatória' };
const showPhone = (p: string) => p.replace(/^\+?55(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');

/** Chave Pix da barbearia ao finalizar: o barbeiro mostra, copia ou envia no WhatsApp do cliente. */
function PixKeyBox({ entry, pixKey, amountCents }: { entry: FinishEntry; pixKey: PixKey; amountCents: number }) {
  const [phone, setPhone] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(pixKey.key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMsg({ ok: false, text: 'Não deu para copiar. Selecione a chave e copie manualmente.' });
    }
  }

  async function send() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ phone: string }>(`/panel/queue/${entry.id}/send-pix-key`, {
        method: 'POST',
        auth: 'staff',
        body: { amountCents, phone },
      });
      setMsg({ ok: true, text: `Chave Pix a caminho de ${showPhone(r.phone)}, com o valor de ${brl(amountCents)}.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pix-key">
      <span className="pix-key-label">Chave Pix da barbearia ({KEY_LABEL[pixKey.type]})</span>
      <div className="pix-code">
        <input readOnly value={pixKey.key} onFocus={(e) => e.target.select()} aria-label="Chave Pix da barbearia" />
        <button type="button" className="btn sm" onClick={copy}>
          <Copy size={15} /> {copied ? 'Copiada!' : 'Copiar'}
        </button>
      </div>
      {pixKey.name && <span className="pix-key-name">Titular: {pixKey.name}</span>}
      {!entry.phone && (
        <label className="field">
          <span>WhatsApp do cliente</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="(11) 91234-5678" />
        </label>
      )}
      <button type="button" className="btn ghost sm pix-key-send" disabled={busy || amountCents <= 0 || (!entry.phone && !phone.trim())} onClick={send}>
        <Send size={15} />
        {busy ? 'Enviando…' : msg?.ok ? 'Enviar de novo' : entry.phone ? `Enviar para ${showPhone(entry.phone)}` : 'Enviar chave no WhatsApp'}
      </button>
      {msg && <div className={msg.ok ? 'pix-key-ok' : 'error'} role="status">{msg.text}</div>}
    </div>
  );
}

export function FinishModal({ entry, onClose, onDone }: { entry: FinishEntry; onClose: () => void; onDone: () => void }) {
  // Só as formas de pagamento que a barbearia aceita (Configurações > Funcionamento).
  const { shop, staff } = usePanelMe();
  const { acceptedPayments: accepted, pixAuto, pixKey } = shop;
  // Pix automático primeiro quando o Mercado Pago está conectado: o QR só é gerado ao confirmar aqui.
  const methods = [...(pixAuto ? [PIX_AUTO] : []), ...METHODS.filter((m) => (accepted as string[]).includes(m.value))];
  const [pix, setPix] = useState<PixCharge | null>(null);
  const first = methods[0]?.value ?? 'pix_manual';
  const [discount, setDiscount] = useState('0,00');
  const total = Math.max(0, entry.totalCents - toCents(discount));
  const [rows, setRows] = useState([{ method: first, amount: fromCents(entry.totalCents) }]);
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
      const r = await api<{ ok: true; pix?: PixCharge }>(`/panel/queue/${entry.id}/finish`, {
        method: 'POST',
        auth: 'staff',
        body: {
          discountCents: toCents(discount),
          payments: rows.filter((r) => toCents(r.amount) > 0).map((r) => ({ method: r.method, amountCents: toCents(r.amount) })),
        },
      });
      if (r.pix) setPix(r.pix);
      else onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (pix) return <PixModal name={entry.name} initial={pix} onClose={onClose} onPaid={onDone} onBack={() => setPix(null)} />;
  const usesPix = rows.some((r) => r.method === PIX_AUTO.value);
  const usesManualPix = rows.some((r) => r.method === 'pix_manual');
  const manualPixCents = rows.filter((r) => r.method === 'pix_manual').reduce((s, r) => s + toCents(r.amount), 0);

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
              {methods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
            <input value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} inputMode="decimal" />
            <button className="btn ghost sm" disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <button
          className="btn ghost sm"
          onClick={() => setRows([...rows, { method: methods.find((m) => m.value !== rows[rows.length - 1].method)?.value ?? first, amount: fromCents(Math.max(0, diff)) }])}
        >
          ＋ Dividir pagamento
        </button>
        {diff !== 0 && (
          <p style={{ color: 'var(--danger)' }}>
            {diff > 0 ? `Faltam ${brl(diff)}` : `Passou ${brl(-diff)} do total`}
          </p>
        )}
        {/* Sem Mercado Pago, o cliente paga na chave e o barbeiro confere antes de confirmar. */}
        {!pixAuto && usesManualPix && pixKey && <PixKeyBox entry={entry} pixKey={pixKey} amountCents={manualPixCents} />}
        {!pixAuto && usesManualPix && !pixKey && staff.role === 'owner' && (
          <p className="pix-hint">
            <Link to="/painel/config?aba=conta">Cadastre a chave Pix</Link> para mostrar e enviar ao cliente por aqui.
          </p>
        )}
        {usesPix && (
          <p className="pix-hint">
            O atendimento fecha sozinho quando o cliente pagar o QR Code. Ele também aparece na página do cliente.
          </p>
        )}
        {error && <div className="error" style={{ marginTop: 12 }}>{error}</div>}
        <div className="btn-row" style={{ marginTop: 14 }}>
          <button className="btn ok" disabled={busy || diff !== 0 || rows.filter((r) => r.method === PIX_AUTO.value).length > 1} onClick={confirm}>
            {usesPix ? (busy ? 'Gerando QR Code…' : 'Gerar QR Code do Pix') : 'Confirmar pagamento'}
          </button>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

export function ManualModal({ services, onClose, onDone }: { services: Service[]; onClose: () => void; onDone: () => void }) {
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

const PAUSE_REASONS = ['Almoço', 'Intervalo', 'Volto em 15 minutos', 'Fila cheia por hoje'];

/** Pausar a fila (ex.: almoço). O motivo é opcional e aparece para o cliente no app e no WhatsApp. */
export function PauseModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api('/panel/shop/queue-open', {
        method: 'PATCH',
        auth: 'staff',
        body: { open: false, pause: true, reason: reason.trim() || null },
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Pausar a fila" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Novos clientes não conseguem entrar até você abrir de novo. Quem já está na fila continua sendo atendido.
      </p>
      {error && <div className="pn-error">{error}</div>}
      <div className="chips">
        {PAUSE_REASONS.map((r) => (
          <button key={r} type="button" className={reason === r ? 'on' : ''} onClick={() => setReason(reason === r ? '' : r)}>
            {r}
          </button>
        ))}
      </div>
      <label className="pn-field">
        <span>Motivo (opcional, o cliente vê)</span>
        <input
          value={reason}
          maxLength={120}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !busy && save()}
          placeholder="Ex.: Almoço, voltamos às 13h"
          autoFocus
        />
      </label>
      <div className="pn-modal-foot">
        <button className="pn-btn outline" onClick={onClose}>Cancelar</button>
        <button className="pn-btn" disabled={busy} onClick={save}>Pausar fila</button>
      </div>
    </Modal>
  );
}

/**
 * QR Code do Pix automático. Consulta o status a cada poucos segundos: quando o Mercado Pago
 * confirma, o atendimento já foi fechado no servidor e a janela mostra "Pago".
 */
export function PixModal({
  name,
  initial,
  onClose,
  onPaid,
  onBack,
}: {
  name: string;
  initial: PixCharge;
  onClose: () => void;
  onPaid: () => void;
  onBack?: () => void;
}) {
  const [pix, setPix] = useState(initial);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (pix.status !== 'pending') return;
    const t = setInterval(async () => {
      setNow(Date.now());
      try {
        setPix(await api<PixCharge>(`/panel/pix/${pix.id}`, { auth: 'staff' }));
      } catch {
        /* tenta de novo no próximo ciclo */
      }
    }, 4000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(t);
      clearInterval(clock);
    };
  }, [pix.id, pix.status]);

  useEffect(() => {
    if (pix.status === 'paid') {
      const t = setTimeout(onPaid, 2500);
      return () => clearTimeout(t);
    }
  }, [pix.status, onPaid]);

  const left = Math.max(0, Math.floor((new Date(pix.expiresAt).getTime() - now) / 1000));
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(pix.qrCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Não deu para copiar. Selecione o código e copie manualmente.');
    }
  }

  async function cancel() {
    if (!confirm('Cancelar este Pix? O cliente não vai conseguir mais pagar este QR Code.')) return;
    setBusy(true);
    try {
      await api(`/panel/pix/${pix.id}/cancel`, { method: 'POST', auth: 'staff' });
      if (onBack) onBack();
      else onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-bg" onClick={pix.status === 'paid' ? onPaid : onClose}>
      <div className="modal pix-modal" onClick={(e) => e.stopPropagation()}>
        <h2>
          <QrCode size={20} /> Pix • {name}
        </h2>
        {pix.status === 'paid' ? (
          <div className="pix-paid" role="status">
            <CheckCircle2 size={56} />
            <strong>Pagamento confirmado!</strong>
            <span>{brl(pix.amountCents)} recebidos. Atendimento finalizado.</span>
          </div>
        ) : pix.status === 'pending' && left > 0 ? (
          <>
            <div className="pix-amount">{brl(pix.amountCents)}</div>
            {pix.qrBase64 ? (
              <img className="pix-qr" src={`data:image/png;base64,${pix.qrBase64}`} alt="QR Code do Pix" />
            ) : (
              <p className="pix-hint">Use o código copia e cola abaixo.</p>
            )}
            <p className="pix-wait">
              <span className="pix-dot" /> Aguardando pagamento · expira em {mmss}
            </p>
            <div className="pix-code">
              <input readOnly value={pix.qrCode} onFocus={(e) => e.target.select()} aria-label="Código Pix copia e cola" />
              <button className="btn sm" onClick={copy}>
                <Copy size={15} /> {copied ? 'Copiado!' : 'Copiar'}
              </button>
            </div>
            <p className="pix-hint">Mostre o QR para o cliente ou peça para ele abrir a página da barbearia no celular.</p>
          </>
        ) : (
          <p className="pix-hint">{pix.status === 'cancelled' ? 'Este Pix foi cancelado.' : 'Este Pix expirou sem pagamento.'}</p>
        )}
        {error && <div className="error" style={{ marginTop: 12 }}>{error}</div>}
        <div className="btn-row" style={{ marginTop: 14 }}>
          {pix.status === 'paid' ? (
            <button className="btn ok" onClick={onPaid}>Fechar</button>
          ) : pix.status === 'pending' && left > 0 ? (
            <>
              <button className="btn ghost" onClick={onClose}>Fechar (continua esperando)</button>
              <button className="btn ghost danger-text" disabled={busy} onClick={cancel}>Cancelar Pix</button>
            </>
          ) : (
            <>
              {onBack && <button className="btn" onClick={onBack}>Escolher outra forma</button>}
              <button className="btn ghost" onClick={onClose}>Fechar</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
