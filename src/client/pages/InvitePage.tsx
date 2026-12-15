import { useEffect, useState } from 'react';
import { BIOMES } from '../../shared/catalog';
import type { ClearingSummary, PublicInvitePreview, PublicUser } from '../../shared/types';
import { AuthModal } from '../components/AuthModal';
import { Avatar, clearingState, creatureActivity } from '../components/Avatar';
import { LeafMark, ShareIcon } from '../components/Icons';
import { Toast } from '../components/Modals';
import { acceptFriendInvite, getInvitePreview, type AuthSessionResponse } from '../lib/api';
import { navigate } from '../lib/router';
import { canNativeShare, shareLink } from '../lib/share';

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
  const [toast, setToast] = useState<string | null>(null);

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
          ? `You and ${result.friend.displayName} were already friends.`
          : `You and ${result.friend.displayName} are friends now, and your PopPops have said hello.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept this invite.');
    } finally {
      setAccepting(false);
    }
  };

  const shareOwnInvite = async () => {
    const result = await shareLink({ title: 'Come hatch a PopPop', url: window.location.href });
    if (result === 'copied') setToast('Invite link copied');
    else if (result === 'failed') setToast('Press and hold the address bar to copy');
    window.setTimeout(() => setToast(null), 2400);
  };

  const isOwnInvite = Boolean(
    user && preview && user.username.toLowerCase() === preview.inviterUsername.toLowerCase(),
  );
  const clearing = preview?.clearing ?? null;
  const inviter = preview?.inviterDisplayName ?? '';

  const body = (() => {
    if (loading) {
      return (
        <div className="invite-landing-hero" aria-busy="true">
          <span className="skeleton-circle invite-skeleton" />
          <p className="invite-landing-sub">Opening your invitation…</p>
        </div>
      );
    }

    if (!preview || !preview.valid) {
      const message = !preview
        ? 'This invite link doesn’t work anymore. It may have been turned off.'
        : preview.reason === 'expired'
          ? 'This invite link has expired.'
          : 'Everyone this link was for has already joined.';
      return (
        <div className="ios-empty">
          <span className="ios-empty-mark">
            <LeafMark width={30} height={30} />
          </span>
          <h2>{preview ? `${preview.inviterDisplayName}’s link is used up` : 'Invite not found'}</h2>
          <p>{message} Ask your friend for a new one, or hatch a PopPop on your own.</p>
          <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => navigate('/hatch')}>
            Hatch your own PopPop
          </button>
          <button type="button" className="btn btn-quiet btn-block btn-lg" onClick={() => navigate('/meadow')}>
            Look around first
          </button>
        </div>
      );
    }

    return (
      <>
        <div className="invite-landing-hero">
          <Avatar name={inviter} username={preview.inviterUsername} size={76} />
          <h1 className="invite-landing-title">{inviter} invited you to PopPop</h1>
          <p className="invite-landing-sub">
            A tiny creature that lives in its own little world. Hatch one next to {inviter}’s and they can
            visit each other.
          </p>
          {preview.message && <blockquote className="invite-note">“{preview.message}”</blockquote>}
        </div>

        {clearing && (
          <button
            type="button"
            className="pop-card invite-pop-card"
            onClick={() => navigate(clearing.isFlagship ? '/' : `/c/${clearing.slug}`)}
          >
            <div className="pop-card-head">
              <span className="pop-swatches" aria-hidden="true">
                {(clearing.palette.length > 0 ? clearing.palette : ['#8fae6b', '#f1c46b', '#3c4b3a'])
                  .slice(0, 3)
                  .map((hex, i) => (
                    <span key={i} style={{ backgroundColor: hex }} />
                  ))}
              </span>
              <div className="pop-card-title">
                <h3>{clearing.creatureName ?? 'Still hatching'}</h3>
                <span>
                  {[
                    `${inviter}’s PopPop`,
                    clearing.creatureSpecies ? `the ${clearing.creatureSpecies}` : null,
                    BIOMES[clearing.biome]?.label,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <span className={`status-pill ${clearingState(clearing).tone}`}>{clearingState(clearing).label}</span>
            </div>
            <p className="pop-card-activity">{creatureActivity(clearing)}</p>
            <span className="invite-peek">Take a peek →</span>
          </button>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <div className="invite-landing-actions">
          {acceptedMessage ? (
            <>
              <p className="invite-landing-done">{acceptedMessage}</p>
              <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => navigate('/friends')}>
                See your friends
              </button>
            </>
          ) : isOwnInvite ? (
            <>
              <p className="invite-landing-done">
                This is your own invite link. {preview.remainingUses}{' '}
                {preview.remainingUses === 1 ? 'spot is' : 'spots are'} left.
              </p>
              <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => void shareOwnInvite()}>
                <ShareIcon width={19} height={19} />
                {canNativeShare ? 'Share this link' : 'Copy this link'}
              </button>
              <button type="button" className="btn btn-quiet btn-block btn-lg" onClick={() => navigate('/friends')}>
                Manage invites
              </button>
            </>
          ) : !user ? (
            <>
              <button
                type="button"
                className="btn btn-primary btn-block btn-lg"
                disabled={accepting}
                onClick={() => setAuthMode('register')}
              >
                {accepting ? 'Connecting…' : `Join ${inviter}`}
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-block btn-lg"
                disabled={accepting}
                onClick={() => setAuthMode('login')}
              >
                I already have an account
              </button>
              <p className="invite-fine-print">Free to start. You’ll become friends with {inviter} as soon as you join.</p>
            </>
          ) : (
            <>
              <p className="invite-landing-done">
                Signed in as <strong>{user.displayName}</strong>.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-block btn-lg"
                disabled={accepting}
                onClick={() => void completeAccept(ownedClearings.length)}
              >
                {accepting
                  ? 'Connecting…'
                  : ownedClearings.length === 0
                    ? `Accept and hatch your PopPop`
                    : `Become friends with ${inviter}`}
              </button>
            </>
          )}
        </div>
      </>
    );
  })();

  return (
    <main className="page-shell friends-shell">
      <div className="friends-card invite-landing">
        <header className="friends-top">
          <span className="invite-brand">
            <LeafMark width={20} height={20} />
            PopPop
          </span>
        </header>
        {body}
      </div>

      {authMode && (
        <AuthModal
          initialMode={authMode}
          inviterName={inviter || undefined}
          onClose={() => setAuthMode(null)}
          onAuthenticated={(session) => {
            onAuthenticated(session);
            void completeAccept(session.clearings.length);
          }}
        />
      )}
      {toast && <Toast message={toast} />}
    </main>
  );
}
