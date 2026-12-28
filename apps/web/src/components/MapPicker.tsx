import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { ExternalLink, LocateFixed, MapPin, X } from 'lucide-react';
import { currentPosition, findPoint, mapsLink } from '../lib/address';

const PIN = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIcon2x,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  shadowSize: [41, 41],
});

const BRASIL = { lat: -15.77972, lng: -47.92972 };
const round = (v: number) => Number(v.toFixed(7));

function tiles(mode: 'map' | 'satellite') {
  return mode === 'satellite'
    ? L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
      })
    : L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      });
}

/**
 * Modal para marcar a barbearia no mapa: toque no mapa ou arraste o pin
 * (baseado no ModalMapaLocalizacao do Mira Delivery).
 */
export default function MapPicker({
  lat,
  lng,
  startAt,
  address,
  saving,
  onClose,
  onConfirm,
}: {
  lat: number | null;
  lng: number | null;
  /** Ponto inicial quando ainda não há um salvo (ex.: GPS). */
  startAt?: { lat: number; lng: number } | null;
  address: string;
  saving: boolean;
  onClose: () => void;
  onConfirm: (lat: number, lng: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const pin = useRef<L.Marker | null>(null);
  const layer = useRef<L.TileLayer | null>(null);
  const initial = startAt ?? (lat != null && lng != null ? { lat, lng } : null);
  const [point, setPoint] = useState(initial ?? BRASIL);
  const [moved, setMoved] = useState(!!startAt);
  const [mode, setMode] = useState<'map' | 'satellite'>('map');
  const [gps, setGps] = useState(false);
  const [error, setError] = useState('');
  const [approx, setApprox] = useState(false);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);

  useEffect(() => {
    if (!box.current) return;
    const start = initial ?? BRASIL;
    const m = L.map(box.current, { center: [start.lat, start.lng], zoom: initial ? 17 : 4, zoomControl: false });
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    map.current = m;
    layer.current = tiles('map').addTo(m);
    const marker = L.marker([start.lat, start.lng], { draggable: true, autoPan: true, icon: PIN }).addTo(m);
    pin.current = marker;
    const sync = (p: L.LatLng) => {
      setPoint({ lat: round(p.lat), lng: round(p.lng) });
      setMoved(true);
      setApprox(false);
      setError('');
    };
    marker.on('dragend', () => sync(marker.getLatLng()));
    m.on('click', (e: L.LeafletMouseEvent) => {
      marker.setLatLng(e.latlng);
      sync(e.latlng);
    });
    const t = window.setTimeout(() => m.invalidateSize(), 120);
    // Sem ponto salvo: começa no endereço digitado, para só ajustar o pin.
    let alive = true;
    if (!initial && address) {
      findPoint(address.replace(/ · /g, ', '))
        .then((p) => {
          if (!alive || !p || !map.current) return;
          marker.setLatLng([p.lat, p.lng]);
          m.setView([p.lat, p.lng], 17);
          setPoint(p);
          setMoved(true);
          setApprox(true);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
      window.clearTimeout(t);
      m.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (layer.current) m.removeLayer(layer.current);
    layer.current = tiles(mode).addTo(m);
    layer.current.bringToBack();
  }, [mode]);

  async function locate() {
    setGps(true);
    setError('');
    try {
      const p = await currentPosition();
      setPoint(p);
      setMoved(true);
      pin.current?.setLatLng([p.lat, p.lng]);
      map.current?.setView([p.lat, p.lng], 17);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGps(false);
    }
  }

  const canSave = initial != null || moved;

  return (
    <div className="pn-modal-bg" onMouseDown={onClose}>
      <div className="pn-modal map-modal" role="dialog" aria-modal="true" aria-label="Localização da barbearia" onMouseDown={(e) => e.stopPropagation()}>
        <div className="pn-modal-head">
          <div>
            <h2>
              <MapPin size={20} /> Localização da barbearia
            </h2>
            <small className="att-muted">Toque no mapa ou arraste o pin até a porta da barbearia.</small>
          </div>
          <button className="pn-icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>
        {address && (
          <div className="map-address">
            <span>Endereço</span>
            {address}
          </div>
        )}
        <div className="map-wrap">
          <div ref={box} className="map-canvas" />
          <div className="map-modes" role="group" aria-label="Tipo de mapa">
            <button className={mode === 'map' ? 'on' : ''} onClick={() => setMode('map')}>
              Mapa
            </button>
            <button className={mode === 'satellite' ? 'on' : ''} onClick={() => setMode('satellite')}>
              Satélite
            </button>
          </div>
          <button className="map-gps" onClick={locate} disabled={gps}>
            <LocateFixed size={15} /> {gps ? 'Obtendo…' : 'Minha localização'}
          </button>
        </div>
        <p className="map-coords">
          {canSave ? `${point.lat}, ${point.lng}` : 'Nenhum ponto marcado ainda.'}
          {approx && ' · ponto aproximado pelo endereço, arraste o pin até a porta se precisar'}
        </p>
        {error && <div className="pn-error">{error}</div>}
        <div className="map-foot">
          <button className="pn-btn outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          {canSave && (
            <a className="pn-btn outline" href={mapsLink(point.lat, point.lng)} target="_blank" rel="noreferrer">
              <ExternalLink size={16} /> Google Maps
            </a>
          )}
          <button className="pn-btn" disabled={saving || !canSave} onClick={() => onConfirm(point.lat, point.lng)}>
            {saving ? 'Salvando…' : 'Confirmar local'}
          </button>
        </div>
      </div>
    </div>
  );
}
