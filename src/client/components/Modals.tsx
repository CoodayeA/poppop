import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Artifact, Creation, Note, Offering, WorldSnapshot } from '../../shared/types';
import { OFFERING_IDS, OFFERINGS, PLACES, type OfferingId } from '../../shared/catalog';
import { postNote, postOffering } from '../lib/api';
import { capitalize, formatDateTime, formatRelative } from '../lib/format';
import { CloseIcon, EyeIcon, GiftIcon, LeafMark, NoteIcon } from './Icons';

interface ModalProps {
  children: ReactNode;
  onClose: () => void;
  labelledBy: string;
  wide?: boolean;
}

export function Modal({ children, onClose, labelledBy, wide }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement as HTMLElement | null;
    dialog?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={`modal${wide ? ' modal-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
          <CloseIcon width={18} height={18} />
        </button>
        {children}
      </div>
    </div>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="form-error" role="alert">
      {message}
    </p>
  );
}

export function NoteComposerModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (note: Note) => void;
}) {
  const titleId = useId();
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || !body.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const note = await postNote({ name: name.trim() || undefined, body: body.trim() });
      onCreated(note);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The note slipped away.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy={titleId}>
      <p className="kicker">at the notice post</p>
      <h2 id={titleId} className="modal-title">
        Leave a note
      </h2>
      <p className="modal-copy">
        It will find this pinned to the post the next time it wakes. A few kind words go a long way.
      </p>
      <form className="composer" onSubmit={submit}>
        <label className="field">
          <span className="field-label">Your name <span className="optional">optional</span></span>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value.slice(0, 24))}
            placeholder="a visitor"
            maxLength={24}
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span className="field-label">The note</span>
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value.slice(0, 280))}
            placeholder="Something you noticed, or something you wanted to say…"
            rows={4}
            maxLength={280}
            autoFocus
            required
          />
          <span className="char-count">{body.length}/280</span>
        </label>
        <FormError message={error} />
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Never mind
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting || !body.trim()}>
            <NoteIcon width={17} height={17} />
            {submitting ? 'Pinning it…' : 'Pin the note'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function OfferingComposerModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (offering: Offering) => void;
}) {
  const titleId = useId();
  const [item, setItem] = useState<OfferingId | null>(null);
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || !item) return;
    setSubmitting(true);
    setError(null);
    try {
      const offering = await postOffering({ name: name.trim() || undefined, item, body: body.trim() || undefined });
      onCreated(offering);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The stone would not take it.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy={titleId}>
      <p className="kicker">on the offering stone</p>
      <h2 id={titleId} className="modal-title">
        Leave something small
      </h2>
      <p className="modal-copy">
        Pick a small gift. When it wakes, it will notice what you left and think about what it means.
      </p>
      <form className="composer" onSubmit={submit}>
        <fieldset className="offering-picker">
          <legend className="field-label">Choose a gift</legend>
          <div className="offering-grid">
            {OFFERING_IDS.map((id) => {
              const def = OFFERINGS[id];
              const selected = item === id;
              return (
                <button
                  type="button"
                  key={id}
                  className={`offering-option${selected ? ' selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => setItem(id)}
                >
                  <span className="offering-emoji" aria-hidden="true">
                    {def.emoji}
                  </span>
                  <span className="offering-label">{def.label}</span>
                </button>
              );
            })}
          </div>
          {item && <p className="offering-note">{OFFERINGS[item].description}</p>}
        </fieldset>
        <label className="field">
          <span className="field-label">Your name <span className="optional">optional</span></span>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value.slice(0, 24))}
            placeholder="a visitor"
            maxLength={24}
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span className="field-label">A few words with it <span className="optional">optional</span></span>
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value.slice(0, 140))}
            placeholder="why this, or what you hoped for…"
            rows={2}
            maxLength={140}
          />
          <span className="char-count">{body.length}/140</span>
        </label>
        <FormError message={error} />
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Never mind
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting || !item}>
            <GiftIcon width={17} height={17} />
            {submitting ? 'Setting it down…' : 'Set it on the stone'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function VisitorDetailModal({
  snapshot,
  kind,
  id,
  onClose,
}: {
  snapshot: WorldSnapshot;
  kind: 'note' | 'offering';
  id: number;
  onClose: () => void;
}) {
  const titleId = useId();
  const note = kind === 'note' ? snapshot.notes.find((item) => item.id === id) : undefined;
  const offering = kind === 'offering' ? snapshot.offerings.find((item) => item.id === id) : undefined;
  const item = note ?? offering;
  if (!item) return null;
  const responses = snapshot.responses.filter((response) =>
    kind === 'note' ? response.noteId === id : response.offeringId === id,
  );
  const def = offering ? OFFERINGS[offering.item] : null;
  const label = note ? 'Note on the post' : 'On the offering stone';
  const name = item.visitorName ?? 'a visitor';

  return (
    <Modal onClose={onClose} labelledBy={titleId}>
      <p className="kicker">{label}</p>
      <h2 id={titleId} className="modal-title">
        {note ? (
          <>From {name}</>
        ) : (
          <>
            <span className="modal-emoji" aria-hidden="true">
              {def?.emoji}
            </span>{' '}
            {def?.label ?? offering?.item}
            <span className="modal-from"> · from {name}</span>
          </>
        )}
      </h2>
      <div className="visitor-detail">
        {offering && def && <p className="offering-detail-desc">{def.description}</p>}
        {item.body ? (
          <blockquote className="visitor-quote">{item.body}</blockquote>
        ) : (
          <p className="empty-note">No message came with this, only the thing itself.</p>
        )}
        <p className="detail-date">{formatDateTime(item.createdAt)}</p>

        {responses.length > 0 ? (
          <div className="response-list">
            {responses.map((response) => (
              <div className="response" key={response.id}>
                <span className="response-mark" aria-hidden="true">
                  <LeafMark width={16} height={16} />
                </span>
                <div>
                  <p>{response.body}</p>
                  <time dateTime={response.createdAt}>{formatRelative(response.createdAt)}</time>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="awaiting-reply">
            It has not replied yet. It will read this the next time it wakes, and then perhaps it will have
            something to say.
          </p>
        )}
      </div>
    </Modal>
  );
}

export function CreationModal({ creation, onClose }: { creation: Creation; onClose: () => void }) {
  const titleId = useId();
  const placeName = PLACES[creation.anchor.place]?.name ?? creation.anchor.place;
  return (
    <Modal onClose={onClose} labelledBy={titleId} wide={creation.kind === 'web'}>
      <p className="kicker">from the atelier</p>
      <h2 id={titleId} className="modal-title">
        {creation.title}
      </h2>
      <p className="modal-copy">{creation.description}</p>
      {creation.kind === 'web' && creation.renderUrl ? (
        <>
          <div className="creation-frame-wrap">
            <iframe
              title={`${creation.title} — a window made by the creature`}
              src={creation.renderUrl}
              sandbox="allow-scripts allow-pointer-lock"
              referrerPolicy="no-referrer"
              className="creation-frame"
            />
          </div>
          <p className="creation-frame-hint">
            Made and maintained by the creature. Runs sandboxed with no access to the world outside its window.
            {' '}Version {creation.version}.
          </p>
        </>
      ) : (
        <div className="creation-object-note">
          <p>
            A 3D object built by the creature from simple shapes. It stands near {placeName}. Go and find it in
            the clearing.
          </p>
          <p className="detail-date">
            Version {creation.version} · {formatDateTime(creation.updatedAt)}
          </p>
        </div>
      )}
    </Modal>
  );
}

export function ArtifactModal({ artifact, onClose }: { artifact: Artifact; onClose: () => void }) {
  const titleId = useId();
  return (
    <Modal onClose={onClose} labelledBy={titleId} wide>
      <p className="kicker">from the easel</p>
      <h2 id={titleId} className="modal-title">
        {artifact.title}
      </h2>
      <figure className="artifact-figure">
        <img src={artifact.imageUrl} alt={artifact.title} />
      </figure>
      {artifact.caption && <p className="artifact-caption">{artifact.caption}</p>}
      <p className="detail-date">{formatDateTime(artifact.createdAt)}</p>
    </Modal>
  );
}

const OFFERINGS_LIST: OfferingId[] = [...OFFERING_IDS];

export function IntroOverlay({
  snapshot,
  onDismiss,
}: {
  snapshot: WorldSnapshot;
  onDismiss: () => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    buttonRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDismiss]);

  const creature = snapshot.creature;
  return (
    <div className="intro-backdrop" role="dialog" aria-modal="true" aria-labelledby="intro-title">
      <div className="intro-card">
        <div className="intro-mark" aria-hidden="true">
          <LeafMark width={30} height={30} />
        </div>
        <p className="kicker">a small world with a life of its own</p>
        <h2 id="intro-title" className="intro-title">
          PopPop
        </h2>
        <p className="intro-copy">
          {creature
            ? `In this clearing lives ${creature.name}, a ${creature.species}, with its own thoughts, routines, and slowly growing opinions.`
            : 'In this clearing lives a small creature with a life of its own.'}
        </p>
        <div className="intro-points">
          <span>
            <EyeIcon width={18} height={18} /> watch it think
          </span>
          <span>
            <NoteIcon width={18} height={18} /> leave a note
          </span>
          <span>
            <GiftIcon width={18} height={18} /> set something on the stone
          </span>
        </div>
        <p className="intro-copy soft">
          It lives on its own time; there is no hurry. Notes and offerings are public, so be gentle.
        </p>
        <button ref={buttonRef} type="button" className="btn btn-primary intro-btn" onClick={onDismiss}>
          Step into the clearing
        </button>
      </div>
    </div>
  );
}

export function Toast({ message }: { message: string }) {
  return (
    <div className="toast" role="status">
      {message}
    </div>
  );
}

export { OFFERINGS_LIST };
