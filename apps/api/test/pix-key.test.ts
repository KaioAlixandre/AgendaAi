import { describe, expect, it } from 'vitest';
import { normalizePixKey } from '../src/lib/pix-key';

describe('normalizePixKey', () => {
  it('CPF: tira a pontuação e confere os dígitos', () => {
    expect(normalizePixKey('cpf', '529.982.247-25')).toBe('52998224725');
    expect(normalizePixKey('cpf', '529.982.247-24')).toBeNull();
    expect(normalizePixKey('cpf', '111.111.111-11')).toBeNull();
  });
  it('CNPJ: numérico e com letras', () => {
    expect(normalizePixKey('cnpj', '11.222.333/0001-81')).toBe('11222333000181');
    expect(normalizePixKey('cnpj', '12.abc.345/01de-35')).toBe('12ABC34501DE35');
    expect(normalizePixKey('cnpj', '11.222.333/0001-82')).toBeNull();
  });
  it('celular vai com +55', () => {
    expect(normalizePixKey('phone', '(11) 98888-7777')).toBe('+5511988887777');
    expect(normalizePixKey('phone', '8888-7777')).toBeNull();
  });
  it('e-mail e chave aleatória', () => {
    expect(normalizePixKey('email', ' Ze@Barbearia.com ')).toBe('ze@barbearia.com');
    expect(normalizePixKey('email', 'ze@')).toBeNull();
    expect(normalizePixKey('random', '123E4567-E89B-12D3-A456-426614174000')).toBe('123e4567-e89b-12d3-a456-426614174000');
    expect(normalizePixKey('random', '123e4567')).toBeNull();
  });
});
