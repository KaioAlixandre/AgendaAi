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

/** Esconde códigos de verificação (o texto do OTP não pode ficar visível para a equipe). */
export function maskCodes(text: string): string {
  return text.replace(/\b\d{6}\b/g, '••••••');
}

export function render(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Rótulos e variáveis de cada mensagem, para a tela de configuração. */
export const TEMPLATE_INFO: Record<NotificationType, { label: string; vars: string[] }> = {
  joined: { label: 'Entrou na fila', vars: ['nome', 'posicao', 'tempo', 'barbearia', 'link'] },
  almost: { label: 'Sua vez está chegando', vars: ['nome', 'posicao', 'tempo', 'barbearia', 'link'] },
  called: { label: 'É a sua vez', vars: ['nome', 'barbearia'] },
  no_show: { label: 'Saiu da fila (não compareceu)', vars: ['nome', 'barbearia', 'link'] },
  receipt: { label: 'Recibo / agradecimento', vars: ['nome', 'total', 'barbearia'] },
  otp: { label: 'Código de recuperação de senha', vars: ['codigo', 'barbearia'] },
};
