import { useState, type CSSProperties } from 'react';
import { Check, Clock, Image as ImageIcon, Megaphone, Palette, Users } from 'lucide-react';
import { api } from '../lib/api';
import PanelShell, { ShopLogo, usePanelRefresh, type PanelMe } from '../components/PanelShell';
import { ImagePicker } from './ServicesPage';

const PRESETS = [
  { color: '#b45309', name: 'Cobre' },
  { color: '#c2410c', name: 'Laranja' },
  { color: '#b91c1c', name: 'Vermelho' },
  { color: '#be185d', name: 'Rosa' },
  { color: '#7c3aed', name: 'Roxo' },
  { color: '#1d4ed8', name: 'Azul' },
  { color: '#0f766e', name: 'Verde-água' },
  { color: '#15803d', name: 'Verde' },
  { color: '#44403c', name: 'Grafite' },
  { color: '#111827', name: 'Preto' },
];

/** Contraste do texto branco sobre a cor (WCAG). Abaixo de 3 o botão fica difícil de ler. */
function contrastWithWhite(hex: string) {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return 1.05 / (lum + 0.05);
}

export default function ThemesPage() {
  return (
    <PanelShell title="Temas" subtitle="A logo e a cor da sua barbearia no painel, na página do cliente e na TV." mobileTitle>
      {(me) => <Themes me={me} />}
    </PanelShell>
  );
}

function Themes({ me }: { me: PanelMe }) {
  const refresh = usePanelRefresh();
  const [color, setColor] = useState(me.shop.primaryColor.toLowerCase());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [logo, setLogo] = useState(me.shop.logoUrl);
  const [logoMsg, setLogoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [banner, setBanner] = useState(me.shop.bannerUrl);
  const [bannerMsg, setBannerMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (me.staff.role !== 'owner') {
    return (
      <div className="pn-card pn-empty">
        <h2>Só o dono altera o tema</h2>
      </div>
    );
  }

  const valid = /^#[0-9a-f]{6}$/.test(color);
  const changed = color !== me.shop.primaryColor.toLowerCase();
  const lowContrast = valid && contrastWithWhite(color) < 3;
  const preview = { '--primary': valid ? color : me.shop.primaryColor } as CSSProperties;

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await api('/panel/settings/theme', { method: 'PUT', auth: 'staff', body: { primaryColor: color } });
      await refresh();
      setMsg({ ok: true, text: 'Cor salva. Clientes e TV já veem a nova cor.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  /** A logo é salva assim que a imagem sobe (ou ao remover). */
  async function saveLogo(url: string | null) {
    const before = logo;
    setLogo(url);
    setLogoMsg(null);
    try {
      await api('/panel/settings/theme', { method: 'PUT', auth: 'staff', body: { logoUrl: url } });
      await refresh();
      setLogoMsg({ ok: true, text: url ? 'Logo salva. Clientes e TV já veem a nova logo.' : 'Logo removida.' });
    } catch (e) {
      setLogo(before);
      setLogoMsg({ ok: false, text: (e as Error).message });
    }
  }

  async function saveBanner(url: string | null) {
    const before = banner;
    setBanner(url);
    setBannerMsg(null);
    try {
      await api('/panel/settings/theme', { method: 'PUT', auth: 'staff', body: { bannerUrl: url } });
      await refresh();
      setBannerMsg({ ok: true, text: url ? 'Capa salva. Já aparece na página do cliente.' : 'Capa removida.' });
    } catch (e) {
      setBanner(before);
      setBannerMsg({ ok: false, text: (e as Error).message });
    }
  }

  return (
    <div className="cfg-grid themes">
      <div className="cfg-col">
      <section className="pn-card cfg-card">
        <div className="cfg-head">
          <span className="cfg-head-icon">
            <ImageIcon size={22} />
          </span>
          <div>
            <h2>Logo da barbearia</h2>
            <p>Aparece no menu do painel, no topo da página do cliente e no modo TV. Prefira uma imagem quadrada.</p>
          </div>
        </div>
        <div className="theme-logo">
          <ImagePicker url={logo} onChange={saveLogo} noun="logo" />
        </div>
        {logoMsg && <div className={logoMsg.ok ? 'pn-success' : 'pn-error'}>{logoMsg.text}</div>}
      </section>

      <section className="pn-card cfg-card">
        <div className="cfg-head">
          <span className="cfg-head-icon">
            <ImageIcon size={22} />
          </span>
          <div>
            <h2>Capa da página</h2>
            <p>Imagem larga no topo do início da página do cliente. Prefira 1200 × 480. Sem capa, usamos a cor da barbearia.</p>
          </div>
        </div>
        <div className="theme-banner">
          <ImagePicker url={banner} onChange={saveBanner} noun="capa" />
        </div>
        {bannerMsg && <div className={bannerMsg.ok ? 'pn-success' : 'pn-error'}>{bannerMsg.text}</div>}
      </section>

      <section className="pn-card cfg-card">
        <div className="cfg-head">
          <span className="cfg-head-icon">
            <Palette size={22} />
          </span>
          <div>
            <h2>Cor de destaque</h2>
            <p>Usada nos botões principais, no item ativo do menu e nos números importantes.</p>
          </div>
        </div>
        <div className="theme-swatches" role="radiogroup" aria-label="Cor de destaque">
          {PRESETS.map((p) => (
            <button
              key={p.color}
              role="radio"
              aria-checked={color === p.color}
              aria-label={p.name}
              title={p.name}
              className={color === p.color ? 'on' : ''}
              style={{ background: p.color }}
              onClick={() => setColor(p.color)}
            >
              {color === p.color && <Check size={18} color="#fff" />}
            </button>
          ))}
        </div>
        <label className="pn-field theme-custom">
          <span>Cor personalizada</span>
          <div className="theme-custom-row">
            <input type="color" value={valid ? color : '#000000'} onChange={(e) => setColor(e.target.value.toLowerCase())} aria-label="Escolher cor" />
            <input value={color} onChange={(e) => setColor(e.target.value.trim().toLowerCase())} maxLength={7} placeholder="#b45309" />
          </div>
        </label>
        {!valid && <div className="pn-error">Use o formato #RRGGBB, por exemplo #b45309.</div>}
        {lowContrast && <div className="pn-alert">Essa cor é clara demais: o texto branco dos botões fica difícil de ler.</div>}
        {msg && <div className={msg.ok ? 'pn-success' : 'pn-error'}>{msg.text}</div>}
        <div className="cfg-foot">
          {changed && (
            <button className="pn-btn outline" onClick={() => setColor(me.shop.primaryColor.toLowerCase())}>
              Desfazer
            </button>
          )}
          <button className="pn-btn" disabled={busy || !valid || !changed} onClick={save}>
            Salvar cor
          </button>
        </div>
      </section>
      </div>

      <section className="pn-card cfg-card" style={preview}>
        <div className="cfg-head">
          <div>
            <h2>Prévia</h2>
            <p>Como fica antes de salvar.</p>
          </div>
        </div>
        <div className="theme-preview">
          <div className="theme-side">
            <ShopLogo name={me.shop.name} logoUrl={logo} size={44} />
            <span className="theme-nav on">
              <Megaphone size={16} /> Atendimento
            </span>
            <span className="theme-nav">
              <Users size={16} /> Clientes
            </span>
          </div>
          <div className="theme-main">
            <button className="pn-btn">
              <Megaphone size={18} /> Chamar próximo
            </button>
            <div className="theme-kpi">
              <span>Na fila agora</span>
              <strong>4 pessoas</strong>
              <small>
                <Clock size={13} /> espera ~45 min
              </small>
            </div>
            <div className="chips">
              <button className="on">Selecionado</button>
              <button>Outro</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
