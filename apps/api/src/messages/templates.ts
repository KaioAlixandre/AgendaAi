import type { NotificationType } from '@prisma/client';

export const DEFAULT_TEMPLATES: Record<NotificationType, string> = {
  joined:
    'Olá, {nome}! Você entrou na fila da *{barbearia}*.\nPosição: {posicao}º • Espera estimada: ~{tempo} min.\nAcompanhe: {link}',
  almost:
    '{nome}, sua vez está chegando na *{barbearia}*! Faltam cerca de {tempo} min ({posicao}º da fila). Já pode ir voltando. 💈',
  called: '{nome}, é a sua vez na *{barbearia}*! Pode vir. ✂️',
  no_show:
    '{nome}, chamamos você na *{barbearia}* mas não te encontramos, então você saiu da fila. Se quiser, entre de novo: {link}',
  receipt: 'Obrigado, {nome}! Atendimento na *{barbearia}* finalizado.\nTotal: {total}\nVolte sempre! 💈',
  otp: 'Seu código AgendaAi: {codigo}. Ele vale por 10 minutos.',
};

export function render(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}
