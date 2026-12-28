import { describe, expect, it } from 'vitest';
import { pauseInfo, shouldAutoReply } from '../src/queue/logic';
import { DEFAULT_TEMPLATES } from '../src/messages/templates';
import { formatOpeningHours } from '../src/lib/operation';
import { render, waitText } from '../src/messages/templates';
import { senderPhoneOf } from '../src/messages/auto-reply';

const t = (iso: string) => new Date(iso);

describe('espera nas mensagens da fila', () => {
  const msg = (type: 'joined' | 'almost', posicao: number, tempo: number) =>
    render(DEFAULT_TEMPLATES[type], { nome: 'Ana', barbearia: 'Zé', link: 'x', posicao, tempo, espera: waitText(type, posicao, tempo) });

  it('o 1º da fila não recebe tempo, e só o barbeiro diz que pode vir', () => {
    for (const type of ['joined', 'almost'] as const) {
      expect(msg(type, 1, 30)).toContain('Você é o próximo!');
      expect(msg(type, 1, 30)).not.toMatch(/pode vir/i);
      expect(msg(type, 1, 30)).not.toMatch(/min\b|\{/);
    }
  });
  it('os demais recebem o tempo', () => {
    expect(msg('joined', 2, 30)).toContain('Espera estimada: ~30 min.');
    expect(msg('almost', 2, 30)).toContain('Faltam cerca de 30 min');
  });
});

describe('shouldAutoReply', () => {
  it('responde o primeiro contato', () => {
    expect(shouldAutoReply(null, false, null)).toBe(true);
  });
  it('fechada: responde uma vez só no mesmo período', () => {
    const last = { lastOpen: false, lastRepliedAt: t('2026-12-20T02:00:00Z') };
    expect(shouldAutoReply(last, false, t('2026-12-19T22:00:00Z'))).toBe(false);
  });
  it('quem falou com a loja fechada recebe o link quando a loja abre', () => {
    const last = { lastOpen: false, lastRepliedAt: t('2026-12-20T02:00:00Z') };
    expect(shouldAutoReply(last, true, t('2026-12-20T12:00:00Z'))).toBe(true);
  });
  it('aberta: não repete o link no mesmo período', () => {
    const last = { lastOpen: true, lastRepliedAt: t('2026-12-20T13:00:00Z') };
    expect(shouldAutoReply(last, true, t('2026-12-20T12:00:00Z'))).toBe(false);
  });
  it('novo período no mesmo estado (fechou e abriu de novo): responde de novo', () => {
    const last = { lastOpen: true, lastRepliedAt: t('2026-12-19T13:00:00Z') };
    expect(shouldAutoReply(last, true, t('2026-12-20T12:00:00Z'))).toBe(true);
  });
});

describe('formatOpeningHours', () => {
  it('junta dias seguidos iguais começando pela segunda', () => {
    const wk = { open: true, start: '09:00', end: '19:00' };
    const openingHours = [
      { open: false, start: '09:00', end: '19:00' },
      wk, wk, wk, wk, wk,
      { open: true, start: '08:00', end: '14:00' },
    ];
    expect(formatOpeningHours({ openingHours })).toBe(
      'Segunda a Sexta: 09:00 às 19:00\nSábado: 08:00 às 14:00\nDomingo: fechado',
    );
  });
});

describe('render sem nome', () => {
  it('remove a vírgula do "Olá, !"', () => {
    expect(render('Olá, {nome}! Oi', { nome: '' })).toBe('Olá! Oi');
    expect(render('Olá, {nome}! Oi', { nome: 'Ana' })).toBe('Olá, Ana! Oi');
  });
});

describe('senderPhoneOf', () => {
  it('pega o telefone e ignora grupos e LID', () => {
    expect(senderPhoneOf({ senderPhone: '5511999998888', remoteJid: '5511999998888@s.whatsapp.net' })).toBe('5511999998888');
    expect(senderPhoneOf({ remoteJid: '11999998888@s.whatsapp.net' })).toBe('5511999998888');
    expect(senderPhoneOf({ isGroup: true, senderPhone: '5511999998888' })).toBeNull();
    expect(senderPhoneOf({ remoteJid: '123456789012345@lid' })).toBeNull();
  });
});

describe('pausa', () => {
  const at = new Date('2026-12-20T15:00:00Z');
  it('fechada com pausedAt é pausa; aberta ou sem pausedAt não', () => {
    expect(pauseInfo({ queueOpen: false, pausedAt: at, pauseReason: 'Almoço' })).toEqual({ paused: true, pauseReason: 'Almoço' });
    expect(pauseInfo({ queueOpen: false, pausedAt: null, pauseReason: null })).toEqual({ paused: false, pauseReason: null });
    expect(pauseInfo({ queueOpen: true, pausedAt: at, pauseReason: 'Almoço' })).toEqual({ paused: false, pauseReason: null });
  });
  it('mensagem de pausa mostra o motivo só quando existe', () => {
    const vars = { nome: 'Ana', barbearia: 'Barba Negra' };
    expect(render(DEFAULT_TEMPLATES.welcome_paused, { ...vars, motivo: '\n*Motivo:* Almoço' })).toContain('pausada no momento.\n*Motivo:* Almoço');
    expect(render(DEFAULT_TEMPLATES.welcome_paused, { ...vars, motivo: '' })).not.toContain('Motivo');
  });
});
