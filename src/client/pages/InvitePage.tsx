import { useEffect, useState } from 'react';
import { BIOMES } from '../../shared/catalog';
import type { ClearingSummary, PublicInvitePreview, PublicUser } from '../../shared/types';
import { AuthModal } from '../components/AuthModal';
import { LeafMark } from '../components/Icons';
import { acceptFriendInvite, getInvitePreview, type AuthSessionResponse } from '../lib/api';
import { navigate } from '../lib/router';

export function InvitePage({
  code,
  user,
  ownedClearings,
  onAuthenticated,
  onRefreshSession,
}: {
  code: string;
  user: PublicUser | null;
  ownedClearings: ClearingSummary[];
  onAuthenticated: (session: AuthSessionResponse) => void;
  onRefreshSession: () => void;
}) {
  const [preview, setPreview] = useState<PublicInvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register' | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [acceptedMessage, setAcceptedMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getInvitePreview(code)
      .then((data) => {
        if (cancelled) return;
        setPreview(data);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not load this invitation.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  const completeAccept = async (knownClearingsCount: number) => {
    setAccepting(true);
    setError(null);
    try {
      const result = await acceptFriendInvite(code);
      onRefreshSession();
      if (knownClearingsCount === 0) {
        navigate(`/hatch?invite=${encodeURIComponent(code)}`);
        return;
      }
      setAcceptedMessage(
        result.alreadyFriends
          ? `You and ${result.friend.displayName} are already friends — your PopPops are linked across The Waystone.`
          : `You and ${result.friend.displayName} are now friends, and your PopPops have been introduced across The Waystone!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept this invite.');
    } finally {
      setAccepting(false);
    }
  };

  const isOwnInvite = Boolean(user && preview && user.username.toLowerCase() === preview.inviterUsername.toLowerCase());
  const clearingHref = preview?.clearing
    ? preview.clearing.isFlagship
      ? '/'
      : `/c/${preview.clearing.slug}`
    : '/';

  return (
    <main className="page-shell">
      <div className="page-card invite-page-card">
        <header className="page-header">
          <button type="button" className="back-link" onClick={() => navigate('/')}>
            ← Step into main clearing
          </button>
          <div className="page-title-row">
            <LeafMark width={24} height={24} />
            <div>
              <p className="kicker">neighborhood invitation</p>
              <h1>
                {preview
                  ? `${preview.inviterDisplayName} invited you to PopPop`
                  : 'You received a clearing invitation'}
              </h1>
            </div>
          </div>
        </header>

        {loading ? (
          <p className="empty-note">Opening the letter on The Waystone…</p>
        ) : !preview ? (
          <div className="notice-box">
            <p className="form-error">{error ?? 'This invite link could not be found.'}</p>
            <div className="inline-actions">
              <button type="button" className="btn btn-primary" onClick={() => navigate('/meadow')}>
                Explore The Meadow
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/hatch')}>
                Hatch a PopPop anyway
              </button>
            </div>
          </div>
        ) : !preview.valid ? (
          <div className="notice-box">
            <p className="form-error">
              {preview.reason === 'expired'
                ? 'This invite link has expired.'
                : 'This invite link has reached its maximum number of uses.'}
            </p>
            <div className="inline-actions">
              <button type="button" className="btn btn-primary" onClick={() => navigate('/hatch')}>
                Hatch your own PopPop
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/meadow')}>
                Browse The Meadow
              </button>
            </div>
          </div>
        ) : (
          <div className="invite-hero">
            {preview.message && (
              <blockquote className="invite-quote">“{preview.message}”</blockquote>
            )}

            {preview.clearing && (
              <div className="invite-clearing-preview">
                <div className="meadow-card-top">
                  <div className="meadow-swatches" aria-hidden="true">
                    {(preview.clearing.palette.length > 0
                      ? preview.clearing.palette
                      : ['#8fae6b', '#f1c46b', '#3c4b3a']
                    )
                      .slice(0, 3)
                      .map((hex, i) => (
                        <span key={i} className="swatch" style={{ backgroundColor: hex }} />
                      ))}
                  </div>
                  <span className={`meadow-status ${preview.clearing.status}`}>
                    {preview.clearing.status}
                  </span>
                </div>
                <h2>{preview.clearing.creatureName ?? 'Stirring in the clearing…'}</h2>
                <p className="meadow-species">
                  {preview.clearing.creatureSpecies
                    ? `the ${preview.clearing.creatureSpecies}`
                    : 'hatching soon'}
                  {BIOMES[preview.clearing.biome] ? ` · ${BIOMES[preview.clearing.biome].label}` : ''}
                </p>
                <p className="meadow-activity">
                  @{preview.clearing.handle} ·{' '}
                  {preview.clearing.actLabel ??
                    (preview.clearing.mood ? `feeling ${preview.clearing.mood}` : 'wandering quietly')}
                </p>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => navigate(clearingHref)}
                >
                  Peek at {preview.clearing.creatureName ?? 'this clearing'}
                </button>
              </div>
            )}

            {error && <p className="form-error">{error}</p>}

            {acceptedMessage ? (
              <div className="notice-box">
                <p>{acceptedMessage}</p>
                <div className="inline-actions">
                  <button type="button" className="btn btn-primary" onClick={() => navigate('/friends')}>
                    Open Friends &amp; Neighborhoods
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => navigate('/hatch')}>
                    Hatch a new PopPop
                  </button>
                </div>
              </div>
            ) : isOwnInvite ? (
              <div className="notice-box">
                <p>
                  This is your own invite link ({preview.remainingUses}{' '}
                  {preview.remainingUses === 1 ? 'use' : 'uses'} left). Share it with a friend so they can
                  hatch their PopPop next door!
                </p>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      void navigator.clipboard?.writeText(window.location.href);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                  >
                    {copied ? 'Copied invite link' : 'Copy invite link'}
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => navigate('/friends')}>
                    Manage friends &amp; invites
                  </button>
                </div>
              </div>
            ) : !user ? (
              <div className="invite-cta">
                <p>
                  Create your caretaker pass to become friends with{' '}
                  <strong>{preview.inviterDisplayName}</strong> (@{preview.inviterUsername}) and hatch your
                  own PopPop right beside theirs.
                </p>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={accepting}
                    onClick={() => setAuthMode('register')}
                  >
                    Create account &amp; hatch your PopPop
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={accepting}
                    onClick={() => setAuthMode('login')}
                  >
                    Sign in &amp; connect
                  </button>
                </div>
              </div>
            ) : (
              <div className="invite-cta">
                <p>
                  Signed in as <strong>{user.displayName}</strong> (@{user.username}). Accept to connect as
                  friends and introduce your clearings across The Waystone.
                </p>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={accepting}
                    onClick={() => void completeAccept(ownedClearings.length)}
                  >
                    {accepting
                      ? 'Connecting…'
                      : ownedClearings.length === 0
                        ? 'Accept & hatch your PopPop'
                        : 'Accept invite & become friends'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {authMode && (
        <AuthModal
          initialMode={authMode}
          onClose={() => setAuthMode(null)}
          onAuthenticated={(session) => {
            onAuthenticated(session);
            void completeAccept(session.clearings.length);
          }}
        />
      )}
    </main>
  );
}
