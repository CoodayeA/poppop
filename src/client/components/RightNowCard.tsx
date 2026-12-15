import { useState } from 'react';
import type { WorldSnapshot } from '../../shared/types';
import { formatRelative } from '../lib/format';

interface RightNowCardProps {
  snapshot: WorldSnapshot | null;
  onOpenDiary: () => void;
  onEnterDream?: () => void;
}

/**
 * Always-available, collapsible "right now" stationery feed card on the left
 * showing live inner life: active obsession/dream, companion wondering, and
 * recent visitor impact on the clearing.
 */
export function RightNowCard({ snapshot, onOpenDiary, onEnterDream }: RightNowCardProps) {
  const [collapsed, setCollapsed] = useState(false);
  if (!snapshot?.creature) return null;

  const creature = snapshot.creature;
  const activeProject = snapshot.projects?.find((p) => p.status === 'active');
  const latestCreation = snapshot.creations?.[0];
  const latestThought = snapshot.lastThought;
  const activeDream = snapshot.status === 'sleeping' ? snapshot.dreams?.active : null;
  const comp = snapshot.companions?.[0];
  const latestNote = snapshot.notes?.[0];
  const latestOffering = snapshot.offerings?.[0];

  // Pick the most recent visitor touchpoint
  const visitorImpact = (() => {
    const nTime = latestNote ? Date.parse(latestNote.createdAt) : 0;
    const oTime = latestOffering ? Date.parse(latestOffering.createdAt) : 0;
    if (oTime >= nTime && latestOffering) {
      return {
        who: latestOffering.visitorName || 'a visitor',
        when: formatRelative(latestOffering.createdAt),
        text: `Left ${latestOffering.item.replace(/_/g, ' ')} at the offering stone.`,
      };
    }
    if (latestNote) {
      return {
        who: latestNote.visitorName || 'a visitor',
        when: formatRelative(latestNote.createdAt),
        text: `Left a note: "${latestNote.body.slice(0, 72)}${latestNote.body.length > 72 ? '…' : ''}"`,
      };
    }
    return null;
  })();

  if (collapsed) {
    return (
      <button
        type="button"
        className="right-now-pill"
        onClick={() => setCollapsed(false)}
        title="Show what is happening right now"
      >
        <span className="rn-dot" aria-hidden="true" />
        right now
      </button>
    );
  }

  return (
    <aside className="right-now-card" aria-label="Happening right now">
      <div className="rn-head">
        <span className="rn-kicker">
          <span className="rn-dot" aria-hidden="true" />
          right now
        </span>
        <button
          type="button"
          className="rn-close"
          onClick={() => setCollapsed(true)}
          aria-label="Minimize right now card"
          title="Minimize"
        >
          ×
        </button>
      </div>

      <h2 className="rn-headline">
        {activeDream
          ? 'Dreaming beneath the clearing'
          : activeProject
            ? `Working on "${activeProject.title}"`
            : snapshot.act?.type
              ? `${creature.name} is ${snapshot.act.type === 'idle' ? 'taking a quiet moment' : snapshot.act.type}`
              : 'Taking a quiet moment'}
      </h2>

      <p className="rn-body">
        {activeDream ? (
          <>
            <em>{activeDream.title}.</em> {activeDream.brokenRule}
          </>
        ) : latestThought ? (
          <em>“{latestThought.body.slice(0, 145)}{latestThought.body.length > 145 ? '…' : ''}”</em>
        ) : latestCreation ? (
          <>
            Tending to <strong>{latestCreation.title}</strong> (v{latestCreation.version}).
          </>
        ) : (
          `${creature.name} is listening to the wind across the clearing.`
        )}
      </p>

      {comp && (
        <div className="rn-section">
          <strong>{comp.name}</strong> ({comp.role}):{' '}
          {`wandering near the ${comp.species} trail, keeping an eye on the clearing.`}
        </div>
      )}

      {visitorImpact && (
        <div className="rn-section rn-visitor">
          <div className="rn-meta">
            <span>changed lately · {visitorImpact.who}</span>
            <span>{visitorImpact.when}</span>
          </div>
          <div>{visitorImpact.text}</div>
        </div>
      )}

      <div className="rn-actions">
        <button type="button" className="rn-link" onClick={onOpenDiary}>
          read the diary →
        </button>
        {activeDream && onEnterDream && (
          <button type="button" className="rn-link accent" onClick={onEnterDream}>
            step into dream ✨
          </button>
        )}
      </div>
    </aside>
  );
}
