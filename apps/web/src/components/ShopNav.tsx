import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Home, LogOut, Menu, Scissors, ShoppingBag, ShoppingCart, Store, UserRound, X } from 'lucide-react';

export type TabId = 'inicio' | 'servicos' | 'produtos' | 'sobre' | 'carrinho' | 'perfil';
export const TAB_IDS: TabId[] = ['inicio', 'servicos', 'produtos', 'sobre', 'carrinho', 'perfil'];

/** Endereço de uma aba da página da barbearia. */
export const tabUrl = (slug: string, tab: TabId) => `/b/${slug}${tab === 'inicio' ? '' : `?aba=${tab}`}`;

export function shopInitials(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? (p[p.length - 1][0] ?? '') : '')).toUpperCase();
}

const PAGES = [
  { id: 'inicio', label: 'Início', icon: Home },
  { id: 'servicos', label: 'Serviços', icon: Scissors },
  { id: 'produtos', label: 'Produtos', icon: ShoppingBag },
  { id: 'sobre', label: 'Sobre a barbearia', icon: Store },
] as const;

interface NavProps {
  slug: string;
  tab: TabId;
  logged: boolean;
  cartCount: number;
}

/** Topo fixo: logo, nome e menu (três risquinhos no celular, links no computador). */
export function ShopTopBar({
  slug,
  tab,
  logged,
  cartCount,
  name,
  logoUrl,
  customer,
  onLogout,
}: NavProps & { name: string; logoUrl: string | null; customer: { name: string } | null; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const out = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', out);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', out);
    };
  }, [open]);

  const login = `/b/${slug}/entrar?aba=${tab}`;
  const link = (id: TabId) => ({ to: tabUrl(slug, id), className: id === tab ? 'on' : '', onClick: close });

  return (
    <header className="sn-top" ref={ref}>
      <div className="sn-bar">
        <Link to={tabUrl(slug, 'inicio')} className="sn-logo" onClick={close} aria-label="Início">
          {logoUrl ? <img src={logoUrl} alt="" /> : <span>{shopInitials(name) || <Scissors size={20} />}</span>}
        </Link>
        <strong className="sn-name">{name}</strong>
        <nav className="sn-links" aria-label="Páginas">
          {PAGES.map((p) => (
            <Link key={p.id} {...link(p.id)}>{p.label}</Link>
          ))}
        </nav>
        <div className="sn-actions">
          <Link to={tabUrl(slug, 'carrinho')} className={`sn-icon wide ${tab === 'carrinho' ? 'on' : ''}`} onClick={close} aria-label={`Carrinho, ${cartCount} itens`}>
            <ShoppingCart size={20} />
            {cartCount > 0 && <i>{cartCount > 9 ? '9+' : cartCount}</i>}
          </Link>
          {logged ? (
            <Link to={tabUrl(slug, 'perfil')} className="sn-user wide" onClick={close}>
              <UserRound size={18} /> {customer?.name.split(' ')[0] ?? 'Perfil'}
            </Link>
          ) : (
            <Link to={login} className="sn-user wide" onClick={close}>Entrar</Link>
          )}
          <button className="sn-icon menu" onClick={() => setOpen(!open)} aria-label={open ? 'Fechar menu' : 'Abrir menu'} aria-expanded={open}>
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {open && (
        <div className="sn-menu">
          {PAGES.map((p) => (
            <Link key={p.id} {...link(p.id)}><p.icon size={19} /> {p.label}</Link>
          ))}
          <hr />
          {logged ? (
            <>
              {customer && (
                <div className="sn-who">
                  <span>{shopInitials(customer.name)}</span>
                  <div><b>{customer.name}</b><small>Cliente</small></div>
                </div>
              )}
              <Link {...link('perfil')}><UserRound size={19} /> Meu perfil e pedidos</Link>
              <button className="out" onClick={() => { close(); onLogout(); }}><LogOut size={19} /> Sair</button>
            </>
          ) : (
            <>
              <Link to={login} className="center" onClick={close}>Entrar</Link>
              <Link to={`${login}&modo=criar`} className="cta" onClick={close}>Criar conta</Link>
            </>
          )}
        </div>
      )}
    </header>
  );
}

/** Rodapé com as abas, só no celular. */
export function ShopTabBar({ slug, tab, logged, cartCount }: NavProps) {
  const items = [
    { id: 'inicio', label: 'Início', icon: Home },
    { id: 'servicos', label: 'Serviços', icon: Scissors },
    { id: 'produtos', label: 'Produtos', icon: ShoppingBag },
    { id: 'carrinho', label: 'Carrinho', icon: ShoppingCart },
    { id: 'perfil', label: logged ? 'Perfil' : 'Login', icon: UserRound },
  ] as const;
  return (
    <nav className="sn-tabs" aria-label="Abas">
      {items.map((t) => (
        <Link
          key={t.id}
          to={t.id === 'perfil' && !logged ? `/b/${slug}/entrar?aba=perfil` : tabUrl(slug, t.id)}
          className={t.id === tab ? 'on' : ''}
          aria-current={t.id === tab ? 'page' : undefined}
        >
          <span>
            <t.icon size={22} strokeWidth={t.id === tab ? 2.5 : 2} />
            {t.id === 'carrinho' && cartCount > 0 && <i>{cartCount > 9 ? '9+' : cartCount}</i>}
          </span>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
