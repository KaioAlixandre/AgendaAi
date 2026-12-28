import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import { api, setToken } from '../lib/api';

export default function RegisterShopPage() {
  const [form, setForm] = useState({ shopName: '', ownerName: '', phone: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [slug, setSlug] = useState('');

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ token: string; shop: { slug: string } }>('/auth/shop/register', {
        method: 'POST',
        body: form,
      });
      setToken('staff', r.token);
      localStorage.setItem('agendaai.lastSlug', r.shop.slug);
      setSlug(r.shop.slug);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (slug) {
    return (
      <AuthShell title="Barbearia cadastrada" lead="Guarde estes dois dados. O código é pedido sempre que você ou sua equipe forem entrar.">
        <dl className="au-codes">
          <div><dt>Código da barbearia</dt><dd>{slug}</dd></div>
          <div><dt>Link para os clientes</dt><dd>{window.location.host}/b/{slug}</dd></div>
        </dl>
        <Link className="lp-btn block" to="/painel/servicos">Cadastrar meus serviços</Link>
        <p className="au-alt"><Link to="/painel">Ir para o painel</Link></p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Cadastrar barbearia" lead="Você entra como dono e adiciona os barbeiros depois.">
      {error && <div className="error" role="alert">{error}</div>}
      <form onSubmit={submit}>
        <label className="field">
          <span>Nome da barbearia</span>
          <input value={form.shopName} onChange={set('shopName')} autoComplete="organization" minLength={2} maxLength={80} required />
        </label>
        <label className="field">
          <span>Seu nome</span>
          <input value={form.ownerName} onChange={set('ownerName')} autoComplete="name" minLength={2} maxLength={80} required />
        </label>
        <label className="field">
          <span>Seu telefone (com DDD)</span>
          <input value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" placeholder="(11) 91234-5678" required />
        </label>
        <label className="field">
          <span>Senha (mínimo de 6 caracteres)</span>
          <input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" minLength={6} maxLength={100} required />
        </label>
        <button className="lp-btn block" disabled={busy}>{busy ? 'Cadastrando…' : 'Cadastrar barbearia'}</button>
      </form>
      <p className="au-alt">Já tem cadastro? <Link to="/painel/login">Entrar</Link></p>
    </AuthShell>
  );
}
