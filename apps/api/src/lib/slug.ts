const MAX = 50;

/** "Barbearia do Zé & Filhos" -> "barbearia-do-ze-filhos". Vazio se não sobrar letra nem número. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX)
    .replace(/^-+|-+$/g, '');
}

/** Primeiro código livre: "barbearia-do-ze", "barbearia-do-ze-2", "barbearia-do-ze-3"... */
export function nextFreeSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}
