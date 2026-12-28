import type { Server } from 'socket.io';

let io: Server | null = null;

export function setIo(server: Server) {
  io = server;
}

/** Sala de uma barbearia: cliente, painel e TV escutam a mesma. */
export const shopRoom = (slug: string) => `shop:${slug}`;

/** Barbearias com alguma tela aberta agora. */
export function watchedShops(): string[] {
  const prefix = shopRoom('');
  return [...(io?.sockets.adapter.rooms.keys() ?? [])].filter((r) => r.startsWith(prefix)).map((r) => r.slice(prefix.length));
}

export function emitToShop(slug: string, event: string, payload: unknown) {
  io?.to(shopRoom(slug)).emit(event, payload);
}
