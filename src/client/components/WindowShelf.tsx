import { useId, useRef, type CSSProperties } from 'react';
import type { Creation } from '../../shared/types';
import { clearingAudio } from '../lib/audio';
import { formatRelative } from '../lib/format';
import { useMoreBelow } from '../lib/scroll-fade';
import { previewWindows, windowShelfCountLabel } from '../lib/window-shelf';
import { Modal } from './Modals';

interface WindowShelfProps {
  creatureName?: string | null;
  windows: readonly Creation[];
  onClose: () => void;
  onOpenCreation: (id: number) => void;
}

type AccentStyle = CSSProperties & { '--window-accent'?: string };

function cardAccentStyle(accent: string): AccentStyle | undefined {
  const trimmed = accent.trim();
  return trimmed ? { '--window-accent': trimmed } : undefined;
}

function windowMeta(creation: Creation): string {
  const updated = formatRelative(creation.updatedAt);
  return updated ? `v${creation.version} · updated ${updated}` : `v${creation.version}`;
}

export function WindowShelf({ creatureName, windows, onClose, onOpenCreation }: WindowShelfProps) {
  const titleId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const moreBelow = useMoreBelow(scrollRef, windows.length);
  const residentName = creatureName?.trim() || 'the resident';
  const { previews, rest } = previewWindows(windows);

  const openWindow = (creation: Creation) => {
    clearingAudio.playChime(creation.id % 6, true);
    onOpenCreation(creation.id);
  };

  return (
    <Modal onClose={onClose} labelledBy={titleId} wide className="window-shelf-modal">
      <header className="window-shelf-head">
        <p className="kicker">written by {residentName}</p>
        <div className="window-shelf-title-row">
          <h2 id={titleId} className="modal-title">
            The Window Shelf
          </h2>
          {windows.length > 0 && (
            <span className="window-shelf-count">{windowShelfCountLabel(windows.length)}</span>
          )}
        </div>
        <p className="modal-copy">
          Little living pages {residentName} wrote itself — running live right here. Pick any pane to step inside.
        </p>
      </header>

      {windows.length === 0 ? (
        <p className="window-shelf-empty">
          {residentName} hasn’t written a window yet — when it does, they’ll be kept here.
        </p>
      ) : (
        <div
          ref={scrollRef}
          className={`window-shelf-scroll scroll-fade${moreBelow ? ' more-below' : ''}`}
          role="region"
          tabIndex={0}
          aria-label="Living windows"
        >
          <div className="window-shelf-grid">
            {previews.map((creation) => (
              <article
                key={creation.id}
                className={`window-shelf-card${creation.accent.trim() ? ' has-accent' : ''}`}
                style={cardAccentStyle(creation.accent)}
              >
                {creation.renderUrl && (
                  <div className="window-shelf-frame" aria-hidden="true">
                    <iframe
                      src={creation.renderUrl}
                      title={creation.title}
                      sandbox="allow-scripts allow-pointer-lock"
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      aria-hidden="true"
                      tabIndex={-1}
                      className="window-shelf-iframe"
                    />
                  </div>
                )}
                <div className="window-shelf-body">
                  <div className="window-shelf-meta-row">
                    <span className="window-shelf-meta">{windowMeta(creation)}</span>
                    {creation.accent.trim() && (
                      <span
                        className="window-shelf-dot"
                        style={{ backgroundColor: creation.accent }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <h3 className="window-shelf-card-title">{creation.title}</h3>
                  {creation.description && (
                    <p className="window-shelf-card-desc">{creation.description}</p>
                  )}
                  <div className="window-shelf-actions">
                    <button
                      type="button"
                      className="btn btn-primary window-shelf-open"
                      aria-label={`Step inside ${creation.title}`}
                      onClick={() => openWindow(creation)}
                    >
                      Step inside
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {rest.length > 0 && (
            <section className="window-shelf-more" aria-label="More windows">
              <h3 className="window-shelf-more-heading">More on the shelf</h3>
              <div className="window-shelf-compact-grid">
                {rest.map((creation) => (
                  <article
                    key={creation.id}
                    className={`window-shelf-card window-shelf-card-compact${creation.accent.trim() ? ' has-accent' : ''}`}
                    style={cardAccentStyle(creation.accent)}
                  >
                    <div className="window-shelf-body">
                      <div className="window-shelf-meta-row">
                        <span className="window-shelf-meta">{windowMeta(creation)}</span>
                        {creation.accent.trim() && (
                          <span
                            className="window-shelf-dot"
                            style={{ backgroundColor: creation.accent }}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <h3 className="window-shelf-card-title">{creation.title}</h3>
                      {creation.description && (
                        <p className="window-shelf-card-desc">{creation.description}</p>
                      )}
                      <div className="window-shelf-actions">
                        <button
                          type="button"
                          className="btn btn-paper window-shelf-open"
                          aria-label={`Step inside ${creation.title}`}
                          onClick={() => openWindow(creation)}
                        >
                          Step inside
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
