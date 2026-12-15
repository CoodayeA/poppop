import { useEffect, useId, useMemo, useRef, useState } from 'react';

const FALLBACK_TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Anchorage',
  'Pacific/Honolulu',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Rome',
  'Europe/Stockholm',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Kolkata',
  'Australia/Sydney',
  'Pacific/Auckland',
  'UTC',
];

function getSupportedTimezones(): string[] {
  try {
    const fn = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    if (typeof fn === 'function') {
      const vals = fn('timeZone');
      if (vals.length > 0) return vals;
    }
  } catch {
    // ignore
  }
  return FALLBACK_TIMEZONES;
}

function formatOffsetLabel(tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date());
    const offset = parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    return offset ? `${tz.replace(/_/g, ' ')} (${offset})` : tz.replace(/_/g, ' ');
  } catch {
    return tz;
  }
}

export function TimezoneSelect({
  value,
  onChange,
  required,
}: {
  value: string;
  onChange: (tz: string) => void;
  required?: boolean;
}) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const allOptions = useMemo(
    () => getSupportedTimezones().map((tz) => ({ tz, label: formatOffsetLabel(tz) })),
    [],
  );
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const selectedLabel = useMemo(() => formatOffsetLabel(value), [value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allOptions.slice(0, 40);
    const terms = q.split(/\s+/).filter(Boolean);
    return allOptions
      .filter((opt) => {
        const hay = opt.label.toLowerCase() + ' ' + opt.tz.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 40);
  }, [allOptions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const choose = (tz: string) => {
    onChange(tz);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="tz-select" ref={wrapRef}>
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        value={open ? query : selectedLabel}
        placeholder="Type city, region, or UTC offset…"
        required={required}
        onFocus={() => {
          setOpen(true);
          setQuery('');
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          if (!open) setOpen(true);
        }}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
            setOpen(true);
            return;
          }
          if (!open) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((i) => Math.min(Math.max(filtered.length - 1, 0), i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const pick = filtered[activeIndex];
            if (pick) choose(pick.tz);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
            setQuery('');
          }
        }}
      />
      {open && (
        <ul id={listId} className="tz-dropdown" role="listbox">
          {filtered.length === 0 ? (
            <li className="tz-empty">No matching timezone</li>
          ) : (
            filtered.map((opt, idx) => (
              <li
                key={opt.tz}
                role="option"
                aria-selected={opt.tz === value}
                className={`tz-option${opt.tz === value ? ' selected' : ''}${idx === activeIndex ? ' highlighted' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(opt.tz);
                }}
              >
                {opt.label}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
