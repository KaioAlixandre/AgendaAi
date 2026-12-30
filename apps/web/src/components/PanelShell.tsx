import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Contact,
  Bell,
  LogOut,
  Megaphone,
  MoreHorizontal,
  Palette,
  Receipt,
  Scissors,
  Settings,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { api, getToken, setToken } from '../lib/api';

export interface PanelMe {
  failedMessagesToday: number;
  staff: { id: number; name: string; role: 'owner' | 'barber' };
  shop: { name: string; slug: string; primaryColor: string; logoUrl: string | null; bannerUrl: string | null; acceptedPayments: PayMethod[]; pixAuto?: boolean; pixKey?: PixKey | null };
}

export type PixKeyType = 'cpf' | 'cnpj' | 'phone' | 'email' | 'random';
export interface PixKey {
  type: PixKeyType;
  key: string;
  /** Titular, para o cliente conferir antes de pagar */
  name: string | null;
}

export type PayMethod = 'pix_manual' | 'cash' | 'debit' | 'credit';

const MeContext = createContext<PanelMe | null>(null);
export const usePanelMe = () => useContext(MeContext)!;
const RefreshContext = createContext<() => Promise<void>>(async () => {});
/** Recarrega nome, logo e cor da barbearia no menu depois de salvar nas Configurações/Temas. */
export const usePanelRefresh = () => useContext(RefreshContext);

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  ownerOnly?: boolean;
  /** Aparece na barra de baixo do celular (o resto vai em "Mais"). */
  mobile?: boolean;
}

const NAV: NavItem[] = [
  { to: '/painel', label: 'Atendimento', icon: Megaphone, mobile: true },
  { to: '/painel/caixa', label: 'Caixa', icon: Receipt, mobile: true },
  { to: '/painel/clientes', label: 'Clientes', icon: Users, mobile: true },
  { to: '/painel/servicos', label: 'Serviços e Produtos', icon: Scissors },
  { to: '/painel/barbeiros', label: 'Barbeiros', icon: Contact, ownerOnly: true },
  { to: '/painel/relatorios', label: 'Relatórios', icon: BarChart3, ownerOnly: true, mobile: true },
  { to: '/painel/pagamentos', label: 'Pagamentos', icon: Wallet, ownerOnly: true },
  { to: '/painel/temas', label: 'Temas', icon: Palette, ownerOnly: true },
  { to: '/painel/config', label: 'Configurações', icon: Settings, ownerOnly: true },
];

const ROLE_LABEL = { owner: 'Dono', barber: 'Barbeiro' } as const;

export function initials(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}

export function ShopLogo({ name, logoUrl, size = 64 }: { name: string; logoUrl?: string | null; size?: number }) {
  return logoUrl ? (
    <img className="shop-logo" src={logoUrl} alt="" style={{ width: size, height: size }} />
  ) : (
    <div className="shop-logo fallback" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {initials(name)}
    </div>
  );
}

/**
 * Moldura de todas as telas do painel: menu lateral escuro (desktop),
 * cabeçalho + barra de abas (celular) e título com ações no topo.
 */
/** Sino com o número de mensagens de WhatsApp que falharam (leva às Configurações). */
function NotifyBell({ me }: { me: PanelMe }) {
  const n = me.failedMessagesToday;
  const title = n ? `${n} mensagem(ns) de WhatsApp falharam nas últimas 24h` : 'Nenhum aviso';
  const content = (
    <>
      <Bell size={24} />
      {n > 0 && <span className="pn-bell-count">{n > 9 ? '9+' : n}</span>}
    </>
  );
  return me.staff.role === 'owner' ? (
    <Link to="/painel/config?aba=whatsapp" className="pn-bell" title={title} aria-label={title}>{content}</Link>
  ) : (
    <span className="pn-bell" title={title} aria-label={title}>{content}</span>
  );
}

/**
 * Moldura fixa do painel: menu lateral, barra do celular e os dados de quem está logado. Fica
 * montada enquanto se troca de aba; só a página dentro do Outlet muda.
 */
export function PanelLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [me, setMe] = useState<PanelMe | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [offline, setOffline] = useState(false);

  const loadMe = useCallback(async () => {
    const m = await api<PanelMe>('/panel/me', { auth: 'staff' });
    setMe(m);
    document.documentElement.style.setProperty('--primary', m.shop.primaryColor);
  }, []);

  // A cada aba confere o acesso e atualiza os dados em segundo plano, sem esconder a tela.
  useEffect(() => {
    if (!getToken('staff')) {
      navigate('/painel/login');
      return;
    }
    let alive = true;
    let retry: ReturnType<typeof setTimeout>;
    const load = () =>
      loadMe()
        .then(() => alive && setOffline(false))
        .catch(() => {
          if (!alive) return;
          // Só volta ao login se o acesso acabou. Internet fora ou servidor atualizando: tenta de novo.
          if (!getToken('staff')) return navigate('/painel/login');
          setOffline(true);
          retry = setTimeout(load, 4000);
        });
    load();
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [navigate, loadMe, pathname]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  if (!me) return <div className="pn-loading">{offline ? 'Sem conexão com o servidor. Tentando de novo…' : 'Carregando…'}</div>;

  const items = NAV.filter((i) => !i.ownerOnly || me.staff.role === 'owner');
  const mobileItems = items.filter((i) => i.mobile);
  const moreItems = items.filter((i) => !i.mobile);

  const logout = () => {
    setToken('staff', null);
    navigate('/painel/login');
  };

  return (
    <MeContext.Provider value={me}>
      <RefreshContext.Provider value={loadMe}>
      <div className="pn">
        <aside className="pn-side">
          <div className="pn-brand">
            <ShopLogo name={me.shop.name} logoUrl={me.shop.logoUrl} size={64} />
            <strong>{me.shop.name}</strong>
          </div>
          <nav className="pn-nav">
            {items.map((i) => (
              <NavLink key={i.to} to={i.to} end className={({ isActive }) => (isActive ? 'on' : '')}>
                <i.icon size={20} strokeWidth={2} />
                {i.label}
              </NavLink>
            ))}
          </nav>
          <div className="pn-user">
            <div className="pn-avatar">{initials(me.staff.name)}</div>
            <div>
              <strong>{me.staff.name}</strong>
              <small>{ROLE_LABEL[me.staff.role]}</small>
            </div>
          </div>
          <button className="pn-logout" onClick={logout}>
            <LogOut size={20} /> Sair
          </button>
        </aside>

        <Outlet />

        <nav className="pn-tabs">
          {mobileItems.map((i) => (
            <NavLink key={i.to} to={i.to} end className={({ isActive }) => (isActive ? 'on' : '')}>
              <i.icon size={22} />
              <span>{i.label}</span>
            </NavLink>
          ))}
          <button
            onClick={() => setMoreOpen(true)}
            className={moreItems.some((i) => i.to === pathname) ? 'on' : ''}
          >
            <MoreHorizontal size={22} />
            <span>Mais</span>
          </button>
        </nav>

        {moreOpen && (
          <div className="pn-sheet-bg" onClick={() => setMoreOpen(false)}>
            <div className="pn-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="pn-sheet-head">
                <strong>{me.staff.name}</strong>
                <button className="pn-icon-btn" onClick={() => setMoreOpen(false)} aria-label="Fechar">
                  <X size={20} />
                </button>
              </div>
              {moreItems.map((i) => (
                <Link key={i.to} to={i.to} onClick={() => setMoreOpen(false)}>
                  <i.icon size={20} /> {i.label}
                </Link>
              ))}
              <a href={`/tv/${me.shop.slug}`} target="_blank" rel="noreferrer">Modo TV</a>
              <button onClick={logout}>
                <LogOut size={20} /> Sair
              </button>
            </div>
          </div>
        )}
      </div>
      </RefreshContext.Provider>
    </MeContext.Provider>
  );
}

/** Página do painel, dentro do PanelLayout: título, ações e conteúdo. */
export default function PanelShell({
  title,
  subtitle,
  mobileTitle,
  titleExtra,
  actions,
  mobileHeaderExtra,
  children,
}: {
  title: string;
  /** Linha de apoio abaixo do título. */
  subtitle?: string;
  /** Mostra título e subtítulo também no celular (abaixo do cabeçalho). */
  mobileTitle?: boolean;
  /** Ao lado do título (ex.: selo "Fila aberta"). */
  titleExtra?: ReactNode;
  /** Botões à direita do topo (desktop). */
  actions?: ReactNode;
  /** Ao lado do nome da barbearia no cabeçalho do celular. */
  mobileHeaderExtra?: ReactNode;
  children: (me: PanelMe) => ReactNode;
}) {
  const me = usePanelMe();
  useEffect(() => {
    document.title = `${title} · ${me.shop.name}`;
  }, [title, me.shop.name]);

  return (
    <main className="pn-main">
      {/* Cabeçalho só do celular */}
      <header className="pn-mhead">
        <ShopLogo name={me.shop.name} logoUrl={me.shop.logoUrl} size={44} />
        <strong>{me.shop.name}</strong>
        <div className="grow" />
        {mobileHeaderExtra ?? <NotifyBell me={me} />}
      </header>
      {mobileTitle && (
        <div className="pn-mtitle">
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      )}

      {/* Topo do desktop */}
      <header className="pn-top">
        <div className="pn-top-title">
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {titleExtra}
        <div className="grow" />
        {actions ?? (
          <>
            <NotifyBell me={me} />
            <span className="pn-top-sep" />
            <span className="pn-top-shop">
              <ShopLogo name={me.shop.name} logoUrl={me.shop.logoUrl} size={40} />
              {me.shop.name}
            </span>
          </>
        )}
      </header>

      <div className="pn-content">{children(me)}</div>
    </main>
  );
}

/** Tela provisória para as abas que ainda vão ser construídas. */
export function ComingSoon({ title, text }: { title: string; text: string }) {
  return (
    <PanelShell title={title}>
      {() => (
        <div className="pn-card pn-empty">
          <h2>{title}</h2>
          <p>{text}</p>
        </div>
      )}
    </PanelShell>
  );
}
