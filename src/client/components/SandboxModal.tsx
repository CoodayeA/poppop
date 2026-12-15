import { useId } from 'react';
import type { Creation, WorldSnapshot } from '../../shared/types';
import { PLACES } from '../../shared/catalog';
import { clearingAudio } from '../lib/audio';
import { CloseIcon } from './Icons';

interface SandboxModalProps {
  snapshot: WorldSnapshot;
  onClose: () => void;
  onOpenCreation: (id: number) => void;
  onFocusPoint: (x: number, y: number, z: number) => void;
}

/**
 * PopPop's God-Creativity Sandbox: showcases every iterated v1 -> vN
 * creation, monument, and interactive piece crafted in this clearing.
 */
export function SandboxModal({ snapshot, onClose, onOpenCreation, onFocusPoint }: SandboxModalProps) {
  const titleId = useId();
  const creatureName = snapshot.creature?.name ?? 'Your PopPop';
  const creations = snapshot.creations ?? [];
  const features = snapshot.worldFeatures ?? [];

  const focusCreation = (c: Creation) => {
    const place = PLACES[c.anchor.place];
    const x = c.anchor.freeCoords ? c.anchor.offsetX : (place?.feature.x ?? 0) + c.anchor.offsetX;
    const z = c.anchor.freeCoords ? c.anchor.offsetZ : (place?.feature.z ?? 0) + c.anchor.offsetZ;
    onFocusPoint(x, c.anchor.offsetY ?? 0.6, z);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal sandbox-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
          <CloseIcon width={18} height={18} />
        </button>
        <p className="kicker">{creatureName}’s creative sandbox</p>
        <h2 id={titleId} className="modal-title">
          Works & World-Shaping
        </h2>
        <p className="modal-copy">
          Everything {creatureName} has sculpted, iterated on, or reshaped in this world — plus conjured objects waiting to be remixed.
        </p>

        {creations.length === 0 && features.length === 0 ? (
          <p className="empty">No creations yet. Use Spawn to conjure something for {creatureName}, or wait for its next creative wake.</p>
        ) : (
          <div className="sandbox-grid">
            {creations.map((c) => (
              <article key={c.id} className="sandbox-card">
                <header className="sandbox-card-head">
                  <span className="sandbox-ver">v{c.version} · {c.kind === 'web' ? 'interactive' : '3D work'}</span>
                  <span className="sandbox-dot" style={{ background: c.accent || '#d8a657' }} />
                </header>
                <h3>{c.title}</h3>
                <p>{c.description}</p>
                <div className="sandbox-actions">
                  <button
                    type="button"
                    className="btn btn-paper"
                    onClick={() => {
                      clearingAudio.playChime(c.id % 6, true);
                      focusCreation(c);
                    }}
                  >
                    Visit in 3D
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      onClose();
                      onOpenCreation(c.id);
                    }}
                  >
                    Inspect
                  </button>
                </div>
              </article>
            ))}

            {features.map((f) => (
              <article key={`feat-${f.id}`} className="sandbox-card feature">
                <header className="sandbox-card-head">
                  <span className="sandbox-ver">god-work · {f.kind}</span>
                </header>
                <h3>{f.name}</h3>
                <p>{f.description}</p>
                <div className="sandbox-actions">
                  <button
                    type="button"
                    className="btn btn-paper"
                    onClick={() => {
                      onFocusPoint(f.x, f.y, f.z);
                      onClose();
                    }}
                  >
                    Fly there
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
