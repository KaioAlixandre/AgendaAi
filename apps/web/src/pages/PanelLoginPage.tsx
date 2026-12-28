import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import { api, restoreSession, setToken } from '../lib/api';

export default function PanelLoginPage() {
  const navigate = useNavigate();
  const [slug, setSlug] = useState(localStorage.getItem('agendaai.lastSlug') ?? '');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Já logado neste aparelho: vai direto para o painel.
  useEffect(() => {
    restoreSession('staff').then((ok) => ok && navigate('/painel', { replace: true }));
  }, [navigate]);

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
    <AuthShell title="Entrar no painel">
      {error && <div className="error" role="alert">{error}</div>}
      <form onSubmit={submit}>
        <label className="field">
          <span>Código da barbearia</span>
          <input
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="minha-barbearia"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </label>
        <label className="field">
          <span>Seu telefone (com DDD)</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" required />
        </label>
        <label className="field">
          <span>Senha</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        <button className="lp-btn block" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <p className="au-alt">Ainda não usa o Filux? <Link to="/cadastrar">Cadastrar barbearia</Link></p>
    </AuthShell>
  );
}
