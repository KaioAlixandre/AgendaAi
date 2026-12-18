import { useEffect, type ReactNode } from 'react';

/** Cabeçalho com logo/nome e aplica a cor da barbearia no tema. */
export default function ShopHeader({
  name,
  logoUrl,
  color,
  right,
}: {
  name: string;
  logoUrl?: string | null;
  color?: string;
  right?: ReactNode;
}) {
  useEffect(() => {
    if (color) document.documentElement.style.setProperty('--primary', color);
    document.title = name;
  }, [color, name]);

  return (
    <div className="header">
      {logoUrl ? <img src={logoUrl} alt="" /> : <div className="logo-fallback">{name[0]}</div>}
      <h1>{name}</h1>
      <div className="spacer" />
      {right}
    </div>
  );
}
