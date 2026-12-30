export interface Service {
  id: number;
  name: string;
  priceCents: number;
  durationMin: number;
  imageUrl?: string | null;
}

export interface PublicProduct {
  id: number;
  name: string;
  priceCents: number;
  imageUrl: string | null;
  stockQty: number;
}

export interface MyOrder {
  id: number;
  status: 'pending' | 'done' | 'cancelled';
  totalCents: number;
  createdAt: string;
  items: { productId: number; name: string; priceCents: number; qty: number }[];
}

/** Atendimento finalizado ou pedido retirado, no Perfil do cliente. */
export interface HistoryItem {
  key: string;
  type: 'visit' | 'order';
  date: string;
  staffName: string | null;
  items: string[];
  totalCents: number;
}

export interface PublicEntry {
  id: number;
  name: string;
  status: 'waiting' | 'called' | 'in_service' | 'processing';
  position: number | null;
  waitMin: number | null;
  staffName: string | null;
}

export interface PublicQueue {
  open: boolean;
  /** Fechada à mão como pausa (ex.: almoço). */
  paused: boolean;
  pauseReason: string | null;
  /** Barbeiros atendendo agora. */
  barbers: number;
  waitingCount: number;
  newcomerWaitMin: number;
  entries: PublicEntry[];
}

export interface PublicShop {
  shop: { name: string; slug: string; logoUrl: string | null; bannerUrl: string | null; primaryColor: string; whatsapp: string | null };
  address: { line: string; reference: string | null; mapsUrl: string } | null;
  hours: { open: boolean; start: string; end: string }[] | null;
  schedule: { withinHours: boolean; label: string } | null;
  payments: string[];
  services: Service[];
  products: PublicProduct[];
  queue: PublicQueue;
}

export interface MyEntry {
  id: number;
  /** Química: hora prevista de retirar o produto */
  processingUntil: string | null;
  status: 'waiting' | 'called' | 'in_service' | 'processing';
  position: number | null;
  waitMin: number | null;
  staffName: string | null;
  items: { type: 'service' | 'product'; refId: number; name: string; priceCents: number; qty: number }[];
  totalCents: number;
  /** Pix gerado pelo barbeiro ao finalizar, esperando pagamento */
  pix: { id: number; amountCents: number; qrCode: string; qrBase64: string | null; expiresAt: string } | null;
}

export interface PixCharge {
  id: number;
  entryId: number;
  status: 'pending' | 'paid' | 'cancelled' | 'expired';
  amountCents: number;
  qrCode: string;
  qrBase64: string | null;
  ticketUrl: string | null;
  expiresAt: string;
}
