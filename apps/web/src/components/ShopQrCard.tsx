import { useEffect, useState } from 'react';
import { Download, Printer, QrCode } from 'lucide-react';
import { CardHead, useFeedback } from './CfgUi';

interface Props {
  name: string;
  slug: string;
  color: string;
  /** Endereço público da página da barbearia (vem do servidor: o papel impresso não pode apontar para outro) */
  link: string;
}

// Carregado só aqui: o cliente que abre a página da barbearia não baixa a biblioteca.
const qrLib = () => import('qrcode').then((m) => m.default);
const QR_OPTS = { errorCorrectionLevel: 'M', margin: 4, color: { dark: '#000000', light: '#ffffff' } } as const;

/** A4 em 200 dpi */
const W = 1654;
const H = 2339;

/** Texto branco ou escuro, o que tiver mais contraste com a cor da barbearia. */
function textOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#1c1917' : '#ffffff';
}

/** Quebra em até 2 linhas, diminuindo a letra até o nome caber. */
function fitLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, start: number, font: (size: number) => string) {
  for (let size = start; ; size -= 6) {
    ctx.font = font(size);
    const lines: string[] = [];
    for (const word of text.split(/\s+/)) {
      const last = lines[lines.length - 1];
      if (last !== undefined && ctx.measureText(`${last} ${word}`).width <= maxWidth) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    if ((lines.length <= 2 && lines.every((l) => ctx.measureText(l).width <= maxWidth)) || size <= 36) return { lines: lines.slice(0, 2), size };
  }
}

async function drawPoster({ name, color, link }: Props): Promise<HTMLCanvasElement> {
  const lib = await qrLib();
  const font = (weight: number) => (size: number) => `${weight} ${size}px "Inter Variable", Arial, sans-serif`;
  await Promise.all([400, 800].map((w) => document.fonts.load(font(w)(40), 'Ação'))).catch(() => {});

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const bandH = 560;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, bandH);
  ctx.fillStyle = textOn(color);
  const title = fitLines(ctx, name, W - 240, 130, font(800));
  const lineH = title.size * 1.15;
  const titleY = 220 - ((title.lines.length - 1) * lineH) / 2;
  title.lines.forEach((l, i) => ctx.fillText(l, W / 2, titleY + i * lineH));
  ctx.font = font(800)(76);
  ctx.fillText('Entre na fila pelo celular', W / 2, 440);

  const qr = document.createElement('canvas');
  await lib.toCanvas(qr, link, { ...QR_OPTS, width: 1000 });
  ctx.drawImage(qr, (W - 1000) / 2, 610, 1000, 1000);

  const steps = ['Aponte a câmera do celular para o código', 'Escolha os serviços e entre na fila', 'Acompanhe sua vez pelo celular'];
  ctx.textAlign = 'left';
  steps.forEach((s, i) => {
    const y = 1720 + i * 130;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(290, y, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = textOn(color);
    ctx.font = font(800)(48);
    ctx.fillText(String(i + 1), 290, y + 3);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1c1917';
    ctx.font = font(400)(50);
    ctx.fillText(s, 370, y + 3);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#57534e';
  const address = link.replace(/^https?:\/\//, '');
  const small = fitLines(ctx, address, W - 200, 42, font(400));
  ctx.fillText(small.lines[0], W / 2, 2180);
  return canvas;
}

async function drawQrOnly({ link }: Props) {
  const lib = await qrLib();
  const canvas = document.createElement('canvas');
  await lib.toCanvas(canvas, link, { ...QR_OPTS, width: 1200 });
  return canvas;
}

async function download(canvas: HTMLCanvasElement, filename: string) {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('Não foi possível gerar a imagem. Tente de novo.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // O Safari ainda está lendo o arquivo logo depois do clique.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** QR Code para imprimir: quem chega sem ter mandado mensagem escaneia e cai na página com os serviços. */
export function ShopQrCard(props: Props) {
  const { slug, link } = props;
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const fb = useFeedback();

  useEffect(() => {
    let alive = true;
    qrLib()
      .then((lib) => lib.toDataURL(link, { ...QR_OPTS, width: 400 }))
      .then((url) => alive && setPreview(url))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [link]);

  const run = (draw: (p: Props) => Promise<HTMLCanvasElement>, filename: string) =>
    fb.run(async () => {
      setBusy(true);
      try {
        await download(await draw(props), filename);
      } finally {
        setBusy(false);
      }
    });

  return (
    <section className="pn-card cfg-card">
      <CardHead
        icon={<QrCode size={22} />}
        title="QR Code da fila"
        text="Deixe na recepção. O cliente que chega sem ter mandado mensagem escaneia, vê os serviços e entra na fila."
      />
      <div className="cfg-qr">
        {preview ? <img src={preview} alt={`QR Code que abre ${link}`} /> : <div className="cfg-qr-wait" />}
        <div className="cfg-qr-side">
          <a className="cfg-mono" href={link} target="_blank" rel="noreferrer">{link.replace(/^https?:\/\//, '')}</a>
          <button className="pn-btn" disabled={busy} onClick={() => run(drawPoster, `cartaz-fila-${slug}.png`)}>
            <Printer size={17} /> Baixar cartaz (A4)
          </button>
          <button className="pn-btn outline" disabled={busy} onClick={() => run(drawQrOnly, `qrcode-fila-${slug}.png`)}>
            <Download size={17} /> Baixar só o QR Code
          </button>
        </div>
      </div>
      {fb.view}
    </section>
  );
}
