import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

type GoogleId = {
  initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void;
  renderButton(el: HTMLElement, o: Record<string, string | number>): void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

/** O Google recusa login dentro do navegador embutido do Instagram, Facebook e afins. */
const EMBEDDED = /Instagram|FBAN|FBAV|FB_IAB|; wv\)/i.test(navigator.userAgent);

let script: Promise<void> | null = null;
function loadGoogle() {
  script ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      script = null;
      s.remove();
      reject(new Error('Google indisponível'));
    };
    document.head.append(s);
  });
  return script;
}

/**
 * Botão oficial "Continuar com o Google", com o divisor "ou". Some por completo se o login com o
 * Google não estiver configurado no servidor ou não carregar; o login com WhatsApp continua igual.
 */
export default function GoogleButton({ onCredential }: { onCredential: (credential: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef(onCredential);
  cb.current = onCredential;
  const [clientId, setClientId] = useState<string | null>(null);

  useEffect(() => {
    if (EMBEDDED) return;
    let alive = true;
    api<{ clientId: string | null }>('/auth/google')
      .then(async (r) => {
        if (!r.clientId) return;
        await loadGoogle();
        if (alive) setClientId(r.clientId);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = box.current;
    const id = window.google?.accounts.id;
    if (!clientId || !el || !id) return;
    id.initialize({ client_id: clientId, callback: (r) => cb.current(r.credential) });
    el.replaceChildren();
    id.renderButton(el, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      shape: 'pill',
      text: 'continue_with',
      locale: 'pt-BR',
      logo_alignment: 'center',
      width: Math.min(400, Math.max(200, Math.floor(el.clientWidth))),
    });
  }, [clientId]);

  if (!clientId) return null;
  return (
    <div className="ca-google">
      <div className="ca-or"><span>ou</span></div>
      <div className="ca-google-btn" ref={box} />
    </div>
  );
}
