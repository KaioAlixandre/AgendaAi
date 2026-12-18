import type { Service } from '../lib/types';
import { brl } from '../lib/api';

export default function ServicePicker({
  services,
  selected,
  onChange,
}: {
  services: Service[];
  selected: number[];
  onChange: (ids: number[]) => void;
}) {
  const toggle = (id: number) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div>
      {services.map((s) => {
        const on = selected.includes(s.id);
        return (
          <label key={s.id} className={`check ${on ? 'on' : ''}`}>
            <input type="checkbox" checked={on} onChange={() => toggle(s.id)} />
            <div className="grow">
              <strong>{s.name}</strong>
              <small>~{s.durationMin} min</small>
            </div>
            <strong>{brl(s.priceCents)}</strong>
          </label>
        );
      })}
    </div>
  );
}
