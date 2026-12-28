/** CEP, endereço por coordenadas e GPS — igual ao Mira Delivery (ViaCEP + OpenStreetMap). */

export interface FoundAddress {
  zip: string;
  street: string;
  district: string;
  city: string;
  state: string;
  number?: string;
}

export const onlyDigits = (v: string) => v.replace(/\D/g, '');

export function formatZip(v: string) {
  const d = onlyDigits(v).slice(0, 8);
  return d.length <= 5 ? d : `${d.slice(0, 5)}-${d.slice(5)}`;
}

export async function findByZip(zip: string): Promise<FoundAddress> {
  const d = onlyDigits(zip);
  if (d.length !== 8) throw new Error('Informe um CEP com 8 dígitos');
  const res = await fetch(`https://viacep.com.br/ws/${d}/json/`);
  if (!res.ok) throw new Error('Não foi possível consultar o CEP agora');
  const j = (await res.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
  if (j.erro) throw new Error('CEP não encontrado');
  return {
    zip: d,
    street: (j.logradouro ?? '').trim(),
    district: (j.bairro ?? '').trim(),
    city: (j.localidade ?? '').trim(),
    state: (j.uf ?? '').trim().toUpperCase(),
  };
}

const UF: Record<string, string> = {
  acre: 'AC', alagoas: 'AL', amapá: 'AP', amazonas: 'AM', bahia: 'BA', ceará: 'CE', 'distrito federal': 'DF',
  'espírito santo': 'ES', goiás: 'GO', maranhão: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS',
  'minas gerais': 'MG', pará: 'PA', paraíba: 'PB', paraná: 'PR', pernambuco: 'PE', piauí: 'PI',
  'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondônia: 'RO',
  roraima: 'RR', 'santa catarina': 'SC', 'são paulo': 'SP', sergipe: 'SE', tocantins: 'TO',
};

/** Endereço aproximado de um ponto no mapa (OpenStreetMap Nominatim). */
export async function findByPoint(lat: number, lng: number): Promise<FoundAddress> {
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.search = new URLSearchParams({ lat: String(lat), lon: String(lng), format: 'json', addressdetails: '1', zoom: '18' }).toString();
  const res = await fetch(url, { headers: { Accept: 'application/json', 'Accept-Language': 'pt-BR,pt;q=0.9' } });
  if (!res.ok) throw new Error('Não foi possível achar o endereço desse ponto');
  const j = (await res.json()) as { error?: string; address?: Record<string, string | undefined> };
  if (j.error || !j.address) throw new Error('Endereço não encontrado para esse ponto');
  const a = j.address;
  const iso = a['ISO3166-2-lvl4'];
  return {
    zip: onlyDigits(a.postcode ?? '').slice(0, 8),
    street: (a.road || a.pedestrian || a.residential || '').trim(),
    district: (a.suburb || a.neighbourhood || a.city_district || '').trim(),
    city: (a.city || a.town || a.village || a.municipality || '').trim(),
    state: iso?.startsWith('BR-') ? iso.slice(3) : UF[(a.state ?? '').toLowerCase()] ?? '',
    number: a.house_number?.trim() || undefined,
  };
}

export function currentPosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Este navegador não informa a localização'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: Number(p.coords.latitude.toFixed(7)), lng: Number(p.coords.longitude.toFixed(7)) }),
      (e) =>
        reject(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? 'Permissão de localização negada no navegador'
              : e.code === e.POSITION_UNAVAILABLE
                ? 'Não foi possível obter a localização'
                : 'Demorou demais para obter a localização',
          ),
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

export const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/** Ponto aproximado de um endereço digitado (OpenStreetMap Nominatim). */
export async function findPoint(query: string): Promise<{ lat: number; lng: number } | null> {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({ q: query, format: 'json', limit: '1', countrycodes: 'br' }).toString();
  const res = await fetch(url, { headers: { Accept: 'application/json', 'Accept-Language': 'pt-BR,pt;q=0.9' } });
  if (!res.ok) return null;
  const [hit] = (await res.json()) as { lat: string; lon: string }[];
  return hit ? { lat: Number(Number(hit.lat).toFixed(7)), lng: Number(Number(hit.lon).toFixed(7)) } : null;
}
