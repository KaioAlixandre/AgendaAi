import { useEffect, useRef, useState } from 'react';
import { BellRing, FlaskConical, Play } from 'lucide-react';
import { Modal } from './PanelUi';

// Química: cliente com o produto agindo enquanto o barbeiro atende a fila.

export interface ProcessingEntry {
  id: number;
  name: string;
  processingUntil: string | null;
  staff: { id: number; name: string } | null;
  items: { name: string }[];
}

const dueAt = (e: ProcessingEntry) => new Date(e.processingUntil!).getTime();
export const isDue = (e: ProcessingEntry, now: number) => dueAt(e) <= now;
export const minutesLeft = (e: ProcessingEntry, now: number) => Math.max(0, Math.ceil((dueAt(e) - now) / 60_000));

/** Relógio de 1 em 1 segundo, ligado só quando há produto agindo. */
export function useSecondClock(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

let audio: AudioContext | null = null;
function beep() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    for (const at of [0, 0.35, 0.7]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.25, audio.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + at + 0.28);
      osc.connect(gain).connect(audio.destination);
      osc.start(audio.currentTime + at);
      osc.stop(audio.currentTime + at + 0.3);
    }
  } catch {
    /* sem áudio: o aviso na tela continua */
  }
}

/** Toca na hora de retirar o produto e repete a cada minuto, por até 5 minutos. */
export function useDueAlarm(entries: ProcessingEntry[], now: number) {
  const played = useRef(new Set<string>());
  useEffect(() => {
    let ring = false;
    for (const e of entries) {
      const minute = Math.floor((now - dueAt(e)) / 60_000);
      const key = `${e.id}:${e.processingUntil}:${minute}`;
      if (minute < 0 || minute > 5 || played.current.has(key)) continue;
      played.current.add(key);
      ring = true;
    }
    if (ring) beep();
  }, [entries, now]);
}

function countdown(ms: number) {
  const s = Math.floor(Math.abs(ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function ProcessingList({
  entries,
  myId,
  now,
  busy,
  current,
  onResume,
  onAdjust,
}: {
  entries: ProcessingEntry[];
  myId: number;
  now: number;
  busy: boolean;
  /** Cliente que está comigo agora: preciso terminar antes de retomar. */
  current?: string;
  onResume: (e: ProcessingEntry) => void;
  onAdjust: (e: ProcessingEntry, delta: number) => void;
}) {
  if (!entries.length) return null;
  return (
    <section className="pn-card proc" aria-label="Produto agindo">
      <h2 className="pn-card-title"><FlaskConical size={20} /> Produto agindo</h2>
      <ul>
        {entries.map((e) => {
          const left = dueAt(e) - now;
          const due = left <= 0;
          const mine = e.staff?.id === myId;
          return (
            <li key={e.id} className={due ? 'due' : ''}>
              <div className="proc-info">
                <strong>{due && <BellRing size={18} aria-hidden="true" />} {e.name}{due && ': hora de retirar o produto'}</strong>
                <span>{e.items.map((i) => i.name).join(' + ')}{!mine && e.staff ? ` • ${e.staff.name}` : ''}</span>
              </div>
              <span className="proc-time" role="timer">{due ? `+${countdown(left)}` : countdown(left)}</span>
              <div className="proc-btns">
                {!due && <button className="pn-btn outline sm" disabled={busy} onClick={() => onAdjust(e, -5)} aria-label={`Tirar 5 minutos de ${e.name}`}>−5 min</button>}
                <button className="pn-btn outline sm" disabled={busy} onClick={() => onAdjust(e, 5)} aria-label={`Dar mais 5 minutos a ${e.name}`}>+5 min</button>
                <button className={`pn-btn sm ${due ? '' : 'outline'}`} disabled={busy || !!current} onClick={() => onResume(e)}>
                  <Play size={14} fill="currentColor" /> {mine ? 'Retomar' : 'Assumir'}
                </button>
              </div>
              {due && mine && current && <p className="proc-note">Finalize {current} para retomar aqui no painel.</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const PRESETS = [10, 20, 30, 40, 60];

/** Para um serviço sem tempo de ação cadastrado, ou uma pausa a mais. */
export function ProcessingModal({ name, onClose, onStart }: { name: string; onClose: () => void; onStart: (minutes: number) => void }) {
  const [value, setValue] = useState('30');
  const minutes = Number(value);
  const valid = minutes >= 1 && minutes <= 240;
  return (
    <Modal title={`Produto agindo • ${name}`} onClose={onClose}>
      <p className="att-muted" style={{ marginTop: 0 }}>Você fica livre para chamar o próximo, e o painel avisa na hora de retirar.</p>
      <div className="chips">
        {PRESETS.map((m) => (
          <button key={m} type="button" className={minutes === m ? 'on' : ''} onClick={() => setValue(String(m))}>{m} min</button>
        ))}
      </div>
      <label className="pn-field">
        <span>Tempo do produto (min)</span>
        <input value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" />
      </label>
      <div className="pn-modal-foot">
        <button className="pn-btn outline" onClick={onClose}>Cancelar</button>
        <button className="pn-btn" disabled={!valid} onClick={() => onStart(minutes)}>Começar a contar</button>
      </div>
    </Modal>
  );
}
