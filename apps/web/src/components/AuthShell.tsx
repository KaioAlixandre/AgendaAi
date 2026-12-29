import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import filuxLogo from '../assets/filux-logo.png';
import '../landing.css';

export function Brand() {
  return (
    <Link to="/" className="lp-brand" aria-label="Filux, página inicial">
      <span><img src={filuxLogo} alt="" /></span>Filux
    </Link>
  );
}

/** Moldura das telas de entrar e cadastrar: marca de um lado, formulário do outro. */
export default function AuthShell({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <div className="lp au">
      <aside className="au-side">
        <Brand />
        <p>Sua barbearia sem fila na porta.</p>
      </aside>
      <main className="au-main">
        <div className="au-box">
          <h1>{title}</h1>
          {lead && <p className="au-lead">{lead}</p>}
          {children}
        </div>
      </main>
    </div>
  );
}
