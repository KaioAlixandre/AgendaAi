export type TokenKind = 'customer' | 'staff';
const KEY: Record<TokenKind, string> = { customer: 'agendaai.customer', staff: 'agendaai.staff' };
/** Marca que a pessoa saiu neste aparelho (ou não quis ser lembrada). */
const LEFT: Record<TokenKind, string> = { customer: 'agendaai.customer.left', staff: 'agendaai.staff.left' };

export function getToken(kind: TokenKind) {
  return sessionStorage.getItem(KEY[kind]) ?? localStorage.getItem(KEY[kind]);
}
/** remember = false guarda o login só até fechar o navegador. */
export function setToken(kind: TokenKind, token: string | null, remember = true) {
  sessionStorage.removeItem(KEY[kind]);
  localStorage.removeItem(KEY[kind]);
  if (token) (remember ? localStorage : sessionStorage).setItem(KEY[kind], token);
  // Cópia num cookie do servidor: o Safari apaga o localStorage depois de 7 dias sem visita.
  if (token && remember) {
    localStorage.removeItem(LEFT[kind]);
    fetch(`/api/auth/session/${kind}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
  } else {
    // Mesmo que o servidor não receba a saída (sem internet), este aparelho não volta a entrar sozinho.
    localStorage.setItem(LEFT[kind], '1');
    fetch(`/api/auth/session/${kind}`, { method: 'DELETE', keepalive: true }).catch(() => {});
  }
}

/** Recupera o login pelo cookie quando o navegador apagou o que estava guardado. */
export async function restoreSession(kind: TokenKind): Promise<boolean> {
  if (getToken(kind)) return true;
  if (localStorage.getItem(LEFT[kind])) return false;
  try {
    const res = await fetch(`/api/auth/session/${kind}/restore`, { method: 'POST', signal: AbortSignal.timeout?.(4000) });
    const { token } = (await res.json()) as { token: string | null };
    if (!res.ok || !token || localStorage.getItem(LEFT[kind])) return false;
    if (!getToken(kind)) localStorage.setItem(KEY[kind], token);
    return true;
  } catch {
    return false;
  }
}

/** Troca o token usado pelo renovado, a não ser que a pessoa tenha saído ou entrado de novo no meio. */
function renewToken(kind: TokenKind, used: string | null, renewed: string | null) {
  if (renewed && used && getToken(kind) === used) setToken(kind, renewed, localStorage.getItem(KEY[kind]) === used);
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; auth?: TokenKind } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const used = opts.auth ? getToken(opts.auth) : null;
  if (used) headers.Authorization = `Bearer ${used}`;
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (opts.auth) renewToken(opts.auth, used, res.headers.get('x-renewed-token'));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && opts.auth && used && getToken(opts.auth) === used) setToken(opts.auth, null);
    throw new ApiError(res.status, data.error ?? 'Erro inesperado');
  }
  return data as T;
}

export const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "1º", "2º"... */
export const ord = (n: number) => `${n}º`;
