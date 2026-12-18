import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, setToken } from '../lib/api';

export default function PanelLoginPage() {
  const navigate = useNavigate();
  const [slug, setSlug] = useState(localStorage.getItem('agendaai.lastSlug') ?? '');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ token: string }>('/auth/staff/login', {
        method: 'POST',
        body: { slug: slug.trim(), phone, password },
      });
      setToken('staff', r.token);
      localStorage.setItem('agendaai.lastSlug', slug.trim());
      navigate('/painel');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="header"><div className="logo-fallback">A</div><h1>AgendaAi • Painel</h1></div>
      <div className="card">
        {error && <div className="error">{error}</div>}
        <form onSubmit={submit}>
          <label className="field">
            <span>Código da barbearia</span>
            <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="minha-barbearia" required />
          </label>
          <label className="field">
            <span>Seu telefone</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" required />
          </label>
          <label className="field">
            <span>Senha</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <button className="btn block" disabled={busy}>Entrar</button>
        </form>
      </div>
    </div>
  );
}
