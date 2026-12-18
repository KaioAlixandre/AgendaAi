import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;
function getSocket() {
  if (!socket) socket = io({ path: '/socket.io' });
  return socket;
}

/** Escuta as mudanças da fila de uma barbearia em tempo real. */
export function useShopEvents(slug: string | undefined, onUpdate: (payload: any) => void) {
  useEffect(() => {
    if (!slug) return;
    const s = getSocket();
    const join = () => s.emit('join', slug);
    join();
    s.on('connect', join);
    s.on('queue:updated', onUpdate);
    return () => {
      s.off('connect', join);
      s.off('queue:updated', onUpdate);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
}
