import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Armchair,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Droplet,
  Eye,
  MapPin,
  Minus,
  Package,
  PauseCircle,
  Plus,
  QrCode,
  Scissors,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import { api, brl, getToken, ord, setToken } from '../lib/api';
import { useShopEvents } from '../lib/socket';
import type { MyEntry, MyOrder, PublicProduct, PublicQueue, PublicShop, Service } from '../lib/types';
import ServicePicker from '../components/ServicePicker';
import CustomerProfile, { DoneServices, PendingOrders } from '../components/CustomerProfile';
import { ShopTabBar, ShopTopBar, TAB_IDS, shopInitials, tabUrl, type TabId } from '../components/ShopNav';
import '../shop.css';

// ------------------------------------------------------------------ apoio

/** Acessos já registrados nesta carga da página (o React em desenvolvimento roda o efeito duas vezes). */
const visitSent = new Set<string>();

/** Id aleatório deste navegador, só para contar visitantes únicos no relatório. */
function visitorId() {
  const KEY = 'agendaai.visitor';
  let id = localStorage.getItem(KEY);
  if (!id || !/^[a-zA-Z0-9-]{8,40}$/.test(id)) {
    id = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(KEY, id);
  }
  return id;
}

interface Cart {
  services: number[];
  /** productId -> quantidade */
  products: Record<number, number>;
}
const EMPTY_CART: Cart = { services: [], products: {} };

/** O carrinho fica salvo no navegador: sobrevive ao login e a recarregar a página. */
function useCart(slug: string | undefined) {
  const key = `agendaai.cart.${slug}`;
  const [cart, setCart] = useState<Cart>(() => {
    try {
      const c = JSON.parse(localStorage.getItem(key) ?? '');
      return { services: Array.isArray(c.services) ? c.services : [], products: c.products && typeof c.products === 'object' ? c.products : {} };
    } catch {
      return EMPTY_CART;
    }
  });
  useEffect(() => {
    if (cart.services.length || Object.keys(cart.products).length) localStorage.setItem(key, JSON.stringify(cart));
    else localStorage.removeItem(key);
  }, [key, cart]);
  return [cart, setCart] as const;
}

const WEEK = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/** Ícone do serviço quando não há foto. */
function serviceIcon(name: string, size = 30) {
  const n = name.toLowerCase();
  if (n.includes('sobrancelha')) return <Eye size={size} />;
  if (/pigment|tintura|luzes|platinad|color/.test(n)) return <Droplet size={size} />;
  if (/hidrata|limpeza|relax|progressiva|massag/.test(n)) return <Sparkles size={size} />;
  if (n.includes('barba') && !n.includes('corte')) return <UserRound size={size} />;
  return <Scissors size={size} />;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ------------------------------------------------------------------ página

export default function ShopPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  // A aba fica no endereço (?aba=produtos): dá para voltar, recarregar e compartilhar.
  const [params, setParams] = useSearchParams();
  const tab: TabId = TAB_IDS.find((t) => t === params.get('aba')) ?? 'inicio';
  const [data, setData] = useState<PublicShop | null>(null);
  const [me, setMe] = useState<MyEntry | null>(null);
  const [orders, setOrders] = useState<MyOrder[]>([]);
  const [logged, setLogged] = useState(!!getToken('customer'));
  const [customer, setCustomer] = useState<{ name: string; phone: string } | null>(null);
  const [cart, setCart] = useCart(slug);
  const [editing, setEditing] = useState(false);
  const [editSel, setEditSel] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [notFound, setNotFound] = useState(false);

  const loadShop = useCallback(
    () =>
      api<PublicShop>(`/shops/${slug}`)
        .then(setData)
        .catch(() => setNotFound(true)),
    [slug],
  );

  const loadMine = useCallback(async () => {
    if (!getToken('customer')) {
      setMe(null);
      setOrders([]);
      return;
    }
    try {
      const [q, o] = await Promise.all([
        api<{ entry: MyEntry | null }>(`/shops/${slug}/queue/me`, { auth: 'customer' }),
        api<{ orders: MyOrder[] }>(`/shops/${slug}/orders/me`, { auth: 'customer' }),
      ]);
      setMe(q.entry);
      setOrders(o.orders);
    } catch {
      setLogged(!!getToken('customer'));
    }
  }, [slug]);

  useEffect(() => {
    loadShop();
    loadMine();
  }, [loadShop, loadMine]);

  useEffect(() => {
    // Registro de acesso para o relatório; falha aqui não atrapalha o cliente.
    if (!slug || visitSent.has(slug)) return;
    visitSent.add(slug);
    api(`/shops/${slug}/visit`, { method: 'POST', body: { visitorId: visitorId() } }).catch(() => {});
  }, [slug]);

  useEffect(() => {
    if (!logged) return setCustomer(null);
    api<{ name: string; phone: string }>('/customer/me', { auth: 'customer' })
      .then(setCustomer)
      .catch(() => setLogged(!!getToken('customer')));
  }, [logged]);

  // Trocar de aba volta para o topo; o aviso de sucesso só vale na aba em que apareceu.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    return () => {
      setNotice('');
      setError('');
    };
  }, [tab]);

  useShopEvents(slug, (queue: PublicQueue) => {
    setData((d) => (d ? { ...d, queue } : d));
    loadMine();
  }, () => {
    loadShop();
    loadMine();
  });

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Quem já está na fila troca serviços pelo "Trocar serviços": o carrinho fica só com produtos.
  const inQueueNow = !!me;
  useEffect(() => {
    if (inQueueNow) setCart((c) => (c.services.length ? { ...c, services: [] } : c));
  }, [inQueueNow, setCart]);

  // Itens do carrinho que ainda existem no cardápio (algo pode ter saído desde que foi salvo).
  const lines = useMemo(() => {
    if (!data) return { services: [] as Service[], products: [] as { p: PublicProduct; qty: number }[] };
    return {
      services: data.services.filter((s) => cart.services.includes(s.id)),
      products: data.products
        .filter((p) => cart.products[p.id] > 0)
        .map((p) => ({ p, qty: Math.min(cart.products[p.id], Math.max(p.stockQty, 0)) }))
        .filter((l) => l.qty > 0),
    };
  }, [data, cart]);

  if (notFound) return <div className="sp-state">Barbearia não encontrada.</div>;
  if (!data) return <div className="sp-state">Carregando…</div>;

  const { shop, services, products, queue } = data;
  const today = new Date().getDay();
  const todayHours = data.hours?.[today];
  const inQueue = !!me;

  const toggleService = (id: number) =>
    setCart((c) => ({ ...c, services: c.services.includes(id) ? c.services.filter((x) => x !== id) : [...c.services, id] }));
  const setQty = (p: PublicProduct, qty: number) =>
    setCart((c) => {
      const { [p.id]: _, ...rest } = c.products;
      const q = Math.max(0, Math.min(qty, p.stockQty, 20));
      return { ...c, products: q ? { ...rest, [p.id]: q } : rest };
    });

  const svcTotal = lines.services.reduce((s, x) => s + x.priceCents, 0);
  const prodTotal = lines.products.reduce((s, l) => s + l.p.priceCents * l.qty, 0);
  const prodCount = lines.products.reduce((s, l) => s + l.qty, 0);
  const minutes = lines.services.reduce((s, x) => s + x.durationMin, 0);
  const hasServices = lines.services.length > 0;
  const hasProducts = prodCount > 0;
  const cartEmpty = !hasServices && !hasProducts;

  /** Login obrigatório para entrar na fila ou pedir: o carrinho fica salvo. */
  const requireLogin = () => {
    if (getToken('customer')) return false;
    navigate(`/b/${slug}/entrar?aba=${tab}`);
    return true;
  };

  const checkout = () =>
    run(async () => {
      if (requireLogin()) return;
      const productLines = lines.products.map((l) => ({ productId: l.p.id, qty: l.qty }));
      let done: string;
      if (hasServices) {
        const r = await api<{ entry: MyEntry }>(`/shops/${slug}/queue`, {
          method: 'POST',
          auth: 'customer',
          body: { serviceIds: lines.services.map((s) => s.id), products: productLines },
        });
        setMe(r.entry);
        done = hasProducts ? 'Você entrou na fila! Os produtos serão cobrados junto com o atendimento.' : 'Você entrou na fila!';
      } else {
        await api(`/shops/${slug}/orders`, { method: 'POST', auth: 'customer', body: { items: productLines } });
        done = 'Pedido feito! Retire e pague na barbearia.';
      }
      setCart(EMPTY_CART);
      await Promise.all([loadMine(), loadShop()]);
      // A fila é acompanhada em Serviços; os pedidos, no Início. O aviso entra depois da troca de aba.
      navigate(tabUrl(slug!, hasServices ? 'servicos' : 'inicio'));
      setTimeout(() => setNotice(done), 50);
    });

  const saveServices = () =>
    run(async () => {
      const r = await api<{ entry: MyEntry }>(`/shops/${slug}/queue/me`, {
        method: 'PUT',
        body: { serviceIds: editSel },
        auth: 'customer',
      });
      setMe(r.entry);
      setEditing(false);
    });

  const leave = () =>
    run(async () => {
      if (!confirm('Sair da fila? Você perde sua posição.')) return;
      await api(`/shops/${slug}/queue/me`, { method: 'DELETE', auth: 'customer' });
      setMe(null);
    });

  const cancelOrder = (o: MyOrder) =>
    run(async () => {
      if (!confirm('Cancelar este pedido?')) return;
      await api(`/shops/${slug}/orders/${o.id}`, { method: 'DELETE', auth: 'customer' });
      await loadMine();
    });

  const logout = () => {
    setToken('customer', null);
    setLogged(false);
    setMe(null);
    setOrders([]);
  };

  // Botão do carrinho: entrar na fila (com serviço) ou pedir (só produtos).
  let action: { label: string; disabled: boolean; hint?: string };
  if (hasServices && !queue.open)
    action = { label: queue.paused ? 'Fila pausada' : 'Fila fechada', disabled: true, hint: 'Volte quando a fila abrir para entrar.' };
  else if (hasServices) action = { label: 'Entrar na fila', disabled: busy };
  else action = { label: 'Finalizar pedido', disabled: busy, hint: 'Você retira e paga na barbearia.' };
  if (!logged && !action.disabled) action.hint = 'Entre com seu WhatsApp para continuar. Seu carrinho fica salvo.';

  const pendingOrders = orders.filter((o) => o.status === 'pending');
  // Quem já foi chamado conta como em atendimento, igual ao modo TV: já saiu da espera.
  const serving = queue.entries.filter((e) => e.status !== 'waiting').length;
  const cartCount = lines.services.length + prodCount;
  const status = queue.open ? 'open' : queue.paused ? 'paused' : 'closed';
  const statusText = queue.open ? 'Fila aberta' : queue.paused ? 'Fila pausada' : 'Fila fechada';
  const nav = { slug: shop.slug, tab, logged, cartCount };

  const serviceCard = (s: Service) => (
    <ServiceCard key={s.id} service={s} on={cart.services.includes(s.id)} disabled={inQueue} onToggle={() => toggleService(s.id)} />
  );
  const productCard = (p: PublicProduct) => (
    <ProductCard key={p.id} product={p} qty={Math.min(cart.products[p.id] ?? 0, p.stockQty)} onQty={(q) => setQty(p, q)} />
  );

  return (
    <div className="sp">
      <ThemeColor color={shop.primaryColor} title={shop.name} />
      <ShopTopBar {...nav} name={shop.name} logoUrl={shop.logoUrl} customer={customer} onLogout={logout} />

      {tab === 'inicio' && (
        <div className="sp-cover">
          <div className={`sp-banner ${shop.bannerUrl ? '' : 'plain'}`}>{shop.bannerUrl && <img src={shop.bannerUrl} alt="" />}</div>
          <section className="sp-id">
            <div className="sp-id-logo">{shop.logoUrl ? <img src={shop.logoUrl} alt="" /> : <span>{shopInitials(shop.name)}</span>}</div>
            <div className="sp-id-top">
              <span className={`sp-badge ${status}`}>{statusText}</span>
              {shop.whatsapp && (
                <a className="sp-round" href={`https://wa.me/${shop.whatsapp}`} target="_blank" rel="noreferrer" aria-label="Falar no WhatsApp">
                  <WhatsAppIcon />
                </a>
              )}
              {data.address && (
                <a className="sp-round" href={data.address.mapsUrl} target="_blank" rel="noreferrer" aria-label="Como chegar">
                  <MapPin size={18} />
                </a>
              )}
            </div>
            <h1>{shop.name}</h1>
            <p>Entre na fila pelo celular e venha só na sua vez.</p>
          </section>
          <div className="sp-facts">
            {todayHours && (
              <span><Clock size={17} /> {todayHours.open ? `Hoje, ${todayHours.start} às ${todayHours.end}` : 'Fechado hoje'}</span>
            )}
            {data.address && <span><MapPin size={17} /> {data.address.line.split(' · ')[0]}</span>}
          </div>
        </div>
      )}

      <main className="sp-wrap">
        {error && <div className="sp-alert error" role="alert">{error}</div>}
        {notice && <div className="sp-alert ok" role="status">{notice}</div>}

        {/* Pix gerado pelo barbeiro ao finalizar: aparece em qualquer aba */}
        {me?.pix && <PixToPay pix={me.pix} />}

        {tab === 'inicio' && (
          <>
            {me && (
              <Link className={`sp-now ${me.status}`} to={tabUrl(shop.slug, 'servicos')}>
                <Scissors size={22} />
                <span>
                  <b>{me.status === 'waiting' ? `Você é o ${ord(me.position ?? 0)} da fila` : me.status === 'called' ? 'É a sua vez!' : me.status === 'processing' ? 'Produto agindo' : 'Em atendimento'}</b>
                  <small>{me.status === 'waiting' ? (me.position === 1 ? 'Você é o próximo. Aguarde ser chamado.' : `Espera de ~${me.waitMin} min`) : me.staffName}</small>
                </span>
                <em>Acompanhar <ArrowRight size={17} /></em>
              </Link>
            )}
            <PendingOrders orders={pendingOrders} busy={busy} onCancel={cancelOrder} />

            {queue.open ? (
              <section className="sp-queue" aria-label="Situação da fila">
                <div><Users size={20} /><strong>{queue.waitingCount}</strong><span>{queue.waitingCount === 1 ? 'pessoa na fila' : 'pessoas na fila'}</span></div>
                <div><Armchair size={20} /><strong>{serving}</strong><span>{serving === 1 ? 'pessoa em atendimento' : 'pessoas em atendimento'}</span></div>
                <div><Clock size={20} /><strong>~{queue.newcomerWaitMin} min</strong><span>de espera</span></div>
                <div><Scissors size={20} /><strong>{queue.barbers}</strong><span>{queue.barbers === 1 ? 'barbeiro atendendo' : 'barbeiros atendendo'}</span></div>
              </section>
            ) : (
              <section className={`sp-closed ${status}`}>
                {queue.paused ? <PauseCircle size={24} /> : <Clock size={24} />}
                <div>
                  <strong>{statusText}{queue.paused && queue.pauseReason ? `: ${queue.pauseReason}` : ''}</strong>
                  <span>
                    {queue.paused
                      ? 'Volte daqui a pouco!'
                      : data.schedule && !data.schedule.withinHours
                        ? `${data.schedule.label}.`
                        : 'Volte mais tarde!'}{' '}
                    {products.length > 0 && 'Você já pode pedir produtos para retirar.'}
                  </span>
                </div>
                {data.hours && <Link to={tabUrl(shop.slug, 'sobre')}>Ver horários</Link>}
              </section>
            )}

            {services.length > 0 && (
              <section>
                <SectionHead title="Serviços" text={inQueue ? 'Você já está na fila. Para mudar, use "Trocar serviços" na aba Serviços.' : 'Escolha um ou mais para entrar na fila.'} />
                <div className="sp-items">{services.map(serviceCard)}</div>
              </section>
            )}
            {products.length > 0 && (
              <section>
                <SectionHead title="Produtos" to={tabUrl(shop.slug, 'produtos')} link="Ver todos" />
                <div className="sp-items">{products.slice(0, HOME_ITEMS).map(productCard)}</div>
              </section>
            )}
          </>
        )}

        {tab === 'servicos' &&
          (logged ? (
            <>
              <section>
                <SectionHead title="Pendentes" />
                {me ? (
                  <section className={`sp-card sp-me ${me.status}`}>
                    {me.status === 'waiting' && (
                      <div className="sp-me-pos">
                        <span>Você é o</span>
                        <strong>{ord(me.position ?? 0)}</strong>
                        <span>
                          da fila · {me.position === 1 ? <b>você é o próximo</b> : <>espera de <b>~{me.waitMin} min</b></>}
                        </span>
                        <small>
                          {me.position === 1
                            ? 'Fique por perto: avisamos quando o barbeiro te chamar.'
                            : 'Pode sair à vontade: avisamos no seu WhatsApp quando estiver perto da sua vez.'}
                        </small>
                      </div>
                    )}
                    {me.status === 'called' && (
                      <div className="sp-me-pos">
                        <strong className="sm">É a sua vez! ✂️</strong>
                        <span>{me.staffName ? `${me.staffName} está te chamando.` : 'Pode vir.'}</span>
                      </div>
                    )}
                    {me.status === 'processing' && (
                      <div className="sp-me-pos">
                        <strong className="sm">Produto agindo</strong>
                        <span>
                          {me.processingUntil && new Date(me.processingUntil).getTime() > Date.now()
                            ? <>Continua por volta das <b>{new Date(me.processingUntil).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b></>
                            : 'O barbeiro já vai te chamar.'}
                        </span>
                        <small>Fique na barbearia: {me.staffName ?? 'o barbeiro'} continua o seu atendimento.</small>
                      </div>
                    )}
                    {me.status === 'in_service' && (
                      <div className="sp-me-pos">
                        <strong className="sm">Em atendimento</strong>
                        <span>{me.staffName}</span>
                      </div>
                    )}
                    <div className="sp-me-items">
                      <h3>Seu atendimento</h3>
                      {editing ? (
                        <>
                          <ServicePicker services={services} selected={editSel} onChange={setEditSel} />
                          <div className="sp-row">
                            <button className="sp-btn" disabled={busy || !editSel.length} onClick={saveServices}>Salvar</button>
                            <button className="sp-btn ghost" onClick={() => setEditing(false)}>Cancelar</button>
                          </div>
                        </>
                      ) : (
                        <>
                          <ul>
                            {me.items.map((i) => (
                              <li key={`${i.type}${i.refId}`}>
                                <span>{i.qty > 1 ? `${i.qty}× ` : ''}{i.name}</span>
                                <b>{brl(i.priceCents * i.qty)}</b>
                              </li>
                            ))}
                          </ul>
                          <div className="sp-me-total">
                            <span>Total</span>
                            <b>{brl(me.totalCents)}</b>
                          </div>
                          {me.status === 'waiting' && (
                            <div className="sp-row">
                              <button
                                className="sp-btn ghost"
                                onClick={() => {
                                  setEditSel(me.items.filter((i) => i.type === 'service').map((i) => i.refId));
                                  setEditing(true);
                                }}
                              >
                                Trocar serviços
                              </button>
                              <button className="sp-btn danger" disabled={busy} onClick={leave}>Sair da fila</button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </section>
                ) : (
                  <div className="sp-card sp-none">
                    <p>Você não tem nenhum serviço pendente.</p>
                    <Link className="sp-btn" to={tabUrl(shop.slug, 'inicio')}>Escolher serviços</Link>
                  </div>
                )}
              </section>
              <section>
                <SectionHead title="Concluídos" />
                <DoneServices slug={shop.slug} refresh={me?.id ?? 0} onExpired={logout} />
              </section>
            </>
          ) : (
            <section className="sp-card sp-guest sp-narrow">
              <div className="sp-avatar"><Scissors size={28} /></div>
              <h2>Entre para ver seus serviços</h2>
              <p>Aqui você acompanha seu lugar na fila e os atendimentos que já fez.</p>
              <Link className="sp-btn" to={`/b/${shop.slug}/entrar?aba=servicos`}>Entrar ou criar conta</Link>
            </section>
          ))}

        {tab === 'produtos' && (
          <section>
            <SectionHead title="Produtos" text="Leve junto com o atendimento ou peça para retirar na barbearia." />
            {products.length ? <div className="sp-items">{products.map(productCard)}</div> : <p className="sp-empty">Nenhum produto à venda no momento.</p>}
          </section>
        )}

        {tab === 'sobre' && <ShopInfo data={data} today={today} />}

        {tab === 'carrinho' &&
          (cartEmpty ? (
            <section className="sp-card sp-guest sp-narrow">
              <div className="sp-avatar"><ShoppingCart size={28} /></div>
              <h2>Seu carrinho está vazio</h2>
              <p>Escolha um serviço para entrar na fila ou um produto para retirar na barbearia.</p>
              <Link className="sp-btn" to={tabUrl(shop.slug, 'inicio')}>Ver serviços</Link>
              {products.length > 0 && <Link className="sp-btn ghost" to={tabUrl(shop.slug, 'produtos')}>Ver produtos</Link>}
            </section>
          ) : (
            <section className="sp-narrow">
              <SectionHead title="Seu carrinho" />
              <div className="sp-card sp-lines">
                {lines.services.map((s) => (
                  <div key={s.id} className="sp-line">
                    <div><b>{s.name}</b><small>{s.durationMin} min</small></div>
                    <strong>{brl(s.priceCents)}</strong>
                    <button className="sp-icon-btn" onClick={() => toggleService(s.id)} aria-label={`Tirar ${s.name}`}><Trash2 size={18} /></button>
                  </div>
                ))}
                {lines.products.map(({ p, qty }) => (
                  <div key={p.id} className="sp-line">
                    <div><b>{p.name}</b><small>{brl(p.priceCents)} cada</small></div>
                    <Stepper product={p} qty={qty} onQty={(q) => setQty(p, q)} />
                    <strong>{brl(p.priceCents * qty)}</strong>
                  </div>
                ))}
                <div className="sp-line total">
                  <div><b>Total</b>{hasServices && <small>{minutes} min de atendimento</small>}</div>
                  <strong>{brl(svcTotal + prodTotal)}</strong>
                </div>
              </div>
              <button className="sp-btn lg full" disabled={action.disabled} onClick={checkout}>
                {action.label} {!action.disabled && <ArrowRight size={20} />}
              </button>
              {action.hint && <p className="sp-hint">{action.hint}</p>}
              <button className="sp-link" onClick={() => setCart(EMPTY_CART)}>Esvaziar carrinho</button>
            </section>
          ))}

        {tab === 'perfil' && (
          <CustomerProfile slug={shop.slug} logged={logged} customer={customer} onChange={setCustomer} onLogout={logout}>
            <PendingOrders orders={pendingOrders} busy={busy} onCancel={cancelOrder} />
          </CustomerProfile>
        )}

        <footer className="sp-foot">
          Feito com <b><span>F</span>ilux</b>
        </footer>
      </main>

      {!cartEmpty && (tab === 'inicio' || tab === 'produtos') && (
        <Link className="sp-cartbar" to={tabUrl(shop.slug, 'carrinho')}>
          <ShoppingCart size={20} />
          <span>
            {[hasServices && plural(lines.services.length, 'serviço', 'serviços'), hasProducts && plural(prodCount, 'produto', 'produtos')]
              .filter(Boolean)
              .join(' e ')}{' '}
            · {brl(svcTotal + prodTotal)}
          </span>
          <b>Ver carrinho</b>
        </Link>
      )}
      <ShopTabBar {...nav} />
    </div>
  );
}

/** Quantos produtos aparecem no Início antes do "Ver todos". */
const HOME_ITEMS = 4;

// ------------------------------------------------------------------ peças

function ThemeColor({ color, title }: { color: string; title: string }) {
  useEffect(() => {
    document.documentElement.style.setProperty('--primary', color);
    document.title = title;
  }, [color, title]);
  return null;
}

function SectionHead({ title, text, to, link }: { title: string; text?: string; to?: string; link?: string }) {
  return (
    <div className="sp-section-head">
      <div>
        <h2>{title}</h2>
        {text && <p>{text}</p>}
      </div>
      {to && <Link to={to} aria-label={`${link}: ${title}`}>{link}</Link>}
    </div>
  );
}

function ServiceCard({ service: s, on, disabled, onToggle }: { service: Service; on: boolean; disabled: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} className={`sp-item ${on ? 'on' : ''}`} disabled={disabled} onClick={onToggle}>
      <Thumb url={s.imageUrl} fallback={serviceIcon(s.name)} />
      <span className="sp-item-info">
        <b>{s.name}</b>
        <small><Clock size={14} /> {s.durationMin} min</small>
      </span>
      <span className="sp-item-end">
        <span className="sp-add" aria-hidden="true">{on ? <Check size={18} strokeWidth={3} /> : <Plus size={18} />}</span>
        <span className="sp-item-price">{brl(s.priceCents)}</span>
      </span>
    </button>
  );
}

function ProductCard({ product: p, qty, onQty }: { product: PublicProduct; qty: number; onQty: (q: number) => void }) {
  const out = p.stockQty <= 0;
  return (
    <div className={`sp-item product ${qty ? 'on' : ''} ${out ? 'out' : ''}`}>
      <Thumb url={p.imageUrl} fallback={<Package size={30} />} />
      <span className="sp-item-info">
        <b>{p.name}</b>
        <small>{out ? 'Esgotado' : p.stockQty <= 3 ? (p.stockQty === 1 ? 'Última unidade' : `Últimas ${p.stockQty} unidades`) : 'Disponível'}</small>
      </span>
      <span className="sp-item-end">
        {qty === 0 ? (
          <button className="sp-add" disabled={out} onClick={() => onQty(1)} aria-label={`Adicionar ${p.name}`}><Plus size={18} /></button>
        ) : (
          <Stepper product={p} qty={qty} onQty={onQty} />
        )}
        <span className="sp-item-price">{brl(p.priceCents)}</span>
      </span>
    </div>
  );
}

function Stepper({ product: p, qty, onQty }: { product: PublicProduct; qty: number; onQty: (q: number) => void }) {
  return (
    <span className="sp-stepper">
      <button onClick={() => onQty(qty - 1)} aria-label={`Tirar um ${p.name}`}><Minus size={16} /></button>
      <b aria-live="polite">{qty}</b>
      <button onClick={() => onQty(qty + 1)} disabled={qty >= p.stockQty || qty >= 20} aria-label={`Mais um ${p.name}`}><Plus size={16} /></button>
    </span>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.435 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

function PixToPay({ pix }: { pix: NonNullable<MyEntry['pix']> }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pix.qrCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* o campo continua selecionável para copiar à mão */
    }
  };
  return (
    <section className="sp-card sp-pix" aria-live="polite">
      <div className="sp-pix-head">
        <QrCode size={26} />
        <div>
          <h3>Pague seu atendimento no Pix</h3>
          <p>Escaneie o QR Code ou copie o código. Assim que o pagamento cair, a barbearia é avisada.</p>
        </div>
        <strong>{brl(pix.amountCents)}</strong>
      </div>
      <div className="sp-pix-body">
        {pix.qrBase64 && <img src={`data:image/png;base64,${pix.qrBase64}`} alt="QR Code do Pix" />}
        <div className="sp-pix-copy">
          <input readOnly value={pix.qrCode} onFocus={(e) => e.target.select()} aria-label="Código Pix copia e cola" />
          <button className="sp-btn" onClick={copy}>
            <Copy size={18} /> {copied ? 'Código copiado!' : 'Copiar código Pix'}
          </button>
          <small>No app do seu banco, escolha Pix › Copia e Cola. O código vale até {new Date(pix.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.</small>
        </div>
      </div>
    </section>
  );
}

function Thumb({ url, fallback }: { url?: string | null; fallback: ReactNode }) {
  return <span className="sp-thumb">{url ? <img src={url} alt="" loading="lazy" /> : fallback}</span>;
}

/** Endereço, horários e formas de pagamento (Configurações > Funcionamento). */
function ShopInfo({ data, today }: { data: PublicShop; today: number }) {
  const { address, hours, payments } = data;
  return (
    <section className="sp-card sp-info">
      <h2>Sobre a barbearia</h2>
      {!address && !hours && !payments.length && <p className="sp-empty">A barbearia ainda não preencheu essas informações.</p>}
      {address && (
        <div className="sp-info-block">
          <span className="sp-info-label">Endereço</span>
          <p>{address.line}</p>
          {address.reference && <p className="sp-muted">{address.reference}</p>}
          <a className="sp-btn ghost sm" href={address.mapsUrl} target="_blank" rel="noreferrer">
            <MapPin size={16} /> Como chegar
          </a>
        </div>
      )}
      {hours && (
        <div className="sp-info-block">
          <span className="sp-info-label">Horário de funcionamento</span>
          <ul className="sp-hours">
            {hours.map((h, i) => (
              <li key={i} className={i === today ? 'today' : ''}>
                <span>{WEEK[i]}{i === today && ' (hoje)'}</span>
                <span>{h.open ? `${h.start} às ${h.end}` : 'Fechado'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {payments.length > 0 && (
        <div className="sp-info-block">
          <span className="sp-info-label">Formas de pagamento</span>
          <div className="sp-pays">
            {payments.map((p) => (
              <span key={p}>{p}</span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
