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
          <h2 className="eyebrow">Public clearings</h2>
          {loading ? (
            <p className="empty-note">Listening across the meadow…</p>
          ) : error ? (
            <p className="form-error">{error}</p>
          ) : clearings.length === 0 ? (
            <p className="empty-note">No public clearings are visible right now.</p>
          ) : (
            <div className="meadow-grid">{clearings.map(renderCard)}</div>
          )}
        </section>
      </div>
    </main>
  );
}
