import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, setToken } from '../lib/api';

export default function CustomerAuthPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ token: string }>(`/auth/customer/${mode}`, {
        method: 'POST',
        body: mode === 'login' ? { phone, password } : { name, phone, password },
      });
      setToken('customer', r.token);
      navigate(`/b/${slug}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <p><Link to={`/b/${slug}`} className="muted">← Voltar</Link></p>
      <div className="card">
        <div className="tabs">
          <button className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>Entrar</button>
          <button className={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')}>Criar conta</button>
        </div>
        {error && <div className="error">{error}</div>}
        <form onSubmit={submit}>
          {mode === 'register' && (
            <label className="field">
              <span>Nome</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </label>
          )}
          <label className="field">
            <span>WhatsApp (com DDD)</span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              autoComplete="tel"
              placeholder="(11) 91234-5678"
              required
            />
          </label>
          <label className="field">
            <span>Senha</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
            />
          </label>
          <button className="btn block" disabled={busy}>
            {mode === 'login' ? 'Entrar' : 'Criar conta'}
          </button>
        </form>
        {mode === 'register' && (
          <p className="muted" style={{ fontSize: '.8rem', marginTop: 12 }}>
            Ao criar a conta, você aceita receber mensagens no WhatsApp sobre sua posição na fila.
          </p>
        )}
      </div>
    </div>
  );
}
