import { useState, type ReactNode } from 'react';

/** Mensagem de sucesso/erro de cada bloco das Configurações. */
export function useFeedback() {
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
  const view: ReactNode = msg ? <div className={msg.ok ? 'pn-success' : 'pn-error'}>{msg.text}</div> : null;
  return { run, view, clear: () => setMsg(null) };
}

export function CardHead({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="cfg-head">
      <span className="cfg-head-icon">{icon}</span>
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
    </div>
  );
}

export function Switch({ on, label, onClick, disabled }: { on: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch lg ${on ? 'on' : ''}`} onClick={onClick} disabled={disabled}>
      <span />
    </button>
  );
}
