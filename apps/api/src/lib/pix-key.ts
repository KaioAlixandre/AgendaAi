import type { PixKeyType } from '@prisma/client';
import { z } from 'zod';
import { normalizePhone } from './phone.js';

export const PIX_KEY_TYPES = ['cpf', 'cnpj', 'phone', 'email', 'random'] as const satisfies readonly PixKeyType[];

/** Dígitos verificadores (módulo 11). O CNPJ pode ter letras: cada caractere vale o código ASCII menos 48. */
function checkDigits(value: string, baseLen: number, maxWeight: number): boolean {
  for (let len = baseLen; len < baseLen + 2; len++) {
    let sum = 0;
    let weight = 2;
    for (let i = len - 1; i >= 0; i--) {
      sum += (value.charCodeAt(i) - 48) * weight;
      weight = weight === maxWeight ? 2 : weight + 1;
    }
    const rest = sum % 11;
    if (value.charCodeAt(len) - 48 !== (rest < 2 ? 0 : 11 - rest)) return false;
  }
  return true;
}

/** Chave no formato em que o Banco Central a registra (é assim que o app do banco reconhece). Null se inválida. */
export function normalizePixKey(type: PixKeyType, input: string): string | null {
  const raw = input.trim();
  switch (type) {
    case 'cpf': {
      const d = raw.replace(/[.\-\s]/g, '');
      return /^\d{11}$/.test(d) && !/^(\d)\1+$/.test(d) && checkDigits(d, 9, 11) ? d : null;
    }
    case 'cnpj': {
      const d = raw.replace(/[.\-/\s]/g, '').toUpperCase();
      return /^[A-Z0-9]{12}\d{2}$/.test(d) && !/^(\d)\1+$/.test(d) && checkDigits(d, 12, 9) ? d : null;
    }
    case 'phone': {
      const d = normalizePhone(raw);
      return d ? `+${d}` : null;
    }
    case 'email': {
      const e = raw.toLowerCase();
      return e.length <= 77 && z.string().email().safeParse(e).success ? e : null;
    }
    case 'random': {
      const u = raw.toLowerCase();
      return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(u) ? u : null;
    }
  }
}

export const PIX_KEY_ERROR: Record<PixKeyType, string> = {
  cpf: 'CPF inválido',
  cnpj: 'CNPJ inválido',
  phone: 'Celular inválido. Use DDD e número',
  email: 'E-mail inválido',
  random: 'Chave aleatória inválida. Copie a chave completa do app do banco',
};

export const shopPixKey = (shop: { pixKey: string | null; pixKeyType: PixKeyType | null; pixKeyName: string | null }) =>
  shop.pixKey && shop.pixKeyType ? { type: shop.pixKeyType, key: shop.pixKey, name: shop.pixKeyName } : null;
