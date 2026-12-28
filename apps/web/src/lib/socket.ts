import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;
export function getSocket() {
  if (!socket) socket = io({ path: '/socket.io' });
  return socket;
}

/**
 * Escuta as mudanças da fila de uma barbearia em tempo real. `onReconnect` busca de novo o que
 * mudou enquanto a conexão estava fora (celular bloqueado, internet caiu).
 */
export function useShopEvents(slug: string | undefined, onUpdate: (payload: any) => void, onReconnect?: () => void) {
  useEffect(() => {
    if (!slug) return;
    const s = getSocket();
    const join = () => s.emit('join', slug);
    join();
    s.on('connect', join);
    s.on('queue:updated', onUpdate);
    if (onReconnect) s.io.on('reconnect', onReconnect);
    return () => {
      s.off('connect', join);
      s.off('queue:updated', onUpdate);
      if (onReconnect) s.io.off('reconnect', onReconnect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
}

/** Escuta um evento qualquer da sala da barbearia (ex.: whatsapp:updated). */
export function useShopEvent(slug: string | undefined, event: string, onEvent: (payload: any) => void) {
  useEffect(() => {
    if (!slug) return;
    const s = getSocket();
    const join = () => s.emit('join', slug);
    join();
    s.on('connect', join);
    s.on(event, onEvent);
    return () => {
      s.off('connect', join);
      s.off(event, onEvent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, event]);
}
