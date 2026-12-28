import { useEffect, useRef, useState } from 'react';
import { Banknote, CalendarClock, Copy, CreditCard, Eye, LocateFixed, MapPin, QrCode, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import { currentPosition, findByPoint, findByZip, formatZip, onlyDigits } from '../lib/address';
import { CardHead, Switch, useFeedback } from './CfgUi';
import MapPicker from './MapPicker';
import { usePanelRefresh, type PayMethod } from './PanelShell';

// ---------------------------------------------------------------- horários

export interface Day {
  open: boolean;
  start: string;
  end: string;
}

const DAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
/** Sugestão enquanto a barbearia não salvou: segunda a sábado, 9h às 19h. */
const SUGGESTED: Day[] = DAYS.map((_, i) => ({ open: i !== 0, start: '09:00', end: i === 6 ? '17:00' : '19:00' }));

export function HoursCard({ hours, onSaved }: { hours: Day[] | null; onSaved: () => void }) {
  const [days, setDays] = useState<Day[]>(hours ?? SUGGESTED);
  const fb = useFeedback();
  const set = (i: number, patch: Partial<Day>) => {
    fb.clear();
    setDays(days.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  };
  const firstOpen = days.find((d) => d.open);
  const changed = JSON.stringify(days) !== JSON.stringify(hours);

  return (
    <section className="pn-card cfg-card">
      <CardHead
        icon={<CalendarClock size={22} />}
        title="Horário de funcionamento"
        text="Os dias e horários em que a barbearia atende. Aparecem para o cliente na página da fila."
      />
      {!hours && <div className="pn-alert">Ainda não salvo: esta é uma sugestão. Ajuste e salve.</div>}
      <div className="hours">
        {days.map((d, i) => (
          <div className={`hours-row ${d.open ? 'on' : ''}`} key={i}>
            <label className="hours-day">
              <Switch on={d.open} label={`${DAYS[i]}: ${d.open ? 'fechar' : 'abrir'}`} onClick={() => set(i, { open: !d.open })} />
              <span className="full">{DAYS[i]}</span>
              <span className="short">{SHORT[i]}</span>
            </label>
            {d.open ? (
              <div className="hours-time">
                <input type="time" value={d.start} aria-label={`${DAYS[i]}: abre`} onChange={(e) => set(i, { start: e.target.value })} />
                <span>até</span>
                <input type="time" value={d.end} aria-label={`${DAYS[i]}: fecha`} onChange={(e) => set(i, { end: e.target.value })} />
              </div>
            ) : (
              <span className="hours-closed">Fechado</span>
            )}
          </div>
        ))}
      </div>
      {fb.view}
      <div className="cfg-foot spread">
        <button
          className="pn-btn outline sm"
          disabled={!firstOpen}
          title="Usa o horário do primeiro dia aberto em todos os dias abertos"
          onClick={() => firstOpen && setDays(days.map((d) => (d.open ? { ...d, start: firstOpen.start, end: firstOpen.end } : d)))}
        >
          <Copy size={15} /> Mesmo horário em todos
        </button>
        <button
          className="pn-btn"
          disabled={!changed && !!hours}
          onClick={() =>
            fb.run(async () => {
              await api('/panel/settings/hours', { method: 'PUT', auth: 'staff', body: { days } });
              onSaved();
              return 'Horários salvos.';
            })
          }
        >
          Salvar horários
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- endereço

export interface Address {
  zip: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  reference: string | null;
  latitude: number | null;
  longitude: number | null;
}

type Form = Omit<Record<keyof Address, string>, 'latitude' | 'longitude'> & { latitude: number | null; longitude: number | null };

const toForm = (a: Address): Form => ({
  zip: a.zip ?? '',
  street: a.street ?? '',
  number: a.number ?? '',
  complement: a.complement ?? '',
  district: a.district ?? '',
  city: a.city ?? '',
  state: a.state ?? '',
  reference: a.reference ?? '',
  latitude: a.latitude,
  longitude: a.longitude,
});

export function AddressCard({ address, onSaved }: { address: Address; onSaved: () => void }) {
  const [f, setF] = useState<Form>(() => toForm(address));
  const [saved, setSaved] = useState<Form>(() => toForm(address));
  const [zipBusy, setZipBusy] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [map, setMap] = useState<{ startAt: { lat: number; lng: number } | null } | null>(null);
  const [mapSaving, setMapSaving] = useState(false);
  const fb = useFeedback();
  const lookedUp = useRef(onlyDigits(address.zip ?? ''));
  const set = (patch: Partial<Form>) => {
    fb.clear();
    setF((cur) => ({ ...cur, ...patch }));
  };

  // CEP completo → preenche rua, bairro, cidade e estado (ViaCEP), como no Mira.
  useEffect(() => {
    const zip = onlyDigits(f.zip);
    if (zip.length !== 8 || zip === lookedUp.current) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      setZipBusy(true);
      try {
        const a = await findByZip(zip);
        if (cancelled) return;
        lookedUp.current = zip;
        setF((cur) => ({
          ...cur,
          street: a.street || cur.street,
          district: a.district || cur.district,
          city: a.city || cur.city,
          state: a.state || cur.state,
        }));
      } catch (e) {
        if (!cancelled) {
          lookedUp.current = zip;
          fb.run(async () => Promise.reject(e));
        }
      } finally {
        if (!cancelled) setZipBusy(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.zip]);

  async function save(form: Form) {
    await api('/panel/settings/address', { method: 'PUT', auth: 'staff', body: form });
    setSaved(form);
    onSaved();
  }

  async function confirmPoint(lat: number, lng: number) {
    setMapSaving(true);
    let next: Form = { ...f, latitude: lat, longitude: lng };
    try {
      // Completa só o que estiver em branco com o endereço do ponto.
      const a = await findByPoint(lat, lng);
      next = {
        ...next,
        zip: next.zip || a.zip,
        street: next.street || a.street,
        number: next.number || a.number || '',
        district: next.district || a.district,
        city: next.city || a.city,
        state: next.state || a.state,
      };
      if (a.zip) lookedUp.current = a.zip;
    } catch {
      // Sem endereço do ponto: salva só as coordenadas.
    }
    await fb.run(async () => {
      await save(next);
      setF(next);
      setMap(null);
      return 'Localização salva.';
    });
    setMapSaving(false);
  }

  async function useGps() {
    setGpsBusy(true);
    try {
      setMap({ startAt: await currentPosition() });
    } catch (e) {
      fb.run(async () => Promise.reject(e));
    } finally {
      setGpsBusy(false);
    }
  }

  const hasPoint = f.latitude != null && f.longitude != null;
  const changed = JSON.stringify(f) !== JSON.stringify(saved);
  const line = [
    [f.street, f.number].filter(Boolean).join(', '),
    f.district,
    [f.city, f.state].filter(Boolean).join(' - '),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className="pn-card cfg-card">
      <CardHead icon={<MapPin size={22} />} title="Endereço" text="Onde fica a barbearia. O cliente vê o endereço e um botão para abrir no mapa." />
      <div className="addr-grid">
        <label className="pn-field">
          <span>{zipBusy ? 'CEP (buscando…)' : 'CEP'}</span>
          <input
            inputMode="numeric"
            value={formatZip(f.zip)}
            onChange={(e) => set({ zip: onlyDigits(e.target.value).slice(0, 8) })}
            placeholder="00000-000"
          />
        </label>
        <label className="pn-field">
          <span>Número</span>
          <input value={f.number} maxLength={20} onChange={(e) => set({ number: e.target.value })} placeholder="Ex.: 123 ou S/N" />
        </label>
        <label className="pn-field wide">
          <span>Rua</span>
          <input value={f.street} maxLength={150} disabled={zipBusy} onChange={(e) => set({ street: e.target.value })} placeholder="Ex.: Rua das Flores" />
        </label>
        <label className="pn-field">
          <span>Complemento</span>
          <input value={f.complement} maxLength={100} onChange={(e) => set({ complement: e.target.value })} placeholder="Sala, loja…" />
        </label>
        <label className="pn-field">
          <span>Bairro</span>
          <input value={f.district} maxLength={100} disabled={zipBusy} onChange={(e) => set({ district: e.target.value })} placeholder="Ex.: Centro" />
        </label>
        <label className="pn-field">
          <span>Cidade</span>
          <input value={f.city} maxLength={100} disabled={zipBusy} onChange={(e) => set({ city: e.target.value })} />
        </label>
        <label className="pn-field">
          <span>Estado</span>
          <input
            value={f.state}
            maxLength={2}
            disabled={zipBusy}
            onChange={(e) => set({ state: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })}
            placeholder="SP"
          />
        </label>
        <label className="pn-field wide">
          <span>Ponto de referência (opcional)</span>
          <input value={f.reference} maxLength={150} onChange={(e) => set({ reference: e.target.value })} placeholder="Ex.: ao lado da padaria" />
        </label>
      </div>

      <div className="addr-map">
        <div>
          <strong>Localização no mapa</strong>
          <small>{hasPoint ? `Marcada: ${f.latitude}, ${f.longitude}` : 'Ainda não marcada. Ajuda o cliente a chegar certinho.'}</small>
        </div>
        <div className="addr-map-actions">
          <button className="pn-btn outline sm" onClick={() => setMap({ startAt: null })}>
            <Eye size={15} /> {hasPoint ? 'Ver / ajustar' : 'Marcar no mapa'}
          </button>
          <button className="pn-btn outline sm" onClick={useGps} disabled={gpsBusy}>
            <LocateFixed size={15} /> {gpsBusy ? 'Obtendo…' : 'Usar localização atual'}
          </button>
        </div>
      </div>

      {fb.view}
      <div className="cfg-foot">
        {changed && (
          <button className="pn-btn outline" onClick={() => setF(saved)}>
            Desfazer
          </button>
        )}
        <button
          className="pn-btn"
          disabled={!changed || zipBusy}
          onClick={() =>
            fb.run(async () => {
              await save(f);
              return 'Endereço salvo.';
            })
          }
        >
          Salvar endereço
        </button>
      </div>

      {map && (
        <MapPicker
          lat={f.latitude}
          lng={f.longitude}
          startAt={map.startAt}
          address={line}
          saving={mapSaving}
          onClose={() => setMap(null)}
          onConfirm={confirmPoint}
        />
      )}
    </section>
  );
}

// ---------------------------------------------------------------- pagamentos

const PAYMENTS: { id: PayMethod; label: string; hint: string; icon: JSX.Element }[] = [
  { id: 'pix_manual', label: 'Pix', hint: 'O cliente paga pelo Pix da barbearia e você confere.', icon: <QrCode size={20} /> },
  { id: 'cash', label: 'Dinheiro', hint: 'Entra na gaveta do caixa.', icon: <Banknote size={20} /> },
  { id: 'debit', label: 'Cartão de débito', hint: 'Na maquininha.', icon: <CreditCard size={20} /> },
  { id: 'credit', label: 'Cartão de crédito', hint: 'Na maquininha.', icon: <CreditCard size={20} /> },
];

export function PaymentsCard({ accepted }: { accepted: PayMethod[] }) {
  const refresh = usePanelRefresh();
  const [list, setList] = useState<PayMethod[]>(accepted);
  const [saved, setSaved] = useState<PayMethod[]>(accepted);
  const fb = useFeedback();
  const changed = [...list].sort().join() !== [...saved].sort().join();
  const toggle = (m: PayMethod) => {
    fb.clear();
    setList(list.includes(m) ? list.filter((x) => x !== m) : [...list, m]);
  };

  return (
    <section className="pn-card cfg-card">
      <CardHead
        icon={<Wallet size={22} />}
        title="Formas de pagamento aceitas"
        text="Aparecem para o cliente e são as opções na hora de cobrar um atendimento ou uma venda no caixa."
      />
      {PAYMENTS.map((p) => (
        <div className="cfg-row" key={p.id}>
          <div className="pay-opt">
            <span className={`pay-opt-icon ${list.includes(p.id) ? 'on' : ''}`}>{p.icon}</span>
            <div>
              <strong>{p.label}</strong>
              <small>{p.hint}</small>
            </div>
          </div>
          <Switch on={list.includes(p.id)} label={`${p.label}: ${list.includes(p.id) ? 'desativar' : 'ativar'}`} onClick={() => toggle(p.id)} />
        </div>
      ))}
      {!list.length && <div className="pn-error">Deixe pelo menos uma forma ativa.</div>}
      {fb.view}
      <div className="cfg-foot">
        <button
          className="pn-btn"
          disabled={!changed || !list.length}
          onClick={() =>
            fb.run(async () => {
              await api('/panel/settings/payments', { method: 'PUT', auth: 'staff', body: { methods: list } });
              setSaved(list);
              await refresh();
              return 'Formas de pagamento salvas.';
            })
          }
        >
          Salvar
        </button>
      </div>
    </section>
  );
}
