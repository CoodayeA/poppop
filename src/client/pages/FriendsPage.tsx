import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { BIOMES } from '../../shared/catalog';
import type {
  ClearingSummary,
  FriendClearingStatus,
  FriendEntry,
  FriendInviteRecord,
  FriendsOverviewResponse,
  PublicUser,
  VisitSession,
} from '../../shared/types';
import { Avatar, clearingState, creatureActivity } from '../components/Avatar';
import { ChevronIcon, LeafMark, LinkIcon, ShareIcon, UserPlusIcon } from '../components/Icons';
import { Modal, Toast } from '../components/Modals';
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
import { canNativeShare, copyText, shareLink } from '../lib/share';

type Tab = 'friends' | 'invite';

interface ConfirmRequest {
  title: string;
  body: string;
  action: string;
  run: () => Promise<void>;
}

function presenceLine(friend: FriendEntry): string {
  if (friend.online) return 'Online now';
  if (friend.lastSeenAt) return `Active ${formatRelative(friend.lastSeenAt)}`;
  return 'Offline';
}

function friendSubtitle(friend: FriendEntry): string {
  const first = friend.clearings[0];
  if (!first) return `${presenceLine(friend)} · no PopPop yet`;
  return friend.online ? creatureActivity(first) : `${presenceLine(friend)} · ${creatureActivity(first)}`;
}

function inviteStatus(inv: FriendInviteRecord): string {
  if (inv.expired) return 'Expired';
  if (inv.exhausted) return `All ${inv.maxUses} spots used`;
  const days = Math.max(1, Math.ceil((Date.parse(inv.expiresAt) - Date.now()) / 86_400_000));
  const joined = inv.maxUses === 1 ? 'Single use' : `${inv.usesCount} of ${inv.maxUses} joined`;
  return `${joined} · expires in ${days} ${days === 1 ? 'day' : 'days'}`;
}

function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

export function FriendsPage({
  user,
  ownedClearings,
  onOpenAuth,
  onFriendsChanged,
}: {
  user: PublicUser | null;
  ownedClearings: ClearingSummary[];
  onOpenAuth: (mode: 'login' | 'register') => void;
  onFriendsChanged?: () => void;
}) {
  const [data, setData] = useState<FriendsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(user));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('friends');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [openFriendId, setOpenFriendId] = useState<number | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [friendIdentifier, setFriendIdentifier] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  const [inviteClearingSlug, setInviteClearingSlug] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviteMaxUses, setInviteMaxUses] = useState(5);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    window.clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  useEffect(() => {
    if (ownedClearings.length > 0 && !ownedClearings.some((c) => c.slug === inviteClearingSlug)) {
      setInviteClearingSlug(ownedClearings[0].slug);
    }
  }, [ownedClearings, inviteClearingSlug]);

  const reload = useCallback(() => {
    if (!user) {
      setData(null);
      setLoading(false);
      return Promise.resolve();
    }
    return getFriends()
      .then((res) => {
        setData(res);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Could not load friends.'))
      .finally(() => setLoading(false));
  }, [user]);

  const reloadAll = useCallback(async () => {
    await reload();
    onFriendsChanged?.();
  }, [reload, onFriendsChanged]);

  useEffect(() => {
    setLoading(Boolean(user));
    void reload();
    if (!user) return;
    const timer = window.setInterval(() => void reload(), 15_000);
    return () => window.clearInterval(timer);
  }, [reload, user]);

  const handleAddFriend = async (event: FormEvent) => {
    event.preventDefault();
    const id = friendIdentifier.trim();
    if (!id || busyKey === 'add') return;
    setBusyKey('add');
    setAddError(null);
    try {
      const result = await requestFriend(id);
      setFriendIdentifier('');
      showToast(
        result.friendshipStatus === 'accepted'
          ? `You and ${result.displayName} are friends`
          : `Request sent to ${result.displayName}`,
      );
      await reloadAll();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Could not send that request.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRespond = async (req: FriendEntry, accept: boolean) => {
    setBusyKey(`req-${req.userId}`);
    try {
      await respondFriendRequest(req.userId, accept);
      showToast(accept ? `You and ${req.displayName} are friends` : 'Request declined');
      await reloadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update that request.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelRequest = async (req: FriendEntry) => {
    setBusyKey(`req-${req.userId}`);
    try {
      await removeFriend(req.userId);
      showToast('Request cancelled');
      await reloadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not cancel that request.');
    } finally {
      setBusyKey(null);
    }
  };

  const askRemoveFriend = (friend: FriendEntry) => {
    setConfirm({
      title: `Remove ${friend.displayName}?`,
      body: 'You’ll stop seeing each other’s PopPops here, and visits between you will end. You can add each other again later.',
      action: 'Remove friend',
      run: async () => {
        await removeFriend(friend.userId);
        setOpenFriendId(null);
        showToast(`Removed ${friend.displayName}`);
        await reloadAll();
      },
    });
  };

  const askRevokeInvite = (inv: FriendInviteRecord) => {
    const live = !inv.expired && !inv.exhausted;
    setConfirm({
      title: live ? 'Turn off this link?' : 'Remove this link?',
      body: live
        ? 'Anyone who hasn’t joined yet won’t be able to use it. Friends who already joined stay connected.'
        : 'It’s no longer usable. Friends who joined with it stay connected.',
      action: live ? 'Turn off link' : 'Remove',
      run: async () => {
        await revokeFriendInvite(inv.id);
        showToast(live ? 'Link turned off' : 'Link removed');
        await reload();
      },
    });
  };

  const myCreatureName = ownedClearings[0]?.creatureName ?? null;

  const shareInvite = async (inv: FriendInviteRecord) => {
    const result = await shareLink({
      title: 'Come hatch a PopPop',
      text: inv.message || (myCreatureName ? `Come hatch a PopPop next to ${myCreatureName}!` : 'Come hatch a PopPop with me!'),
      url: inv.inviteUrl,
    });
    if (result === 'copied') showToast('Invite link copied');
    else if (result === 'failed') showToast('Press and hold the link to copy it');
  };

  const copyInvite = async (inv: FriendInviteRecord) => {
    showToast((await copyText(inv.inviteUrl)) ? 'Invite link copied' : 'Press and hold the link to copy it');
  };

  const createInvite = async (): Promise<FriendInviteRecord | null> => {
    if (busyKey === 'invite') return null;
    setBusyKey('invite');
    setInviteError(null);
    try {
      const invite = await createFriendInvite({
        clearingSlug: inviteClearingSlug || undefined,
        message: inviteMessage.trim() || undefined,
        maxUses: inviteMaxUses,
        expiresInDays: 14,
      });
      setInviteMessage('');
      await reload();
      return invite;
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Could not create an invite link.');
      return null;
    } finally {
      setBusyKey(null);
    }
  };

  const handleNewLink = async (event: FormEvent) => {
    event.preventDefault();
    const invite = await createInvite();
    if (invite) showToast('New invite link ready');
  };

  const invites = data?.invites ?? [];
  const activeInvite = invites.find((inv) => !inv.expired && !inv.exhausted) ?? null;
  const incoming = data?.incomingRequests ?? [];
  const outgoing = data?.outgoingRequests ?? [];
  const friends = data?.friends ?? [];
  const onlineFriends = friends.filter((f) => f.online);
  const offlineFriends = friends.filter((f) => !f.online);
  const openFriend = friends.find((f) => f.userId === openFriendId) ?? null;

  if (!user) {
    return (
      <main className="page-shell friends-shell">
        <div className="friends-card">
          <header className="friends-top">
            <button type="button" className="ios-back" onClick={() => navigate('/')}>
              <ChevronIcon className="flip" width={18} height={18} />
              Clearing
            </button>
          </header>
          <h1 className="ios-large-title">Friends</h1>
          <div className="ios-empty">
            <span className="ios-empty-mark">
              <LeafMark width={30} height={30} />
            </span>
            <h2>See your friends’ PopPops</h2>
            <p>Sign in to invite friends, see whose PopPop is awake, and send yours over to visit.</p>
            <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => onOpenAuth('register')}>
              Create an account
            </button>
            <button type="button" className="btn btn-quiet btn-block btn-lg" onClick={() => onOpenAuth('login')}>
              I already have an account
            </button>
          </div>
        </div>
      </main>
    );
  }

  const renderFriendRow = (friend: FriendEntry) => (
    <button
      key={friend.userId}
      type="button"
      className="ios-row ios-row-link"
      onClick={() => setOpenFriendId(friend.userId)}
    >
      <Avatar name={friend.displayName} username={friend.username} online={friend.online} />
      <span className="ios-row-text">
        <strong>{friend.displayName}</strong>
        <span>{friendSubtitle(friend)}</span>
      </span>
      <ChevronIcon className="ios-chevron" width={18} height={18} />
    </button>
  );

  const friendsTab = (
    <>
      <form className="add-friend" onSubmit={(e) => void handleAddFriend(e)}>
        <label className={`add-friend-field${addError ? ' invalid' : ''}`}>
          <UserPlusIcon width={19} height={19} aria-hidden="true" />
          <input
            type="text"
            value={friendIdentifier}
            onChange={(e) => {
              setFriendIdentifier(e.target.value);
              setAddError(null);
            }}
            placeholder="Username or email"
            aria-label="Friend’s username or email"
            aria-invalid={Boolean(addError)}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            maxLength={120}
          />
        </label>
        <button type="submit" className="btn btn-primary" disabled={!friendIdentifier.trim() || busyKey === 'add'}>
          {busyKey === 'add' ? 'Adding…' : 'Add'}
        </button>
      </form>
      {addError && (
        <p className="field-error" role="alert">
          {addError}
        </p>
      )}

      {loadError && (
        <p className="form-error" role="alert">
          {loadError}{' '}
          <button type="button" className="btn-text" onClick={() => void reload()}>
            Try again
          </button>
        </p>
      )}

      {incoming.length > 0 && (
        <Group title={`Friend requests · ${incoming.length}`}>
          {incoming.map((req) => (
            <div key={req.userId} className="ios-row ios-row-request">
              <Avatar name={req.displayName} username={req.username} />
              <div className="ios-row-text">
                <strong>{req.displayName}</strong>
                <span>@{req.username} wants to be friends</span>
              </div>
              <div className="ios-row-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyKey === `req-${req.userId}`}
                  onClick={() => void handleRespond(req, true)}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={busyKey === `req-${req.userId}`}
                  onClick={() => void handleRespond(req, false)}
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </Group>
      )}

      {loading && !data ? (
        <Group>
          {[0, 1, 2].map((i) => (
            <div key={i} className="ios-row skeleton-row" aria-hidden="true">
              <span className="skeleton-circle" />
              <span className="skeleton-lines">
                <span />
                <span />
              </span>
            </div>
          ))}
        </Group>
      ) : friends.length === 0 && incoming.length === 0 ? (
        <div className="ios-empty compact">
          <span className="ios-empty-mark">
            <LeafMark width={28} height={28} />
          </span>
          <h2>No friends here yet</h2>
          <p>Send friends an invite link. They’ll hatch a PopPop next to yours and show up here when they join.</p>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => setTab('invite')}>
            <ShareIcon width={18} height={18} />
            Invite friends
          </button>
        </div>
      ) : (
        <>
          {onlineFriends.length > 0 && <Group title="Online now">{onlineFriends.map(renderFriendRow)}</Group>}
          {offlineFriends.length > 0 && (
            <Group title={onlineFriends.length > 0 ? 'Everyone else' : 'Friends'}>
              {offlineFriends.map(renderFriendRow)}
            </Group>
          )}
        </>
      )}

      {outgoing.length > 0 && (
        <Group title="Waiting for a reply">
          {outgoing.map((req) => (
            <div key={req.userId} className="ios-row">
              <Avatar name={req.displayName} username={req.username} />
              <div className="ios-row-text">
                <strong>{req.displayName}</strong>
                <span>@{req.username} · request sent</span>
              </div>
              <button
                type="button"
                className="btn-text"
                disabled={busyKey === `req-${req.userId}`}
                onClick={() => void handleCancelRequest(req)}
              >
                Cancel
              </button>
            </div>
          ))}
        </Group>
      )}
    </>
  );

  const inviteTab = (
    <>
      <section className="invite-share-card">
        <span className="ios-empty-mark">
          <LeafMark width={28} height={28} />
        </span>
        <h2>Invite friends to PopPop</h2>
        <p>
          They get their own PopPop next door to {myCreatureName ?? 'yours'}, and you become friends the moment
          they join.
        </p>
        {activeInvite ? (
          <>
            <button
              type="button"
              className="btn btn-primary btn-block btn-lg"
              onClick={() => void shareInvite(activeInvite)}
            >
              <ShareIcon width={19} height={19} />
              {canNativeShare ? 'Share invite link' : 'Copy invite link'}
            </button>
            <div className="invite-url-row">
              <span className="invite-url">{displayUrl(activeInvite.inviteUrl)}</span>
              {canNativeShare && (
                <button type="button" className="btn-text" onClick={() => void copyInvite(activeInvite)}>
                  Copy
                </button>
              )}
            </div>
            <p className="invite-share-meta">{inviteStatus(activeInvite)}</p>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-block btn-lg"
            disabled={busyKey === 'invite'}
            onClick={() => {
              void createInvite().then((inv) => inv && showToast('Invite link ready'));
            }}
          >
            <LinkIcon width={19} height={19} />
            {busyKey === 'invite' ? 'Creating link…' : 'Create invite link'}
          </button>
        )}
      </section>

      <form onSubmit={(e) => void handleNewLink(e)}>
        <Group
          title="Make a new link"
          footer="Links work for 14 days. Turning one off never removes friends who already joined."
        >
          {ownedClearings.length > 1 && (
            <label className="ios-field">
              <span>Show off</span>
              <select value={inviteClearingSlug} onChange={(e) => setInviteClearingSlug(e.target.value)}>
                {ownedClearings.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.creatureName ?? c.slug}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="ios-field">
            <span id="invite-uses-label">Who can join</span>
            <div className="segmented small" role="radiogroup" aria-labelledby="invite-uses-label">
              {[1, 5, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={inviteMaxUses === n}
                  className={inviteMaxUses === n ? 'active' : ''}
                  onClick={() => setInviteMaxUses(n)}
                >
                  {n === 1 ? '1 friend' : `${n} friends`}
                </button>
              ))}
            </div>
          </div>
          <label className="ios-field ios-field-stack">
            <span>
              Personal note <em>optional</em>
            </span>
            <input
              type="text"
              value={inviteMessage}
              onChange={(e) => setInviteMessage(e.target.value.slice(0, 240))}
              placeholder="Come hatch one next to mine!"
              maxLength={240}
              enterKeyHint="done"
            />
          </label>
          <div className="ios-field">
            <button type="submit" className="btn btn-quiet btn-block" disabled={busyKey === 'invite'}>
              {busyKey === 'invite' ? 'Creating…' : 'Create new link'}
            </button>
          </div>
        </Group>
      </form>
      {inviteError && (
        <p className="form-error" role="alert">
          {inviteError}
        </p>
      )}

      {invites.length > 0 && (
        <Group title="Your links">
          {invites.map((inv) => {
            const live = !inv.expired && !inv.exhausted;
            return (
              <div key={inv.id} className={`ios-row${live ? '' : ' is-muted'}`}>
                <span className="ios-row-icon">
                  <LinkIcon width={18} height={18} />
                </span>
                <div className="ios-row-text">
                  <strong>{inv.message ? `“${inv.message}”` : `Invite link · ${formatRelative(inv.createdAt)}`}</strong>
                  <span>{inviteStatus(inv)}</span>
                </div>
                <div className="ios-row-actions">
                  {live && (
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Share this link"
                      onClick={() => void shareInvite(inv)}
                    >
                      <ShareIcon width={18} height={18} />
                    </button>
                  )}
                  <button type="button" className="btn-text danger" onClick={() => askRevokeInvite(inv)}>
                    {live ? 'Turn off' : 'Remove'}
                  </button>
                </div>
              </div>
            );
          })}
        </Group>
      )}
    </>
  );

  return (
    <main className="page-shell friends-shell">
      <div className="friends-card">
        <header className="friends-top">
          <button type="button" className="ios-back" onClick={() => navigate('/')}>
            <ChevronIcon className="flip" width={18} height={18} />
            Clearing
          </button>
          {tab === 'friends' && (
            <button type="button" className="icon-btn" aria-label="Invite friends" onClick={() => setTab('invite')}>
              <UserPlusIcon width={22} height={22} />
            </button>
          )}
        </header>
        <h1 className="ios-large-title">Friends</h1>

        <div className="segmented" role="tablist" aria-label="Friends sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'friends'}
            className={tab === 'friends' ? 'active' : ''}
            onClick={() => setTab('friends')}
          >
            Friends
            {incoming.length > 0 && <span className="seg-badge">{incoming.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'invite'}
            className={tab === 'invite' ? 'active' : ''}
            onClick={() => setTab('invite')}
          >
            Invite
          </button>
        </div>

        <div className="friends-body" role="tabpanel">
          {tab === 'friends' ? friendsTab : inviteTab}
        </div>
      </div>

      {openFriend && (
        <FriendSheet
          friend={openFriend}
          ownedClearings={ownedClearings}
          onClose={() => setOpenFriendId(null)}
          onRemove={() => askRemoveFriend(openFriend)}
          onToast={showToast}
        />
      )}
      {confirm && <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />}
      {toast && <Toast message={toast} />}
    </main>
  );
}

function Group({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  return (
    <section className="ios-group">
      {title && <h2 className="ios-group-title">{title}</h2>}
      <div className="ios-list">{children}</div>
      {footer && <p className="ios-group-footer">{footer}</p>}
    </section>
  );
}

function FriendSheet({
  friend,
  ownedClearings,
  onClose,
  onRemove,
  onToast,
}: {
  friend: FriendEntry;
  ownedClearings: ClearingSummary[];
  onClose: () => void;
  onRemove: () => void;
  onToast: (message: string) => void;
}) {
  const titleId = useId();
  const [senderSlug, setSenderSlug] = useState(ownedClearings[0]?.slug ?? '');
  const [composer, setComposer] = useState<{ handle: string; kind: 'visit' | 'postcard' } | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visit, setVisit] = useState<VisitSession | null>(null);
  const sender = ownedClearings.find((c) => c.slug === senderSlug) ?? ownedClearings[0] ?? null;
  const senderName = sender?.creatureName ?? 'your PopPop';

  const openComposer = (handle: string, kind: 'visit' | 'postcard') => {
    setError(null);
    setText('');
    setComposer((cur) => (cur?.handle === handle && cur.kind === kind ? null : { handle, kind }));
  };

  const submit = async (c: FriendClearingStatus, event: FormEvent) => {
    event.preventDefault();
    if (!composer || !sender || busy) return;
    const message = text.trim();
    if (composer.kind === 'postcard' && !message) return;
    setBusy(true);
    setError(null);
    try {
      if (composer.kind === 'visit') {
        const session = await startSocialVisit(c.handle, message || undefined, sender.slug);
        setVisit(session);
        onToast(`${senderName} visited ${c.creatureName ?? friend.displayName}`);
      } else {
        await sendSocialPostcard(c.handle, message, sender.slug);
        onToast('Postcard sent');
      }
      setComposer(null);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t go through. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal sheet onClose={onClose} labelledBy={titleId}>
      <div className="friend-sheet-head">
        <Avatar name={friend.displayName} username={friend.username} size={68} online={friend.online} />
        <h2 id={titleId} className="modal-title">
          {friend.displayName}
        </h2>
        <p>
          @{friend.username} · {presenceLine(friend)}
        </p>
      </div>

      {visit && (
        <section className="visit-card">
          <div className="visit-card-head">
            <strong>Visit with {visit.peerName}</strong>
            <button type="button" className="btn-text" onClick={() => setVisit(null)}>
              Done
            </button>
          </div>
          {visit.summary && <p className="visit-card-summary">{visit.summary}</p>}
          <div className="visit-thread">
            {visit.turns.map((turn, idx) => (
              <div key={idx} className={`visit-turn ${turn.speaker}`}>
                <span className="bench-speaker">{turn.name}</span>
                <p>{turn.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {friend.clearings.length === 0 ? (
        <p className="sheet-empty">{friend.displayName} hasn’t hatched a PopPop yet.</p>
      ) : (
        friend.clearings.map((c) => {
          const details = [
            c.creatureSpecies ? `the ${c.creatureSpecies}` : null,
            c.growthLabel,
            BIOMES[c.biome]?.label,
          ].filter(Boolean);
          const open = composer?.handle === c.handle ? composer.kind : null;
          return (
            <article key={c.slug} className="pop-card">
              <div className="pop-card-head">
                <span className="pop-swatches" aria-hidden="true">
                  {(c.palette.length > 0 ? c.palette : ['#8fae6b', '#f1c46b', '#3c4b3a']).slice(0, 3).map((hex, i) => (
                    <span key={i} style={{ backgroundColor: hex }} />
                  ))}
                </span>
                <div className="pop-card-title">
                  <h3>{c.creatureName ?? 'Still hatching'}</h3>
                  {details.length > 0 && <span>{details.join(' · ')}</span>}
                </div>
                <span className={`status-pill ${clearingState(c).tone}`}>{clearingState(c).label}</span>
              </div>
              <p className="pop-card-activity">{creatureActivity(c)}</p>
              <div className="pop-card-actions">
                {sender ? (
                  <>
                    <button
                      type="button"
                      className={`btn ${open === 'visit' ? 'btn-quiet' : 'btn-primary'}`}
                      disabled={c.inVisit}
                      onClick={() => openComposer(c.handle, 'visit')}
                    >
                      Send {senderName} over
                    </button>
                    <button
                      type="button"
                      className={`btn btn-quiet${open === 'postcard' ? ' is-on' : ''}`}
                      onClick={() => openComposer(c.handle, 'postcard')}
                    >
                      Postcard
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => navigate('/hatch')}>
                    Hatch a PopPop to visit
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-quiet"
                  onClick={() => navigate(c.isFlagship ? '/' : `/c/${c.slug}`)}
                >
                  Step inside
                </button>
              </div>

              {open && sender && (
                <form className="pop-composer" onSubmit={(e) => void submit(c, e)}>
                  {ownedClearings.length > 1 && (
                    <label className="pop-composer-from">
                      <span>From</span>
                      <select value={senderSlug} onChange={(e) => setSenderSlug(e.target.value)}>
                        {ownedClearings.map((mine) => (
                          <option key={mine.slug} value={mine.slug}>
                            {mine.creatureName ?? mine.slug}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <input
                    type="text"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={
                      open === 'visit'
                        ? `Opening line for ${c.creatureName ?? 'them'} (optional)`
                        : `Write to ${c.creatureName ?? friend.displayName}…`
                    }
                    aria-label={open === 'visit' ? 'Opening greeting' : 'Postcard message'}
                    maxLength={open === 'visit' ? 260 : 400}
                    required={open === 'postcard'}
                    enterKeyHint="send"
                    autoFocus
                  />
                  {error && (
                    <p className="field-error" role="alert">
                      {error}
                    </p>
                  )}
                  <div className="pop-composer-actions">
                    <button type="button" className="btn btn-ghost" onClick={() => setComposer(null)} disabled={busy}>
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={busy || (open === 'postcard' && !text.trim())}
                    >
                      {busy
                        ? open === 'visit'
                          ? 'Walking over…'
                          : 'Sending…'
                        : open === 'visit'
                          ? `Send ${senderName}`
                          : 'Send postcard'}
                    </button>
                  </div>
                </form>
              )}
            </article>
          );
        })
      )}

      <button type="button" className="sheet-destructive" onClick={onRemove}>
        Remove friend
      </button>
    </Modal>
  );
}

function ConfirmSheet({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await request.run();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t work. Try again.');
      setBusy(false);
    }
  };

  return (
    <Modal sheet onClose={() => !busy && onClose()} labelledBy={titleId}>
      <div className="confirm-sheet">
        <h2 id={titleId} className="modal-title">
          {request.title}
        </h2>
        <p className="modal-copy">{request.body}</p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="btn btn-danger btn-block btn-lg" disabled={busy} onClick={() => void run()}>
          {busy ? 'Working…' : request.action}
        </button>
        <button type="button" className="btn btn-quiet btn-block btn-lg" disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
