import { useEffect, useId, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Artifact, BenchSession, Creation, Note, Offering, SketchSpec, SketchStroke, WorldSnapshot } from '../../shared/types';
import { MAX_SKETCH_POINTS, MAX_SKETCH_STROKES, OFFERING_IDS, OFFERINGS, PLACES, SKETCH_COLORS, type OfferingId } from '../../shared/catalog';
import { endBenchSession, postNote, postOffering, sendBenchMessage } from '../lib/api';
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

function SketchPad({
  strokes,
  onChange,
}: {
  strokes: SketchStroke[];
  onChange: (next: SketchStroke[]) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState<string>(SKETCH_COLORS[0]);
  const drawingRef = useRef<SketchStroke | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fbf7ee';
    ctx.fillRect(0, 0, 160, 120);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    for (const stroke of strokes) {
      if (stroke.points.length < 2) continue;
      ctx.strokeStyle = stroke.color;
      ctx.beginPath();
      ctx.moveTo(stroke.points[0][0], stroke.points[0][1]);
      for (let i = 1; i < stroke.points.length; i += 1) {
        ctx.lineTo(stroke.points[i][0], stroke.points[i][1]);
      }
      ctx.stroke();
    }
  }, [strokes]);

  const pointFrom = (event: ReactPointerEvent<HTMLCanvasElement>): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(Math.min(160, Math.max(0, ((event.clientX - rect.left) / rect.width) * 160)));
    const y = Math.round(Math.min(120, Math.max(0, ((event.clientY - rect.top) / rect.height) * 120)));
    return [x, y];
  };

  const onDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (strokes.length >= MAX_SKETCH_STROKES) return;
    const pt = pointFrom(event);
    if (!pt) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const stroke: SketchStroke = { color, points: [pt, pt] };
    drawingRef.current = stroke;
    onChange([...strokes, stroke]);
  };

  const onMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const active = drawingRef.current;
    if (!active) return;
    const pt = pointFrom(event);
    if (!pt) return;
    const last = active.points[active.points.length - 1];
    if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 2) return;
    if (active.points.length >= MAX_SKETCH_POINTS) return;
    const updated: SketchStroke = { ...active, points: [...active.points, pt] };
    drawingRef.current = updated;
    onChange([...strokes.slice(0, -1), updated]);
  };

  const onUp = () => {
    drawingRef.current = null;
  };

  return (
    <div className="sketch-pad">
      <div className="sketch-toolbar">
        <div className="sketch-colors">
          {SKETCH_COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              className={`sketch-swatch${color === hex ? ' active' : ''}`}
              style={{ backgroundColor: hex }}
              onClick={() => setColor(hex)}
              aria-label={`Ink color ${hex}`}
            />
          ))}
        </div>
        <button type="button" className="btn-link" onClick={() => onChange([])}>
          Clear sketch
        </button>
      </div>
      <canvas
        ref={canvasRef}
        width={160}
        height={120}
        className="sketch-canvas"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
    </div>
  );
}

function SketchSvg({ sketch }: { sketch: SketchSpec }) {
  return (
    <svg className="sketch-preview" viewBox={`0 0 ${sketch.width} ${sketch.height}`} role="img" aria-label="Visitor sketch">
      <rect width={sketch.width} height={sketch.height} fill="#fbf7ee" rx={6} />
      {sketch.strokes.map((stroke, idx) => (
        <polyline
          key={idx}
          fill="none"
          stroke={stroke.color}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={stroke.points.map(([x, y]) => `${x},${y}`).join(' ')}
        />
      ))}
    </svg>
  );
}

export function NoteComposerModal({
  slug,
  onClose,
  onCreated,
}: {
  slug?: string;
  onClose: () => void;
  onCreated: (note: Note) => void;
}) {
  const titleId = useId();
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [showSketch, setShowSketch] = useState(false);
  const [strokes, setStrokes] = useState<SketchStroke[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || !body.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const sketch: SketchSpec | undefined =
        showSketch && strokes.length > 0 ? { width: 160, height: 120, strokes } : undefined;
      const note = await postNote({ name: name.trim() || undefined, body: body.trim(), sketch }, slug);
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
        It will find this pinned to the post the next time it wakes. A few kind words or a tiny sketch go a long way.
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
        <div className="sketch-toggle-row">
          <button
            type="button"
            className="btn-link"
            onClick={() => setShowSketch((v) => !v)}
          >
            {showSketch ? '− Hide sketch card' : '+ Add a small 3-color sketch'}
          </button>
        </div>
        {showSketch && <SketchPad strokes={strokes} onChange={setStrokes} />}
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
  slug,
  onClose,
  onCreated,
}: {
  slug?: string;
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
      const offering = await postOffering(
        { name: name.trim() || undefined, item, body: body.trim() || undefined },
        slug,
      );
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
        {note?.sketch && <SketchSvg sketch={note.sketch} />}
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

export function BenchTalkModal({
  session,
  creatureName,
  mood,
  slug,
  onUpdate,
  onClose,
}: {
  session: BenchSession;
  creatureName: string;
  mood: string | null;
  slug?: string;
  onUpdate: (next: BenchSession | null) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnsUsed = Math.floor(session.turns.length / 2);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || !body.trim() || session.status === 'ended') return;
    setSending(true);
    setError(null);
    try {
      const res = await sendBenchMessage(session.id, body.trim(), slug);
      setBody('');
      onUpdate(res.session);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The bench fell quiet.');
    } finally {
      setSending(false);
    }
  };

  const handleClose = async () => {
    if (session.status === 'active') {
      await endBenchSession(session.id, slug).catch(() => undefined);
    }
    onUpdate(null);
    onClose();
  };

  return (
    <Modal onClose={handleClose} labelledBy={titleId}>
      <p className="kicker">at the tea bench</p>
      <h2 id={titleId} className="modal-title">
        Sitting with {creatureName}
      </h2>
      <p className="modal-copy">
        {mood ? `Feeling ${mood}. ` : ''}
        {session.status === 'ended'
          ? 'The bench visit has wrapped up.'
          : `A quiet exchange — ${turnsUsed}/${session.maxTurns} turns. ${creatureName} may wander off whenever it feels like it.`}
      </p>

      <div className="bench-thread">
        {session.turns.length === 0 ? (
          <p className="empty-note">{creatureName} hopped onto the warm wooden bench and is listening.</p>
        ) : (
          session.turns.map((turn, idx) => (
            <div key={idx} className={`bench-turn ${turn.role}`}>
              <span className="bench-speaker">
                {turn.role === 'visitor' ? session.visitorName || 'You' : creatureName}
              </span>
              <p>{turn.text}</p>
            </div>
          ))
        )}
      </div>

      {session.status === 'active' ? (
        <form className="composer" onSubmit={send}>
          <label className="field">
            <span className="field-label">Say something quiet</span>
            <input
              type="text"
              value={body}
              onChange={(e) => setBody(e.target.value.slice(0, 240))}
              placeholder={`Share a thought with ${creatureName}…`}
              maxLength={240}
              autoFocus
              disabled={sending}
            />
          </label>
          <FormError message={error} />
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={handleClose}>
              Stand up
            </button>
            <button type="submit" className="btn btn-primary" disabled={sending || !body.trim()}>
              {sending ? 'Listening…' : 'Speak'}
            </button>
          </div>
        </form>
      ) : (
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={handleClose}>
            Leave the bench
          </button>
        </div>
      )}
    </Modal>
  );
}

export { OFFERINGS_LIST };
