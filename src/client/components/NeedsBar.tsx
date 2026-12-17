import { useMemo } from 'react';
import type { WorldSnapshot } from '../../shared/types';
import { computeLivingNeeds, type LivingNeeds } from '../../shared/needs';

const METERS: { key: keyof LivingNeeds; label: string; color: string }[] = [
  { key: 'fullness', label: 'Fullness', color: '#6ba867' },
  { key: 'energy', label: 'Energy', color: '#e5a44d' },
  { key: 'wonder', label: 'Wonder', color: '#8f6bd9' },
  { key: 'joy', label: 'Joy', color: '#e8c448' },
  { key: 'calm', label: 'Calm', color: '#5fa8d3' },
];

export function NeedsBar({ snapshot }: { snapshot: WorldSnapshot | null }) {
  const entries = useMemo(() => computeLivingNeeds(snapshot), [snapshot]);
  if (entries.length === 0) return null;

  return (
    <div
      className="needs-bar"
      role="status"
      aria-label="Living mood"
      title="A gentle, moment-to-moment read of their mood — not a meter to keep filled."
    >
      {entries.map((entry) => (
        <div key={entry.name} className={`needs-row${entry.isPrimary ? ' primary' : ' secondary'}`}>
          <span className="needs-who">
            <span className="needs-who-name">{entry.name}</span>
            {!entry.isPrimary && <span className="needs-who-role">companion</span>}
          </span>
          <div className="needs-meters">
            {METERS.map((m) => {
              const val = entry.needs[m.key];
              return (
                <div key={m.key} className="needs-meter" title={`${entry.name} · ${m.label}: ${val}%`}>
                  {entry.isPrimary && (
                    <div className="needs-meter-label">
                      <span className="needs-dot" style={{ background: m.color }} aria-hidden="true" />
                      <span>{m.label}</span>
                    </div>
                  )}
                  <div className="needs-track">
                    <div className="needs-fill" style={{ width: `${val}%`, background: m.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
