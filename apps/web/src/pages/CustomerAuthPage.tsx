import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, setToken } from '../lib/api';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

export default function CustomerAuthPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  function go(m: Mode) {
    setMode(m);
    setError('');
    setInfo('');
    setPassword('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'forgot') {
        await api('/auth/customer/forgot', { method: 'POST', body: { slug, phone } });
        setMode('reset');
        setInfo('Se este WhatsApp tiver cadastro, você vai receber um código de 6 números em instantes.');
        return;
      }
      const path = { login: 'login', register: 'register', reset: 'reset' }[mode];
      const body =
        mode === 'login'
          ? { phone, password }
          : mode === 'register'
            ? { name, phone, password }
            : { phone, code, password };
      const r = await api<{ token: string }>(`/auth/customer/${path}`, { method: 'POST', body });
      setToken('customer', r.token);
      navigate(`/b/${slug}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const submitLabel = {
    login: 'Entrar',
    register: 'Criar conta',
    forgot: 'Enviar código no WhatsApp',
    reset: 'Salvar nova senha e entrar',
  }[mode];

  return (
    <div className="page">
      <p><Link to={`/b/${slug}`} className="muted">← Voltar</Link></p>
      <div className="card">
        {mode === 'login' || mode === 'register' ? (
          <div className="tabs">
            <button className={mode === 'login' ? 'on' : ''} onClick={() => go('login')}>Entrar</button>
            <button className={mode === 'register' ? 'on' : ''} onClick={() => go('register')}>Criar conta</button>
          </div>
        ) : (
          <h2>Recuperar senha</h2>
        )}
        {error && <div className="error">{error}</div>}
        {info && <div className="success" style={{ marginBottom: 12 }}>{info}</div>}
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
              disabled={mode === 'reset'}
            />
          </label>
          {mode === 'reset' && (
            <label className="field">
              <span>Código recebido</span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                required
              />
            </label>
          )}
          {mode !== 'forgot' && (
            <label className="field">
              <span>{mode === 'reset' ? 'Nova senha' : 'Senha'}</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
              />
            </label>
          )}
          <button className="btn block" disabled={busy}>{submitLabel}</button>
        </form>

        <div style={{ marginTop: 14, textAlign: 'center' }}>
          {mode === 'login' && (
            <button className="link-btn" onClick={() => go('forgot')}>Esqueci minha senha</button>
          )}
          {mode === 'reset' && (
            <button className="link-btn" onClick={() => go('forgot')}>Não recebi, enviar de novo</button>
          )}
          {(mode === 'forgot' || mode === 'reset') && (
            <>
              {' '}
              <button className="link-btn" onClick={() => go('login')}>Voltar para o login</button>
            </>
          )}
        </div>
        {mode === 'register' && (
          <p className="muted" style={{ fontSize: '.8rem', marginTop: 12 }}>
            Ao criar a conta, você aceita receber mensagens no WhatsApp sobre sua posição na fila.
          </p>
        )}
      </div>
    </div>
  );
}
