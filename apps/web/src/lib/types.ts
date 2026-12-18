export interface Service {
  id: number;
  name: string;
  priceCents: number;
  durationMin: number;
}

export interface PublicEntry {
  id: number;
  name: string;
  status: 'waiting' | 'called' | 'in_service';
  position: number | null;
  waitMin: number | null;
  staffName: string | null;
}

export interface PublicQueue {
  open: boolean;
  waitingCount: number;
  newcomerWaitMin: number;
  entries: PublicEntry[];
}

export interface PublicShop {
  shop: { name: string; slug: string; logoUrl: string | null; primaryColor: string };
  services: Service[];
  queue: PublicQueue;
}

export interface MyEntry {
  id: number;
  status: 'waiting' | 'called' | 'in_service';
  position: number | null;
  waitMin: number | null;
  staffName: string | null;
  items: { refId: number; name: string; priceCents: number }[];
  totalCents: number;
}
