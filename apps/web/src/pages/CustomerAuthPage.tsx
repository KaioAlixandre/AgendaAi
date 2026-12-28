import { useEffect, useMemo, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, Lock, Phone, Scissors, UserRound } from 'lucide-react';
import { api, getToken, setToken } from '../lib/api';
import type { PublicShop } from '../lib/types';
import { ShopTabBar, ShopTopBar, TAB_IDS, tabUrl } from '../components/ShopNav';
import '../shop.css';
import '../customer-auth.css';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

const TITLE: Record<Mode, string> = {
  login: 'Entre na sua conta',
  register: 'Crie sua conta',
  forgot: 'Recuperar senha',
  reset: 'Crie uma nova senha',
};
const SUBMIT: Record<Mode, string> = {
  login: 'Entrar',
  register: 'Criar conta',
  forgot: 'Enviar código no WhatsApp',
  reset: 'Salvar nova senha e entrar',
};

/** (11) 91234-5678, formatado enquanto digita. Aceita número colado com +55. */
function maskPhone(v: string) {
  let d = v.replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d;
  const cut = d.length > 10 ? 7 : 6;
  return `(${d.slice(0, 2)}) ${d.slice(2, cut)}${d.length > cut ? `-${d.slice(cut)}` : ''}`;
}

/** Itens no carrinho salvo por ShopPage neste navegador. */
function savedCartCount(slug: string) {
  try {
    const c = JSON.parse(localStorage.getItem(`agendaai.cart.${slug}`) ?? '{}');
    return (c.services?.length ?? 0) + Object.values<number>(c.products ?? {}).reduce((a, b) => a + b, 0);
  } catch {
    return 0;
  }
}

function Field({ id, label, icon, end, ...input }: { id: string; label: string; icon: ReactNode; end?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="ca-field">
      <label htmlFor={id}>{label}</label>
      <div className="ca-input">
        {icon}
        <input id={id} {...input} />
        {end}
      </div>
    </div>
  );
}

export default function CustomerAuthPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  // Volta para a aba da barbearia de onde o cliente veio (?aba=...)
  const [params] = useSearchParams();
  const back = tabUrl(slug!, TAB_IDS.find((t) => t === params.get('aba')) ?? 'inicio');
  const wantsRegister = params.get('modo') === 'criar';
  const cartCount = useMemo(() => savedCartCount(slug!), [slug]);
  const [shop, setShop] = useState<PublicShop['shop'] | null>(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<Mode>(wantsRegister ? 'register' : 'login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  // Logo, nome e cor da barbearia. Se falhar, o formulário aparece mesmo assim.
  useEffect(() => {
    let alive = true;
    api<PublicShop>(`/shops/${slug}`)
      .then((r) => {
        if (!alive) return;
        document.documentElement.style.setProperty('--primary', r.shop.primaryColor);
        setShop(r.shop);
      })
      .catch(() => {})
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [slug]);

  useEffect(() => {
    document.title = shop ? `${TITLE[mode]} · ${shop.name}` : TITLE[mode];
  }, [mode, shop]);

  // Já logado neste aparelho: não pede a senha de novo.
  useEffect(() => {
    if (getToken('customer')) navigate(back, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Menu do topo: "Criar conta" e "Entrar" trocam o formulário sem sair da página.
  useEffect(() => go(wantsRegister ? 'register' : 'login'), [wantsRegister]);

  function go(m: Mode) {
    setMode(m);
    setError('');
    setInfo('');
    setPassword('');
    setCode('');
    setShow(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'forgot') {
        await api('/auth/customer/forgot', { method: 'POST', body: { slug, phone } });
        go('reset');
        setInfo('Se este WhatsApp tiver cadastro, você vai receber um código de 6 números em instantes.');
        return;
      }
      const body =
        mode === 'login' ? { phone, password } : mode === 'register' ? { name, phone, password } : { phone, code, password };
      const r = await api<{ token: string }>(`/auth/customer/${mode}`, { method: 'POST', body });
      setToken('customer', r.token, mode !== 'login' || remember);
      navigate(back);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <div className="ca ca-loading">Carregando…</div>;

  return (
    <div className="sp ca">
      <ShopTopBar slug={slug!} tab="perfil" logged={false} cartCount={cartCount} name={shop?.name ?? ''} logoUrl={shop?.logoUrl ?? null} customer={null} onLogout={() => {}} />

      <main className="ca-main">
        <div className="ca-logo">{shop?.logoUrl ? <img src={shop.logoUrl} alt="" /> : <Scissors size={30} />}</div>
        <h1>{TITLE[mode]}</h1>
        {(mode === 'forgot' || mode === 'reset') && (
          <p className="ca-sub">
            {mode === 'forgot' ? 'Enviamos um código de 6 números para o seu WhatsApp.' : 'Digite o código que chegou no seu WhatsApp.'}
          </p>
        )}

        <form className="ca-card" onSubmit={submit}>
          {error && <div className="ca-alert error" role="alert">{error}</div>}
          {info && <div className="ca-alert ok" role="status">{info}</div>}

          {mode === 'register' && (
            <Field id="ca-name" label="Nome" icon={<UserRound size={20} />} value={name} onChange={(e) => setName(e.target.value)}
              autoComplete="name" placeholder="Seu nome" minLength={2} required />
          )}
          <Field id="ca-phone" label="WhatsApp" icon={<Phone size={20} />} type="tel" value={phone}
            onChange={(e) => setPhone(maskPhone(e.target.value))} autoComplete="tel" placeholder="(00) 00000-0000" required disabled={mode === 'reset'} />
          {mode === 'reset' && (
            <Field id="ca-code" label="Código recebido" icon={<KeyRound size={20} />} value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric"
              autoComplete="one-time-code" placeholder="000000" required />
          )}
          {mode !== 'forgot' && (
            <Field id="ca-pass" label={mode === 'reset' ? 'Nova senha' : 'Senha'} icon={<Lock size={20} />}
              type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder={mode === 'login' ? 'Sua senha' : 'Pelo menos 4 caracteres'}
              minLength={mode === 'login' ? undefined : 4} required
              end={
                <button type="button" className="ca-eye" onClick={() => setShow(!show)} aria-label={show ? 'Esconder senha' : 'Mostrar senha'}>
                  {show ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              } />
          )}

          {mode === 'login' && (
            <div className="ca-row">
              <label className="ca-check">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Lembrar de mim
              </label>
              <button type="button" className="ca-link" onClick={() => go('forgot')}>Esqueceu sua senha?</button>
            </div>
          )}

          <button className="ca-submit" disabled={busy}>{busy ? 'Aguarde…' : SUBMIT[mode]}</button>

          {mode === 'login' && (
            <p className="ca-switch">Ou <button type="button" className="ca-link" onClick={() => go('register')}>crie uma nova conta</button></p>
          )}
          {mode === 'register' && (
            <p className="ca-switch">Já tem cadastro? <button type="button" className="ca-link" onClick={() => go('login')}>Entre na sua conta</button></p>
          )}

          {(mode === 'forgot' || mode === 'reset') && (
            <div className="ca-row center">
              {mode === 'reset' && (
                <button type="button" className="ca-link" onClick={() => go('forgot')}>Não recebi, enviar de novo</button>
              )}
              <button type="button" className="ca-link" onClick={() => go('login')}>Voltar para o login</button>
            </div>
          )}
          {mode === 'register' && (
            <p className="ca-fine">Ao criar a conta, você aceita receber mensagens no WhatsApp sobre sua posição na fila.</p>
          )}
        </form>
      </main>
      <ShopTabBar slug={slug!} tab="perfil" logged={false} cartCount={cartCount} />
    </div>
  );
}
