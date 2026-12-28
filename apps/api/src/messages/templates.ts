import type { NotificationType } from '@prisma/client';

export const DEFAULT_TEMPLATES: Record<NotificationType, string> = {
  joined:
    'Olá, {nome}! Você entrou na fila da *{barbearia}*.\nPosição: {posicao}º • {espera}\nAcompanhe: {link}',
  almost:
    '{nome}, sua vez está chegando na *{barbearia}*! Você é o {posicao}º da fila. {espera} 💈',
  called: '{nome}, é a sua vez na *{barbearia}*! Pode vir. ✂️',
  no_show:
    '{nome}, chamamos você na *{barbearia}* mas não te encontramos, então você saiu da fila. Se quiser, entre de novo: {link}',
  receipt: 'Obrigado, {nome}! Atendimento na *{barbearia}* finalizado.\nTotal: {total}\nVolte sempre! 💈',
  otp: 'Seu código Filux: {codigo}. Ele vale por 10 minutos.',
  pix_key:
    '{nome}, segue o Pix da *{barbearia}* 💈\nValor: *{valor}*{titular}\n\nA chave está na próxima mensagem, é só copiar e colar no app do banco 👇',
  welcome_open:
    'Olá, {nome}! 👋 Bem-vindo(a) à *{barbearia}*.\nA fila está aberta! Entre por aqui e acompanhe sua vez pelo celular:\n{link}',
  welcome_paused:
    'Olá, {nome}! 👋 A fila da *{barbearia}* está pausada no momento.{motivo}\n\nAssim que reabrir, mande uma mensagem que te enviamos o link para entrar. 💈',
  welcome_closed:
    'Olá, {nome}! 👋 A *{barbearia}* está fechada agora. {proxima_abertura}.\n\n*Horário de funcionamento:*\n{horarios}\n\nQuando estivermos abertos, mande uma mensagem que te enviamos o link da fila. 💈',
};

/** Texto pronto de {espera}: o 1º da fila não recebe tempo nem "pode vir", porque quem chama é o barbeiro. */
export function waitText(type: NotificationType, position: number, minutes: number): string {
  if (position === 1) return 'Você é o próximo! Fique por perto: avisamos aqui quando o barbeiro te chamar.';
  return type === 'almost' ? `Faltam cerca de ${minutes} min, já pode ir voltando.` : `Espera estimada: ~${minutes} min.`;
}

/** Esconde códigos de verificação (o texto do OTP não pode ficar visível para a equipe). */
export function maskCodes(text: string): string {
  return text.replace(/\b\d{6}\b/g, '••••••');
}

export function render(template: string, vars: Record<string, string | number>): string {
  const out = template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  // Sem nome (contato sem nome no WhatsApp): "Olá, !" vira "Olá!".
  return vars.nome === '' ? out.replace(/,\s*(?=[!?.])/g, '') : out;
}

/** Rótulos e variáveis de cada mensagem, para a tela de configuração. */
export const TEMPLATE_INFO: Record<NotificationType, { label: string; vars: string[] }> = {
  joined: { label: 'Entrou na fila', vars: ['nome', 'posicao', 'espera', 'barbearia', 'link'] },
  almost: { label: 'Sua vez está chegando', vars: ['nome', 'posicao', 'espera', 'barbearia', 'link'] },
  called: { label: 'É a sua vez', vars: ['nome', 'barbearia'] },
  no_show: { label: 'Saiu da fila (não compareceu)', vars: ['nome', 'barbearia', 'link'] },
  receipt: { label: 'Recibo / agradecimento', vars: ['nome', 'total', 'barbearia'] },
  otp: { label: 'Código de recuperação de senha', vars: ['codigo', 'barbearia'] },
  pix_key: { label: 'Chave Pix (enviada ao finalizar)', vars: ['nome', 'valor', 'titular', 'barbearia'] },
  welcome_open: { label: 'Resposta automática (fila aberta)', vars: ['nome', 'barbearia', 'link'] },
  welcome_paused: { label: 'Resposta automática (fila pausada)', vars: ['nome', 'barbearia', 'motivo'] },
  welcome_closed: {
    label: 'Resposta automática (fila fechada)',
    vars: ['nome', 'barbearia', 'proxima_abertura', 'horarios'],
  },
};
