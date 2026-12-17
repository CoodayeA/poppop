import { useEffect, useRef } from 'react';
import type { VisitorWisp } from '../../shared/types';

interface WatchersPanelProps {
  others: VisitorWisp[];
  watchers: number;
  waved: boolean;
  onWave: () => void;
  onClose: () => void;
}

/** Who else is in the clearing right now, with a one-tap wave. Triggers carry data-watchers-trigger. */
export function WatchersPanel({ others, watchers, waved, onWave, onClose }: WatchersPanelProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || ref.current?.contains(target) || target.closest('[data-watchers-trigger]')) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // Anyone counted but not yet drifting about (e.g. still loading) shows up as a quiet extra line.
  const unseen = Math.max(0, watchers - 1 - others.length);

  return (
    <div ref={ref} className="watchers-panel" role="dialog" aria-label="Who's in the clearing">
      <div className="watchers-panel-head">
        <span className="watchers-panel-title">In the clearing</span>
        <button type="button" className="watchers-panel-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      {others.length === 0 ? (
        <p className="watchers-empty">
          {unseen > 0 ? `${unseen} other${unseen === 1 ? ' is' : 's are'} on the way in.` : 'Just you for now. Wave anyway, someone may drift by.'}
        </p>
      ) : (
        <ul className="watchers-list">
          {others.map((v) => (
            <li key={v.id}>
              <span className="watcher-dot" style={{ background: v.color, boxShadow: `0 0 8px ${v.color}` }} aria-hidden="true" />
              <span className="watcher-name">{v.name}</span>
            </li>
          ))}
          {unseen > 0 && <li className="watchers-unseen">+{unseen} more arriving</li>}
        </ul>
      )}
      <button type="button" className="btn btn-primary watchers-wave" onClick={onWave} disabled={waved}>
        {waved ? 'Waved ✦' : 'Wave hello'}
      </button>
    </div>
  );
}
