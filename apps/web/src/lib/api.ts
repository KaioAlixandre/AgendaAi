export type TokenKind = 'customer' | 'staff';
const KEY: Record<TokenKind, string> = { customer: 'agendaai.customer', staff: 'agendaai.staff' };

export function getToken(kind: TokenKind) {
  return sessionStorage.getItem(KEY[kind]) ?? localStorage.getItem(KEY[kind]);
}
/** remember = false guarda o login só até fechar o navegador. */
export function setToken(kind: TokenKind, token: string | null, remember = true) {
  sessionStorage.removeItem(KEY[kind]);
  localStorage.removeItem(KEY[kind]);
  if (token) (remember ? localStorage : sessionStorage).setItem(KEY[kind], token);
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; auth?: TokenKind } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth) {
    const t = getToken(opts.auth);
    if (t) headers.Authorization = `Bearer ${t}`;
  }
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && opts.auth) setToken(opts.auth, null);
    throw new ApiError(res.status, data.error ?? 'Erro inesperado');
  }
  return data as T;
}

export const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "1º", "2º"... */
export const ord = (n: number) => `${n}º`;
