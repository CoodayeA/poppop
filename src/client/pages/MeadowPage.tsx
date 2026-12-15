import { useEffect, useRef, useState } from 'react';
import { BIOMES } from '../../shared/catalog';
import type { ClearingExportBundle, ClearingSummary, PublicUser } from '../../shared/types';
import { getMeadow, importClearingBundle } from '../lib/api';
import { navigate } from '../lib/router';
import { copyText } from '../lib/share';
import { EyeIcon, LeafMark } from '../components/Icons';

export function MeadowPage({
  user,
  ownedClearings,
}: {
  user: PublicUser | null;
  ownedClearings: ClearingSummary[];
}) {
  const [clearings, setClearings] = useState<ClearingSummary[]>([]);
  const [deploymentMode, setDeploymentMode] = useState<'single' | 'multi'>('single');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedHandle, setCopiedHandle] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [viewMode, setViewMode] = useState<'constellation' | 'directory'>('constellation');
  const [selectedStar, setSelectedStar] = useState<ClearingSummary | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const reload = () => {
    getMeadow()
      .then((res) => {
        setClearings(res.clearings);
        setDeploymentMode(res.deploymentMode);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Could not load the meadow.');
        setLoading(false);
      });
  };

  useEffect(() => {
    let cancelled = false;
    getMeadow()
      .then((res) => {
        if (cancelled) return;
        setClearings(res.clearings);
        setDeploymentMode(res.deploymentMode);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not load the meadow.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const renderCard = (c: ClearingSummary) => {
    const href = c.isFlagship ? '/' : `/c/${c.slug}`;
    const handleText = c.handle ?? c.slug;
    return (
      <article key={handleText} className="meadow-card">
        <div className="meadow-card-top">
          <div className="meadow-swatches" aria-hidden="true">
            {(c.palette.length > 0 ? c.palette : ['#8fae6b', '#f1c46b', '#3c4b3a']).slice(0, 3).map((hex, i) => (
              <span key={i} className="swatch" style={{ backgroundColor: hex }} />
            ))}
          </div>
          <span className={`meadow-status ${c.status}`}>
            {c.viaRelay ? 'relayed' : c.remote ? 'federated' : c.paused ? 'paused' : c.status}
          </span>
        </div>
        <h2>{c.creatureName ?? 'Stirring…'}</h2>
        <p className="meadow-species">
          {c.creatureSpecies ? `the ${c.creatureSpecies}` : 'deciding what to be'}
          {c.growthLabel ? ` · ${c.growthLabel}` : ''}
          {c.biome && BIOMES[c.biome] ? ` · ${BIOMES[c.biome].label}` : ''}
        </p>
        <p className="meadow-activity">
          {c.actLabel ? c.actLabel : c.mood ? `feeling ${c.mood}` : 'quiet in the clearing'}
        </p>
        <div className="meadow-meta">
          <span>@{handleText} · kept by {c.ownerDisplayName}</span>
          {!c.remote && (
            <span className="meadow-watchers">
              <EyeIcon width={13} height={13} /> {c.watchers}
            </span>
          )}
        </div>
        <div className="meadow-actions">
          {!c.remote ? (
            <button type="button" className="btn btn-primary" onClick={() => navigate(href)}>
              Step inside
            </button>
          ) : c.serverUrl ? (
            <a className="btn btn-primary" href={`${c.serverUrl}${c.isFlagship ? '' : `/c/${c.slug}`}`} target="_blank" rel="noreferrer noopener">
              Visit remote
            </a>
          ) : null}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              void copyText(`@${handleText}`).then((ok) => {
                if (!ok) return;
                setCopiedHandle(handleText);
                setTimeout(() => setCopiedHandle(null), 1500);
              });
            }}
          >
            {copiedHandle === handleText ? 'Copied @handle' : 'Copy @handle'}
          </button>
        </div>
      </article>
    );
  };

  return (
    <main className="page-shell">
      <div className="page-card wide">
        <header className="page-header">
          <button type="button" className="back-link" onClick={() => navigate('/')}>
            ← Back to main clearing
          </button>
          <div className="page-header-row">
            <div className="page-title-row">
              <LeafMark width={24} height={24} />
              <div>
                <p className="kicker">directory of clearings</p>
                <h1>The Meadow</h1>
              </div>
            </div>
            {deploymentMode === 'multi' && (
              <div className="inline-actions">
                {user && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,.poppop.json"
                      hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setImporting(true);
                        setError(null);
                        try {
                          const parsed = JSON.parse(await file.text()) as ClearingExportBundle;
                          const created = await importClearingBundle(parsed);
                          reload();
                          navigate(`/c/${created.slug}/settings`);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Import failed.');
                        } finally {
                          setImporting(false);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={importing}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {importing ? 'Importing…' : 'Import bundle'}
                    </button>
                  </>
                )}
                <button type="button" className="btn btn-ghost" onClick={() => navigate('/friends')}>
                  Friends &amp; Invites
                </button>
                <button type="button" className="btn btn-primary" onClick={() => navigate('/hatch')}>
                  Hatch your own
                </button>
              </div>
            )}
          </div>
          <p className="page-subtitle">
            Every clearing holds a creature living on its own clock. Step inside to watch, leave a note, or set a small
            gift on its stone.
          </p>
        </header>

        {user && ownedClearings.length > 0 && (
          <section className="meadow-section">
            <h2 className="eyebrow">Your clearings</h2>
            <div className="meadow-grid">{ownedClearings.map(renderCard)}</div>
          </section>
        )}

        <section className="meadow-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h2 className="eyebrow" style={{ margin: 0 }}>Multiverse clearings ({clearings.length})</h2>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className={`btn ${viewMode === 'constellation' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '6px 12px', fontSize: '0.75rem' }}
                onClick={() => setViewMode('constellation')}
              >
                ✦ Constellation map
              </button>
              <button
                type="button"
                className={`btn ${viewMode === 'directory' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '6px 12px', fontSize: '0.75rem' }}
                onClick={() => setViewMode('directory')}
              >
                Directory list
              </button>
            </div>
          </div>

          {loading ? (
            <p className="empty-note">Listening across the meadow…</p>
          ) : error ? (
            <p className="form-error">{error}</p>
          ) : clearings.length === 0 ? (
            <p className="empty-note">No public clearings are visible right now.</p>
          ) : viewMode === 'constellation' ? (
            <div
              style={{
                position: 'relative',
                borderRadius: '20px',
                overflow: 'hidden',
                background: 'radial-gradient(circle at 50% 35%, #1c2a54 0%, #0d142c 72%, #070b1a 100%)',
                border: '1.5px solid rgba(170, 196, 255, 0.25)',
                padding: '12px',
              }}
            >
              <svg viewBox="0 0 800 380" width="100%" style={{ display: 'block', minHeight: '280px' }} aria-label="Multiverse constellation map">
                {/* Ambient background stars */}
                {Array.from({ length: 42 }, (_, i) => (
                  <circle
                    key={`bg-${i}`}
                    cx={((i * 197 + 43) % 760) + 20}
                    cy={((i * 113 + 29) % 340) + 20}
                    r={i % 4 === 0 ? 1.6 : 0.9}
                    fill="#dce8ff"
                    opacity={0.22 + (i % 5) * 0.12}
                  />
                ))}
                {/* Constellation filaments connecting worlds */}
                {clearings.map((c, idx) => {
                  const next = clearings[(idx + 1) % clearings.length];
                  if (clearings.length < 2) return null;
                  const x1 = 120 + ((idx * 173 + 60) % 560);
                  const y1 = 80 + ((idx * 97 + 45) % 220);
                  const x2 = 120 + ((((idx + 1) % clearings.length) * 173 + 60) % 560);
                  const y2 = 80 + ((((idx + 1) % clearings.length) * 97 + 45) % 220);
                  return (
                    <line
                      key={`line-${c.slug}`}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="rgba(165, 205, 255, 0.22)"
                      strokeWidth="1.2"
                      strokeDasharray="4 4"
                    />
                  );
                })}
                {/* Interactive clearing star nodes */}
                {clearings.map((c, idx) => {
                  const cx = clearings.length === 1 ? 400 : 120 + ((idx * 173 + 60) % 560);
                  const cy = clearings.length === 1 ? 185 : 80 + ((idx * 97 + 45) % 220);
                  const starColor = c.palette[1] || c.palette[0] || '#ffe299';
                  const isSelected = (selectedStar?.slug ?? clearings[0]?.slug) === c.slug;
                  return (
                    <g
                      key={c.handle ?? c.slug}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedStar(c)}
                    >
                      <circle cx={cx} cy={cy} r={isSelected ? 22 : 14} fill={starColor} opacity={isSelected ? 0.24 : 0.14} />
                      <circle cx={cx} cy={cy} r={isSelected ? 8.5 : 6.5} fill={starColor} stroke="#fffdf5" strokeWidth={isSelected ? 2 : 1} />
                      <text
                        x={cx}
                        y={cy + 22}
                        textAnchor="middle"
                        fill="#eef3ff"
                        fontSize="12"
                        fontWeight={isSelected ? '700' : '500'}
                      >
                        {c.creatureName ?? c.slug}
                      </text>
                    </g>
                  );
                })}
              </svg>
              {(() => {
                const active = selectedStar ?? clearings[0];
                if (!active) return null;
                const href = active.isFlagship ? '/' : `/c/${active.slug}`;
                return (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      marginTop: '10px',
                      padding: '12px 16px',
                      borderRadius: '14px',
                      background: 'rgba(251, 246, 234, 0.96)',
                      color: '#2c251c',
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: '0.96rem' }}>{active.creatureName ?? 'Stirring…'}</strong>
                      <span style={{ marginLeft: '8px', fontSize: '0.78rem', opacity: 0.72 }}>
                        the {active.creatureSpecies ?? 'PopPop'} · {active.status} · {active.watchers} watching
                      </span>
                      <div style={{ fontSize: '0.78rem', marginTop: '3px', opacity: 0.85 }}>
                        {active.actLabel || (active.mood ? `feeling ${active.mood}` : 'quiet in the clearing')} · @{active.handle ?? active.slug}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      {!active.remote ? (
                        <button type="button" className="btn btn-primary" onClick={() => navigate(href)}>
                          Step inside →
                        </button>
                      ) : active.serverUrl ? (
                        <a
                          className="btn btn-primary"
                          href={`${active.serverUrl}${active.isFlagship ? '' : `/c/${active.slug}`}`}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          Visit remote →
                        </a>
                      ) : null}
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="meadow-grid">{clearings.map(renderCard)}</div>
          )}
        </section>
      </div>
    </main>
  );
}
