import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Camera,
  Clock,
  Lightbulb,
  Minus,
  Package,
  Pencil,
  Plus,
  Scissors,
  Trash2,
} from 'lucide-react';
import { api, brl, getToken } from '../lib/api';
import PanelShell, { type PanelMe } from '../components/PanelShell';
import { Menu, Modal } from '../components/PanelUi';

interface ServiceItem {
  id: number;
  name: string;
  priceCents: number;
  durationMin: number;
  beforeMin: number;
  pauseMin: number;
  imageUrl: string | null;
  active: boolean;
  sort: number;
}

interface ProductItem {
  id: number;
  name: string;
  priceCents: number;
  stockQty: number;
  imageUrl: string | null;
  active: boolean;
}

const LOW_STOCK = 3;

export default function ServicesPage() {
  return (
    <PanelShell
      title="Serviços e Produtos"
      subtitle="Gerencie os serviços oferecidos e o estoque dos produtos."
      mobileTitle
    >
      {(me) => <Catalog me={me} />}
    </PanelShell>
  );
}

function Catalog({ me }: { me: PanelMe }) {
  const isOwner = me.staff.role === 'owner';
  const [tab, setTab] = useState<'services' | 'products'>('services');
  const [services, setServices] = useState<ServiceItem[] | null>(null);
  const [products, setProducts] = useState<ProductItem[] | null>(null);
  const [error, setError] = useState('');
  const [editService, setEditService] = useState<ServiceItem | 'new' | null>(null);
  const [editProduct, setEditProduct] = useState<ProductItem | 'new' | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, p] = await Promise.all([
        api<ServiceItem[]>('/panel/catalog/services', { auth: 'staff' }),
        api<ProductItem[]>('/panel/catalog/products', { auth: 'staff' }),
      ]);
      setServices(s);
      setProducts(p);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const chooseTab = setTab;

  if (!services || !products) return <div className="pn-loading">{error || 'Carregando…'}</div>;

  const moveService = (index: number, dir: -1 | 1) => {
    const ids = services.map((s) => s.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    run(() => api('/panel/catalog/services-order', { method: 'PUT', auth: 'staff', body: { ids } }));
  };

  return (
    <div className={`cat tab-${tab}`}>
      {error && <div className="pn-error">{error}</div>}

      <div className="cat-bar">
        <div className="cat-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'services'} className={tab === 'services' ? 'on' : ''} onClick={() => chooseTab('services')}>
            <Scissors size={20} /> Serviços
          </button>
          <button role="tab" aria-selected={tab === 'products'} className={tab === 'products' ? 'on' : ''} onClick={() => chooseTab('products')}>
            <Package size={20} /> Produtos
          </button>
        </div>
        <div className="grow" />
        {isOwner && (
          <button
            className="pn-btn cat-new"
            onClick={() => (tab === 'products' ? setEditProduct('new') : setEditService('new'))}
          >
            <Plus size={20} /> {tab === 'products' ? 'Novo Produto' : 'Novo Serviço'}
          </button>
        )}
      </div>

      <div className="cat-top">
        {/* Serviços */}
        {tab === 'services' && (
        <section className="cat-services">
          {services.length === 0 && (
            <div className="pn-card pn-empty">
              <h2>Nenhum serviço ainda</h2>
              <p>Cadastre o primeiro serviço para os clientes poderem entrar na fila.</p>
            </div>
          )}
          <div className="cat-grid">
            {services.map((s, i) => (
              <article key={s.id} className={`cat-card ${s.active ? '' : 'off'}`}>
                <Thumb url={s.imageUrl} icon={<Scissors size={30} />} />
                <div className="cat-card-body">
                  <div className="cat-card-head">
                    <strong>{s.name}</strong>
                    {isOwner && (
                      <Menu
                        items={[
                          { label: 'Editar', icon: <Pencil size={16} />, fn: () => setEditService(s) },
                          ...(i > 0 ? [{ label: 'Mover para cima', icon: <ArrowUp size={16} />, fn: () => moveService(i, -1) }] : []),
                          ...(i < services.length - 1
                            ? [{ label: 'Mover para baixo', icon: <ArrowDown size={16} />, fn: () => moveService(i, 1) }]
                            : []),
                          {
                            label: 'Excluir',
                            icon: <Trash2 size={16} />,
                            danger: true,
                            fn: () =>
                              confirm(
                                `Excluir o serviço "${s.name}"? Isso não pode ser desfeito.\nOs atendimentos antigos continuam no histórico. Se só quiser esconder dos clientes, desative.`,
                              ) && run(() => api(`/panel/catalog/services/${s.id}`, { method: 'DELETE', auth: 'staff' })),
                          },
                        ]}
                      />
                    )}
                  </div>
                  <span className="cat-dur">
                    <Clock size={16} /> {s.durationMin} min{s.pauseMin > 0 && ` (${s.pauseMin} de pausa)`}
                  </span>
                  <div className="cat-card-foot">
                    <span className="cat-price">{brl(s.priceCents)}</span>
                    <ActiveToggle
                      active={s.active}
                      editable={isOwner}
                      label={s.name}
                      onChange={(active) =>
                        run(() => api(`/panel/catalog/services/${s.id}/active`, { method: 'PATCH', auth: 'staff', body: { active } }))
                      }
                    />
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
        )}

        {/* Produtos */}
        {tab === 'products' && (
      <section className="pn-card cat-products">
        <div className="cat-products-head">
          <h2 className="pn-card-title">
            <Package size={24} color="var(--primary)" /> Produtos
          </h2>
        </div>
        {products.length === 0 ? (
          <p className="att-muted" style={{ padding: '0 18px 18px' }}>
            Nenhum produto cadastrado. Produtos aparecem no caixa para vender junto com o atendimento.
          </p>
        ) : (
          <>
            <table className="cat-table">
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Preço</th>
                  <th>Estoque</th>
                  <th>Status</th>
                  {isOwner && <th className="right">Ações</th>}
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className={p.active ? '' : 'off'}>
                    <td>
                      <span className="cat-prod">
                        <Thumb url={p.imageUrl} icon={<Package size={18} />} small />
                        {p.name}
                      </span>
                    </td>
                    <td>{brl(p.priceCents)}</td>
                    <td>
                      <Stock product={p} editable={isOwner} onDelta={(delta) => run(() => stock(p.id, delta))} />
                    </td>
                    <td>
                      <StatusPill active={p.active} />
                    </td>
                    {isOwner && (
                      <td className="right">
                        <button className="pn-icon-btn" title="Editar" aria-label={`Editar ${p.name}`} onClick={() => setEditProduct(p)}>
                          <Pencil size={19} />
                        </button>
                        <button
                          className="pn-icon-btn danger"
                          title="Excluir"
                          aria-label={`Excluir ${p.name}`}
                          onClick={() => deleteProduct(p)}
                        >
                          <Trash2 size={19} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>

            {/* celular */}
            <ul className="cat-prod-cards">
              {products.map((p) => (
                <li key={p.id} className={p.active ? '' : 'off'}>
                  <Thumb url={p.imageUrl} icon={<Package size={22} />} />
                  <div className="grow">
                    <strong>{p.name}</strong>
                    <span className="cat-price sm">{brl(p.priceCents)}</span>
                    <Stock product={p} editable={isOwner} onDelta={(delta) => run(() => stock(p.id, delta))} />
                  </div>
                  <div className="cat-prod-side">
                    <StatusPill active={p.active} />
                    {isOwner && (
                      <Menu
                        items={[
                          { label: 'Editar', icon: <Pencil size={16} />, fn: () => setEditProduct(p) },
                          { label: 'Excluir', icon: <Trash2 size={16} />, danger: true, fn: () => deleteProduct(p) },
                        ]}
                      />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
        )}

        {/* Resumo + dica */}
        <aside className="cat-side">
          <div className="cat-summary">
            <h2 className="pn-card-title">
              <BarChart3 size={22} color="var(--primary)" /> Resumo
            </h2>
            <div className="cat-summary-row">
              <Scissors size={26} />
              <div>
                <span>Serviços ativos</span>
                <strong>{services.filter((s) => s.active).length}</strong>
              </div>
            </div>
            <div className="cat-summary-row">
              <Package size={26} />
              <div>
                <span>Produtos no estoque</span>
                <strong>{products.filter((p) => p.active && p.stockQty > 0).length}</strong>
              </div>
            </div>
            {products.some((p) => p.active && p.stockQty <= LOW_STOCK) && (
              <p className="cat-low-note">
                {products.filter((p) => p.active && p.stockQty <= LOW_STOCK).length} com estoque baixo
              </p>
            )}
          </div>
          <div className="cat-tip">
            <h2 className="pn-card-title">
              <Lightbulb size={22} fill="#f59e0b" color="#b45309" /> Dica
            </h2>
            <p>
              A duração de cada serviço é usada para calcular o tempo de espera da fila. Mantenha os tempos atualizados
              para os clientes receberem o aviso na hora certa.
            </p>
          </div>
        </aside>
      </div>


      {isOwner && (
        <button
          className="pn-btn cat-fab"
          onClick={() => (tab === 'products' ? setEditProduct('new') : setEditService('new'))}
        >
          <Plus size={20} /> {tab === 'products' ? 'Novo Produto' : 'Novo Serviço'}
        </button>
      )}

      {editService && (
        <ServiceModal
          item={editService === 'new' ? null : editService}
          onClose={() => setEditService(null)}
          onSaved={() => {
            setEditService(null);
            load();
          }}
        />
      )}
      {editProduct && (
        <ProductModal
          item={editProduct === 'new' ? null : editProduct}
          onClose={() => setEditProduct(null)}
          onSaved={() => {
            setEditProduct(null);
            load();
          }}
        />
      )}
    </div>
  );

  function stock(id: number, delta: number) {
    return api(`/panel/catalog/products/${id}/stock`, { method: 'POST', auth: 'staff', body: { delta } });
  }

  function deleteProduct(p: ProductItem) {
    if (confirm(`Excluir o produto "${p.name}"? Isso não pode ser desfeito.\nSe só quiser parar de vender, desative no editar.`)) {
      run(() => api(`/panel/catalog/products/${p.id}`, { method: 'DELETE', auth: 'staff' }));
    }
  }
}

// ------------------------------------------------------------ peças pequenas

function Thumb({ url, icon, small }: { url: string | null; icon: ReactNode; small?: boolean }) {
  return (
    <div className={`cat-thumb ${small ? 'small' : ''}`}>{url ? <img src={url} alt="" loading="lazy" /> : icon}</div>
  );
}

function StatusPill({ active }: { active: boolean }) {
  return (
    <span className={`pill ${active ? 'open' : 'waiting'}`}>
      <span className="dot" /> {active ? 'Ativo' : 'Inativo'}
    </span>
  );
}

function ActiveToggle({
  active,
  editable,
  label,
  onChange,
}: {
  active: boolean;
  editable: boolean;
  label: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <span className="cat-active">
      {/* Quem pode editar vê só a chave: com o selo ao lado, os dois não cabem no card. */}
      {!editable && <span className={`pill sm ${active ? 'open' : 'waiting'}`}>{active ? 'Ativo' : 'Inativo'}</span>}
      {editable && (
        <button
          role="switch"
          aria-checked={active}
          aria-label={`${label} ativo`}
          title={active ? 'Ativo: aparece para os clientes. Toque para desativar.' : 'Inativo: escondido dos clientes. Toque para ativar.'}
          className={`switch ${active ? 'on' : ''}`}
          onClick={() => onChange(!active)}
        >
          <span />
        </button>
      )}
    </span>
  );
}

function Stock({ product, editable, onDelta }: { product: ProductItem; editable: boolean; onDelta: (d: number) => void }) {
  const low = product.stockQty <= LOW_STOCK;
  return (
    <span className="cat-stock">
      {editable && (
        <button className="stock-btn" aria-label="Tirar 1 do estoque" disabled={product.stockQty === 0} onClick={() => onDelta(-1)}>
          <Minus size={14} />
        </button>
      )}
      <span className={low ? 'low' : ''}>{product.stockQty} un.</span>
      {editable && (
        <button className="stock-btn" aria-label="Adicionar 1 ao estoque" onClick={() => onDelta(1)}>
          <Plus size={14} />
        </button>
      )}
      {low && <span className="pill sm called">{product.stockQty === 0 ? 'Sem estoque' : 'Estoque baixo'}</span>}
    </span>
  );
}



// ------------------------------------------------------------ formulários

const toCents = (v: string) => Math.round(parseFloat(v.replace(/\./g, '').replace(',', '.') || '0') * 100);
const fromCents = (c: number) => (c / 100).toFixed(2).replace('.', ',');


export function ImagePicker({
  url,
  onChange,
  noun = 'foto',
}: {
  url: string | null;
  onChange: (u: string | null) => void;
  /** Como chamar a imagem nos botões ("foto", "logo"). */
  noun?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/panel/uploads', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken('staff')}` },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Falha no envio');
      onChange(data.url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="img-pick">
      <button type="button" className="img-pick-box" onClick={() => input.current?.click()} disabled={busy}>
        {url ? <img src={url} alt="" /> : <Camera size={28} />}
        <span>{busy ? 'Enviando…' : url ? `Trocar ${noun}` : `Adicionar ${noun}`}</span>
      </button>
      {url && (
        <button type="button" className="link-btn" onClick={() => onChange(null)}>
          Remover {noun}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
          e.target.value = '';
        }}
      />
      <small className="att-muted">JPG, PNG ou WEBP, até 3 MB.</small>
      {error && <div className="pn-error">{error}</div>}
    </div>
  );
}

function MinutesField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="pn-field">
      <span>{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" placeholder={placeholder} />
    </label>
  );
}

function ServiceModal({ item, onClose, onSaved }: { item: ServiceItem | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [price, setPrice] = useState(item ? fromCents(item.priceCents) : '');
  const [duration, setDuration] = useState(item ? String(item.durationMin) : '');
  // Química: aplicação, produto agindo (barbeiro livre) e finalização. A duração total é a soma.
  const [chemical, setChemical] = useState(!!item?.pauseMin);
  const [before, setBefore] = useState(item?.pauseMin ? String(item.beforeMin) : '');
  const [pause, setPause] = useState(item?.pauseMin ? String(item.pauseMin) : '');
  const [after, setAfter] = useState(item?.pauseMin ? String(item.durationMin - item.beforeMin - item.pauseMin) : '');
  const total = chemical ? Number(before) + Number(pause) + Number(after) : Number(duration);
  const timesOk = chemical ? Number(before) > 0 && Number(pause) > 0 && after !== '' : !!duration;
  const [imageUrl, setImageUrl] = useState(item?.imageUrl ?? null);
  const [active, setActive] = useState(item?.active ?? true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function toggleChemical(on: boolean) {
    setChemical(on);
    // Aproveita o que já foi digitado ao trocar de um modo para o outro.
    if (on && !before) setBefore(duration);
    if (!on && total) setDuration(String(total));
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const body = {
        name,
        priceCents: toCents(price),
        durationMin: total,
        beforeMin: chemical ? Number(before) : 0,
        pauseMin: chemical ? Number(pause) : 0,
        imageUrl,
        active,
      };
      if (item) await api(`/panel/catalog/services/${item.id}`, { method: 'PUT', auth: 'staff', body });
      else await api('/panel/catalog/services', { method: 'POST', auth: 'staff', body });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={item ? 'Editar serviço' : 'Novo serviço'} onClose={onClose}>
      {error && <div className="pn-error">{error}</div>}
      <div className="form-row">
        <ImagePicker url={imageUrl} onChange={setImageUrl} />
        <div className="grow">
          <label className="pn-field">
            <span>Nome</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Corte degradê" autoFocus />
          </label>
          <div className="form-2">
            <label className="pn-field">
              <span>Preço (R$)</span>
              <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="40,00" />
            </label>
            {chemical ? (
              <div className="pn-field">
                <span>Duração total</span>
                <output className="svc-total">{total} min</output>
              </div>
            ) : (
              <MinutesField label="Duração (min)" value={duration} onChange={setDuration} placeholder="30" />
            )}
          </div>
          <label className="pn-check svc-chem">
            <input type="checkbox" checked={chemical} onChange={(e) => toggleChemical(e.target.checked)} />
            Tem tempo de ação do produto (química)
          </label>
          {chemical && (
            <>
              <div className="svc-steps">
                <MinutesField label="Aplicação (min)" value={before} onChange={setBefore} placeholder="30" />
                <MinutesField label="Produto agindo (min)" value={pause} onChange={setPause} placeholder="40" />
                <MinutesField label="Finalização (min)" value={after} onChange={setAfter} placeholder="20" />
              </div>
              <small className="att-muted field-hint">
                Enquanto o produto age, o barbeiro fica livre para chamar o próximo da fila.
              </small>
            </>
          )}
          <small className="att-muted field-hint">A duração é usada para calcular o tempo de espera da fila.</small>
        </div>
      </div>
      <label className="pn-check">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Ativo (aparece para os clientes na página da barbearia)
      </label>
      <div className="pn-modal-foot">
        <button className="pn-btn outline" onClick={onClose}>Cancelar</button>
        <button className="pn-btn" disabled={busy || !name.trim() || !price || !timesOk} onClick={save}>
          {item ? 'Salvar alterações' : 'Cadastrar serviço'}
        </button>
      </div>
    </Modal>
  );
}

function ProductModal({ item, onClose, onSaved }: { item: ProductItem | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [price, setPrice] = useState(item ? fromCents(item.priceCents) : '');
  const [stock, setStock] = useState(String(item?.stockQty ?? 0));
  const [imageUrl, setImageUrl] = useState(item?.imageUrl ?? null);
  const [active, setActive] = useState(item?.active ?? true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError('');
    try {
      const body = { name, priceCents: toCents(price), stockQty: Number(stock || 0), imageUrl, active };
      if (item) await api(`/panel/catalog/products/${item.id}`, { method: 'PUT', auth: 'staff', body });
      else await api('/panel/catalog/products', { method: 'POST', auth: 'staff', body });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={item ? 'Editar produto' : 'Novo produto'} onClose={onClose}>
      {error && <div className="pn-error">{error}</div>}
      <div className="form-row">
        <ImagePicker url={imageUrl} onChange={setImageUrl} />
        <div className="grow">
          <label className="pn-field">
            <span>Nome</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Pomada modeladora" autoFocus />
          </label>
          <div className="form-2">
            <label className="pn-field">
              <span>Preço (R$)</span>
              <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="35,00" />
            </label>
            <label className="pn-field">
              <span>Estoque (un.)</span>
              <input value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" />
            </label>
          </div>
        </div>
      </div>
      <label className="pn-check">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Ativo (aparece no caixa para venda)
      </label>
      <div className="pn-modal-foot">
        <button className="pn-btn outline" onClick={onClose}>Cancelar</button>
        <button className="pn-btn" disabled={busy || !name.trim() || !price} onClick={save}>
          {item ? 'Salvar alterações' : 'Cadastrar produto'}
        </button>
      </div>
    </Modal>
  );
}
