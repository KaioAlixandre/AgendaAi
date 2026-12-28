import { useState } from 'react';
import { Check, Megaphone, MessageCircle, RotateCcw } from 'lucide-react';

const QUEUE = [
  { name: 'Marcos Vinícius', service: 'Corte + Barba' },
  { name: 'Felipe Santos', service: 'Corte' },
  { name: 'Carlos Eduardo', service: 'Corte' },
];

/** O que o Carlos vê a cada "Chamar próximo". Os textos seguem os modelos padrão de mensagem. */
const STEPS = [
  { pos: '3º', wait: 'Espera estimada: ~50 min', msg: 'Olá, Carlos! Você entrou na fila da Barbearia do Zé. Posição: 3º' },
  { pos: '2º', wait: 'Espera estimada: ~20 min', msg: 'Carlos, sua vez está chegando na Barbearia do Zé! Já pode ir voltando.' },
  { pos: '1º', wait: 'Você é o próximo', msg: null },
  { pos: 'Sua vez', wait: 'Zé Carlos está te chamando', msg: 'Carlos, é a sua vez na Barbearia do Zé! Pode vir.' },
];

export default function QueueDemo() {
  const [step, setStep] = useState(0);
  const now = STEPS[step];
  const done = step === STEPS.length - 1;
  const messages = STEPS.slice(0, step + 1).flatMap((s) => (s.msg ? [s.msg] : []));

  return (
    <div className="qd">
      <section className="qd-panel" aria-label="Demonstração: painel da barbearia">
        <h2>No balcão</h2>
        <ol>
          {QUEUE.map((c, i) => {
            const state = i < step - 1 ? 'done' : i === step - 1 ? 'called' : 'waiting';
            return (
              <li key={c.name} className={state}>
                <span className="qd-pos">{state === 'waiting' ? i - step + 1 : state === 'called' ? <Megaphone size={18} aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}</span>
                <span className="qd-who"><b>{c.name}</b><small>{c.service}</small></span>
                <span className="qd-tag">{{ done: 'Atendido', called: 'Chamado', waiting: 'Aguardando' }[state]}</span>
              </li>
            );
          })}
        </ol>
        <button className="lp-btn block" onClick={() => setStep(done ? 0 : step + 1)}>
          {done ? <RotateCcw size={20} aria-hidden="true" /> : <Megaphone size={20} aria-hidden="true" />}
          {done ? 'Recomeçar' : 'Chamar próximo'}
        </button>
      </section>

      <section className={`qd-phone${done ? ' turn' : ''}`} aria-label="Demonstração: celular do cliente">
        <h2>No celular do Carlos</h2>
        <div className="qd-now" aria-live="polite">
          <strong key={step}>{now.pos}</strong>
          <span>{now.wait}</span>
        </div>
        <div className="qd-msg" key={messages.length} aria-live="polite">
          <small><MessageCircle size={14} aria-hidden="true" /> WhatsApp</small>
          {messages[messages.length - 1]}
        </div>
      </section>
    </div>
  );
}
