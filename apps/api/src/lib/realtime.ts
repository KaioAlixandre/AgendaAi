import type { Server } from 'socket.io';

let io: Server | null = null;

export function setIo(server: Server) {
  io = server;
}

/** Sala de uma barbearia: cliente, painel e TV escutam a mesma. */
export const shopRoom = (slug: string) => `shop:${slug}`;

export function emitToShop(slug: string, event: string, payload: unknown) {
  io?.to(shopRoom(slug)).emit(event, payload);
}
