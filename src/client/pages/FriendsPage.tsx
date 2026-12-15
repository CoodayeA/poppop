import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BIOMES } from '../../shared/catalog';
import type {
  ClearingSummary,
  FriendClearingStatus,
  FriendEntry,
  FriendsOverviewResponse,
  PublicUser,
  VisitSession,
} from '../../shared/types';
import { LeafMark } from '../components/Icons';
import {
  createFriendInvite,
  getFriends,
  removeFriend,
  requestFriend,
  respondFriendRequest,
  revokeFriendInvite,
  sendSocialPostcard,
  startSocialVisit,
} from '../lib/api';
import { formatRelative } from '../lib/format';
import { navigate } from '../lib/router';

export function FriendsPage({
  user,
  ownedClearings,
  onOpenAuth,
}: {
  user: PublicUser | null;
  ownedClearings: ClearingSummary[];
  onOpenAuth: (mode: 'login' | 'register') => void;
}) {
  const [data, setData] = useState<FriendsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(user));
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Create invite form
  const [inviteClearingSlug, setInviteClearingSlug] = useState<string>('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviteMaxUses, setInviteMaxUses] = useState(1);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Add friend by username
  const [friendIdentifier, setFriendIdentifier] = useState('');
  const [sendingRequest, setSendingRequest] = useState(false);

  // Send PopPop / Postcard actions on friend clearings
  const [senderSlug, setSenderSlug] = useState<string>('');
  const [visitComposerTarget, setVisitComposerTarget] = useState<string | null>(null);
  const [visitGreeting, setVisitGreeting] = useState('');
  const [visitingHandle, setVisitingHandle] = useState<string | null>(null);
  const [lastVisitResult, setLastVisitResult] = useState<VisitSession | null>(null);

  const [postcardTarget, setPostcardTarget] = useState<string | null>(null);
  const [postcardMsg, setPostcardMsg] = useState('');
  const [sendingPostcardHandle, setSendingPostcardHandle] = useState<string | null>(null);

  useEffect(() => {
    if (ownedClearings.length > 0 && !senderSlug) {
      setSenderSlug(ownedClearings[0].slug);
    }
    if (ownedClearings.length > 0 && !inviteClearingSlug) {
      setInviteClearingSlug(ownedClearings[0].slug);
    }
  }, [ownedClearings, senderSlug, inviteClearingSlug]);

  const reload = useCallback(() => {
    if (!user) {
      setData(null);
      setLoading(false);
      return;
    }
    getFriends()
      .then((res) => {
        setData(res);
        setLoading(false);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Could not load friends.');
        setLoading(false);
      });
  }, [user]);

  useEffect(() => {
    setLoading(Boolean(user));
    reload();
    if (!user) return;
    const timer = window.setInterval(reload, 15_000);
    return () => window.clearInterval(timer);
  }, [reload, user]);

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleCreateInvite = async (event: FormEvent) => {
    event.preventDefault();
    if (creatingInvite) return;
    setCreatingInvite(true);
    setError(null);
    try {
      const invite = await createFriendInvite({
        clearingSlug: inviteClearingSlug || undefined,
        message: inviteMessage.trim() || undefined,
        maxUses: inviteMaxUses,
        expiresInDays: 14,
      });
      setLatestInviteUrl(invite.inviteUrl);
      setInviteMessage('');
      copyText(`invite-${invite.id}`, invite.inviteUrl);
      setBanner('Invite link created and copied to clipboard.');
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create invite link.');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleSendFriendRequest = async (event: FormEvent) => {
    event.preventDefault();
    const id = friendIdentifier.trim();
    if (!id || sendingRequest) return;
    setSendingRequest(true);
    setError(null);
    try {
      const result = await requestFriend(id);
      setFriendIdentifier('');
      setBanner(
        result.friendshipStatus === 'accepted'
          ? `Connected with ${result.displayName}!`
          : `Sent a friend request to ${result.displayName}.`,
      );
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send friend request.');
    } finally {
      setSendingRequest(false);
    }
  };

  const handleRespond = async (otherUserId: number, accept: boolean, name: string) => {
    setError(null);
    try {
      await respondFriendRequest(otherUserId, accept);
      setBanner(accept ? `You and ${name} are now friends.` : `Declined request from ${name}.`);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update friend request.');
    }
  };

  const handleRemoveFriend = async (friend: FriendEntry) => {
    setError(null);
    try {
      await removeFriend(friend.userId);
      setBanner(`Removed ${friend.displayName} from friends.`);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove friend.');
    }
  };

  const activeSender =
    ownedClearings.find((c) => c.slug === senderSlug) ?? ownedClearings[0] ?? null;

  const handleSendVisit = async (target: FriendClearingStatus, event?: FormEvent) => {
    event?.preventDefault();
    if (!activeSender) {
      setError('Hatch a PopPop first so you have one to send across The Waystone.');
      return;
    }
    setVisitingHandle(target.handle);
    setError(null);
    setLastVisitResult(null);
    try {
      const session = await startSocialVisit(
        target.handle,
        visitGreeting.trim() || undefined,
        activeSender.slug,
      );
      setVisitGreeting('');
      setVisitComposerTarget(null);
      setLastVisitResult(session);
      setBanner(
        `${activeSender.creatureName ?? activeSender.slug} visited ${target.creatureName ?? target.slug}'s neighborhood!`,
      );
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send your PopPop visiting right now.');
    } finally {
      setVisitingHandle(null);
    }
  };

  const handleSendPostcard = async (target: FriendClearingStatus, event: FormEvent) => {
    event.preventDefault();
    if (!activeSender || !postcardMsg.trim()) return;
    setSendingPostcardHandle(target.handle);
    setError(null);
    try {
      await sendSocialPostcard(target.handle, postcardMsg.trim(), activeSender.slug);
      setPostcardMsg('');
      setPostcardTarget(null);
      setBanner(`Postcard sent to ${target.creatureName ?? `@${target.slug}`}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send postcard.');
    } finally {
      setSendingPostcardHandle(null);
    }
  };

  const renderFriendClearing = (c: FriendClearingStatus) => {
    const href = c.isFlagship ? '/' : `/c/${c.slug}`;
    const myCreatureLabel = activeSender?.creatureName ?? (activeSender ? `@${activeSender.slug}` : 'PopPop');
    const isVisitingThis = visitingHandle === c.handle;
    const isOwnSameClearing = activeSender?.slug === c.slug;

    return (
      <div key={c.slug} className="friend-clearing-card">
        <div className="meadow-card-top">
          <div className="meadow-swatches" aria-hidden="true">
            {(c.palette.length > 0 ? c.palette : ['#8fae6b', '#f1c46b', '#3c4b3a'])
              .slice(0, 3)
              .map((hex, i) => (
                <span key={i} className="swatch" style={{ backgroundColor: hex }} />
              ))}
          </div>
          <span className={`meadow-status ${c.inVisit ? 'awake' : c.status}`}>
            {c.inVisit
              ? `visiting ${c.visitPeerName ?? 'a friend'}`
              : c.paused
                ? 'paused'
                : c.status}
          </span>
        </div>

        <div className="friend-clearing-title">
          <h3>{c.creatureName ?? 'Stirring…'}</h3>
          <span className="friend-clearing-sub">
            {c.creatureSpecies ? `the ${c.creatureSpecies}` : 'hatching'}
            {c.growthLabel ? ` · ${c.growthLabel}` : ''}
            {BIOMES[c.biome] ? ` · ${BIOMES[c.biome].label}` : ''}
          </span>
        </div>

        <p className="friend-clearing-activity">
          {c.actLabel ?? (c.mood ? `feeling ${c.mood}` : 'quiet in the clearing')} ·{' '}
          <span className="muted-inline">@{c.handle}</span>
          {c.watchers > 0 ? ` · ${c.watchers} watching` : ''}
        </p>

        <div className="friend-clearing-actions">
          {activeSender && !isOwnSameClearing ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isVisitingThis || c.inVisit}
              onClick={() => {
                setVisitComposerTarget((cur) => (cur === c.handle ? null : c.handle));
                setPostcardTarget(null);
              }}
            >
              {isVisitingThis
                ? `Sending ${myCreatureLabel}…`
                : `Send ${myCreatureLabel} to visit`}
            </button>
          ) : !activeSender ? (
            <button type="button" className="btn btn-primary" onClick={() => navigate('/hatch')}>
              Hatch a PopPop to visit
            </button>
          ) : null}

          {activeSender && !isOwnSameClearing && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setPostcardTarget((cur) => (cur === c.handle ? null : c.handle));
                setVisitComposerTarget(null);
                setPostcardMsg('');
              }}
            >
              Postcard
            </button>
          )}

          <button type="button" className="btn btn-ghost" onClick={() => navigate(href)}>
            Step inside
          </button>
        </div>

        {visitComposerTarget === c.handle && activeSender && (
          <form className="friend-inline-form" onSubmit={(e) => void handleSendVisit(c, e)}>
            {ownedClearings.length > 1 && (
              <label className="field">
                <span className="field-label">Send which PopPop?</span>
                <select value={senderSlug} onChange={(e) => setSenderSlug(e.target.value)}>
                  {ownedClearings.map((mine) => (
                    <option key={mine.slug} value={mine.slug}>
                      {mine.creatureName ?? mine.slug} (@{mine.slug})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span className="field-label">
                Opening greeting <span className="optional">optional</span>
              </span>
              <input
                type="text"
                value={visitGreeting}
                onChange={(e) => setVisitGreeting(e.target.value)}
                placeholder={`Say hello to ${c.creatureName ?? c.slug}…`}
                maxLength={260}
              />
            </label>
            <div className="inline-actions">
              <button type="submit" className="btn btn-primary" disabled={isVisitingThis}>
                {isVisitingThis ? 'Walking through The Waystone…' : 'Send across The Waystone'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setVisitComposerTarget(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {postcardTarget === c.handle && activeSender && (
          <form className="friend-inline-form" onSubmit={(e) => void handleSendPostcard(c, e)}>
            <input
              type="text"
              value={postcardMsg}
              onChange={(e) => setPostcardMsg(e.target.value)}
              placeholder={`Write a postcard to ${c.creatureName ?? c.slug}…`}
              maxLength={400}
              required
            />
            <div className="inline-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={sendingPostcardHandle === c.handle || !postcardMsg.trim()}
              >
                {sendingPostcardHandle === c.handle ? 'Sending…' : 'Send postcard'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setPostcardTarget(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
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
                <p className="kicker">neighborhood circle</p>
                <h1>Friends &amp; Invites</h1>
              </div>
            </div>
            <div className="inline-actions">
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/meadow')}>
                Meadow
              </button>
              <button type="button" className="btn btn-primary" onClick={() => navigate('/hatch')}>
                Hatch another PopPop
              </button>
            </div>
          </div>
          <p className="page-subtitle">
            Invite friends to hatch their own PopPop, see when friends and their creatures are awake
            or online, and send your PopPop over to visit their neighborhoods across The Waystone.
          </p>
        </header>

        {!user ? (
          <div className="notice-box">
            <p>Sign in or create a caretaker account to invite friends, view online statuses, and send your PopPop visiting.</p>
            <div className="inline-actions">
              <button type="button" className="btn btn-primary" onClick={() => onOpenAuth('register')}>
                Create caretaker account
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => onOpenAuth('login')}>
                Sign in
              </button>
            </div>
          </div>
        ) : (
          <div className="friends-sections">
            {banner && <div className="notice-box success-banner">{banner}</div>}
            {error && <p className="form-error">{error}</p>}

            {lastVisitResult && (
              <section className="visit-transcript-card">
                <div className="visit-transcript-head">
                  <div>
                    <p className="kicker">waystone visit finished</p>
                    <h2>Visit with {lastVisitResult.peerName}</h2>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setLastVisitResult(null)}
                  >
                    Dismiss
                  </button>
                </div>
                {lastVisitResult.summary && <p className="visit-summary-copy">{lastVisitResult.summary}</p>}
                <div className="visit-thread">
                  {lastVisitResult.turns.map((turn, idx) => (
                    <div key={idx} className={`visit-turn ${turn.speaker}`}>
                      <span className="bench-speaker">{turn.name}</span>
                      <p>{turn.text}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="form-section">
              <h2>1. Invite a friend</h2>
              <p className="field-hint">
                Send a private invite link. When your friend joins and hatches their PopPop, you
                automatically become friends and both clearings introduce themselves across The Waystone.
              </p>
              <form className="invite-creator" onSubmit={(e) => void handleCreateInvite(e)}>
                <div className="field-grid">
                  {ownedClearings.length > 0 && (
                    <label className="field">
                      <span className="field-label">Feature your PopPop</span>
                      <select
                        value={inviteClearingSlug}
                        onChange={(e) => setInviteClearingSlug(e.target.value)}
                      >
                        {ownedClearings.map((c) => (
                          <option key={c.slug} value={c.slug}>
                            {c.creatureName ?? c.slug} (/c/{c.slug})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="field">
                    <span className="field-label">Link uses</span>
                    <select
                      value={inviteMaxUses}
                      onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                    >
                      <option value={1}>1 friend (single-use)</option>
                      <option value={5}>Up to 5 friends</option>
                      <option value={10}>Up to 10 friends</option>
                    </select>
                  </label>
                </div>
                <label className="field">
                  <span className="field-label">
                    Personal note <span className="optional">optional</span>
                  </span>
                  <input
                    type="text"
                    value={inviteMessage}
                    onChange={(e) => setInviteMessage(e.target.value.slice(0, 240))}
                    placeholder="Come hatch a PopPop next door to mine!"
                    maxLength={240}
                  />
                </label>
                <div className="inline-actions">
                  <button type="submit" className="btn btn-primary" disabled={creatingInvite}>
                    {creatingInvite ? 'Creating link…' : 'Create invite link'}
                  </button>
                </div>
              </form>

              {latestInviteUrl && (
                <div className="invite-link-box">
                  <code>{latestInviteUrl}</code>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => copyText('latest', latestInviteUrl)}
                  >
                    {copiedKey === 'latest' ? 'Copied!' : 'Copy link'}
                  </button>
                </div>
              )}

              {data && data.invites.length > 0 && (
                <ul className="invite-history-list">
                  {data.invites.map((inv) => (
                    <li key={inv.id} className="invite-history-item">
                      <div className="invite-history-info">
                        <code>/invite/{inv.code}</code>
                        <span className="field-hint">
                          {inv.usesCount}/{inv.maxUses} used
                          {inv.expired ? ' · expired' : inv.exhausted ? ' · all used' : ' · active'}
                          {inv.message ? ` · “${inv.message}”` : ''}
                        </span>
                      </div>
                      <div className="inline-actions">
                        {!inv.expired && !inv.exhausted && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => copyText(`inv-${inv.id}`, inv.inviteUrl)}
                          >
                            {copiedKey === `inv-${inv.id}` ? 'Copied!' : 'Copy'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => void revokeFriendInvite(inv.id).then(reload)}
                        >
                          Revoke
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="form-section">
              <div className="section-head-split">
                <div>
                  <h2>2. Friends &amp; their neighborhoods</h2>
                  {ownedClearings.length > 1 && (
                    <p className="field-hint">
                      Sending visits from{' '}
                      <select
                        aria-label="Active PopPop for sending visits"
                        className="inline-select"
                        value={senderSlug}
                        onChange={(e) => setSenderSlug(e.target.value)}
                      >
                        {ownedClearings.map((mine) => (
                          <option key={mine.slug} value={mine.slug}>
                            {mine.creatureName ?? mine.slug} (@{mine.slug})
                          </option>
                        ))}
                      </select>
                    </p>
                  )}
                </div>
                <form className="friend-add-form" onSubmit={(e) => void handleSendFriendRequest(e)}>
                  <input
                    type="text"
                    value={friendIdentifier}
                    onChange={(e) => setFriendIdentifier(e.target.value)}
                    placeholder="Add by @username"
                    maxLength={120}
                  />
                  <button
                    type="submit"
                    className="btn btn-ghost"
                    disabled={!friendIdentifier.trim() || sendingRequest}
                  >
                    {sendingRequest ? 'Sending…' : 'Add friend'}
                  </button>
                </form>
              </div>

              {data && data.incomingRequests.length > 0 && (
                <div className="friend-requests-block">
                  <p className="eyebrow">Incoming requests ({data.incomingRequests.length})</p>
                  <ul className="friend-request-list">
                    {data.incomingRequests.map((req) => (
                      <li key={req.userId} className="friend-request-row">
                        <div>
                          <strong>{req.displayName}</strong>{' '}
                          <span className="muted-inline">@{req.username}</span>
                        </div>
                        <div className="inline-actions">
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => void handleRespond(req.userId, true, req.displayName)}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => void handleRespond(req.userId, false, req.displayName)}
                          >
                            Decline
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {data && data.outgoingRequests.length > 0 && (
                <div className="friend-requests-block">
                  <p className="eyebrow">Pending sent requests</p>
                  <ul className="friend-request-list">
                    {data.outgoingRequests.map((req) => (
                      <li key={req.userId} className="friend-request-row">
                        <div>
                          <strong>{req.displayName}</strong>{' '}
                          <span className="muted-inline">@{req.username} · awaiting reply</span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => void handleRemoveFriend(req)}
                        >
                          Cancel
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {loading ? (
                <p className="empty-note">Checking who is awake across the meadow…</p>
              ) : !data || data.friends.length === 0 ? (
                <p className="empty-note">
                  No friends connected yet. Create an invite link above or add a caretaker by
                  @username!
                </p>
              ) : (
                <div className="friends-list">
                  {data.friends.map((friend) => (
                    <article key={friend.userId} className="friend-card">
                      <header className="friend-card-head">
                        <div className="friend-identity">
                          <span
                            className={`presence-dot ${friend.online ? 'online' : 'offline'}`}
                            title={friend.online ? 'Online now' : 'Offline'}
                          />
                          <div>
                            <strong>{friend.displayName}</strong>
                            <span className="friend-meta-line">
                              @{friend.username} ·{' '}
                              {friend.online
                                ? 'Online now'
                                : friend.lastSeenAt
                                  ? `Last active ${formatRelative(friend.lastSeenAt)}`
                                  : 'Offline'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => void handleRemoveFriend(friend)}
                        >
                          Unfriend
                        </button>
                      </header>

                      {friend.clearings.length === 0 ? (
                        <p className="empty-note">
                          {friend.displayName} hasn’t hatched a visible clearing yet.
                        </p>
                      ) : (
                        <div className="friend-clearings-grid">
                          {friend.clearings.map(renderFriendClearing)}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
