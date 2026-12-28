import { describe, expect, it } from 'vitest';
import { nextFreeSlug, slugify } from '../src/lib/slug';

describe('slugify', () => {
  it('tira acentos, símbolos e espaços', () => {
    expect(slugify('  Barbearia do Zé & Filhos! ')).toBe('barbearia-do-ze-filhos');
    expect(slugify('São João')).toBe('sao-joao');
  });

  it('fica vazio quando não há letra nem número', () => {
    expect(slugify('!!! ✂️')).toBe('');
  });

  it('não termina em hífen quando corta nomes longos', () => {
    const s = slugify('a'.repeat(49) + ' barbearia');
    expect(s).toBe('a'.repeat(49));
  });
});

describe('nextFreeSlug', () => {
  it('usa o próprio nome quando está livre', () => {
    expect(nextFreeSlug('navalha', ['navalha-de-ouro'])).toBe('navalha');
  });

  it('pula os números já usados', () => {
    expect(nextFreeSlug('navalha', ['navalha', 'navalha-2'])).toBe('navalha-3');
  });
});
