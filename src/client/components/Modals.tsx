import { useEffect, useId, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Artifact, BenchSession, Creation, Note, Offering, SelfBond, SketchSpec, SketchStroke, VisitorRequest, WorldSnapshot } from '../../shared/types';
import { BOND_TIERS, bondProgressLabel } from '../../shared/bonds';
import type { CreationTrait, InstrumentTrait, LauncherTrait, TargetTrait, ToggleTrait } from '../../shared/interactive';
import { creationVerbs, describeCreationState } from '../../shared/interactive';
import {
  BIOMES,
  MAX_SKETCH_POINTS,
  MAX_SKETCH_STROKES,
  MAX_WISH_MESSAGE,
  OFFERING_IDS,
  OFFERINGS,
  PLACES,
  SKETCH_COLORS,
  VISITOR_WISH_KINDS,
  VISITOR_WISHES,
  type OfferingId,
  type VisitorWishKind,
} from '../../shared/catalog';
import {
  deleteCreation,
  editCreation,
  endBenchSession,
  interactCreation,
  postNote,
  postOffering,
  postWish,
  remixCreation,
  sendBenchMessage,
} from '../lib/api';
import { capitalize, formatDateTime, formatRelative } from '../lib/format';
import { useMoreBelow } from '../lib/scroll-fade';
import { BenchIcon, CloseIcon, EyeIcon, GiftIcon, LeafMark, NoteIcon, SparkleIcon } from './Icons';
import { APP_VERSION, CHANGELOG } from '../../shared/changelog';

interface ModalProps {
  children: ReactNode;
  onClose: () => void;
  labelledBy: string;
  wide?: boolean;
  /** Bottom sheet on phones, centered card on wider screens. */
  sheet?: boolean;
  className?: string;
}

export function Modal({ children, onClose, labelledBy, wide, sheet, className }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement as HTMLElement | null;
    if (dialog && !dialog.contains(document.activeElement)) {
      dialog.focus();
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // With stacked dialogs (a confirm over a sheet), only the top one closes.
        const open = document.querySelectorAll('[role="dialog"]');
        if (open[open.length - 1] !== dialogRef.current) return;
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, []);

  return (
    <div
      className={`modal-backdrop${sheet ? ' sheet-backdrop' : ''}`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={dialogRef}
        className={`modal${wide ? ' modal-wide' : ''}${sheet ? ' modal-sheet' : ''}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
      >
        <button type="button" className="modal-close" onClick={() => onCloseRef.current()} aria-label="Close">
          <CloseIcon width={18} height={18} />
        </button>
        {children}
      </div>
    </div>
  );
}

function formatReleaseDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function WhatsNewModal({ onClose }: { onClose: () => void }) {
  // Only the release list scrolls; a fade at its foot shows while there's more below.
  const scrollRef = useRef<HTMLDivElement>(null);
  const moreBelow = useMoreBelow(scrollRef);

  return (
    <Modal onClose={onClose} labelledBy="whats-new-title" sheet className="whats-new-modal">
      <header className="whats-new-head">
        <p className="kicker">Release notes</p>
        <h2 id="whats-new-title" className="modal-title">
          What’s new
        </h2>
      </header>
      <div
        ref={scrollRef}
        className={`whats-new-scroll scroll-fade${moreBelow ? ' more-below' : ''}`}
        tabIndex={0}
        aria-label="Release notes"
      >
        <div className="whats-new-list">
          {CHANGELOG.map((entry) => (
            <section key={entry.version} className="whats-new-entry" aria-labelledby={`whats-new-${entry.version}`}>
              <header className="whats-new-entry-head">
                <span className="whats-new-version">v{entry.version}</span>
                <time className="whats-new-date" dateTime={entry.date}>
                  {formatReleaseDate(entry.date)}
                </time>
              </header>
              <h3 id={`whats-new-${entry.version}`} className="whats-new-entry-title">
                {entry.title}
              </h3>
              {entry.sections.map((section) => (
                <div key={section.label} className={`whats-new-section whats-new-${section.label.toLowerCase()}`}>
                  <h4 className="whats-new-label">{section.label}</h4>
                  <ul>
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          ))}
        </div>
        <p className="whats-new-footer">You’re on v{APP_VERSION}</p>
      </div>
    </Modal>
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
  dropCoords,
  onClose,
  onCreated,
}: {
  slug?: string;
  dropCoords?: { x: number; z: number } | null;
  onClose: () => void;
  onCreated: (offering: Offering) => void;
}) {
  const titleId = useId();
  const [item, setItem] = useState<OfferingId | null>(null);
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [dropHere, setDropHere] = useState(Boolean(dropCoords));
  const [imageData, setImageData] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePhotoFile = (file: File | null) => {
    if (!file) {
      setImageData(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 360;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setImageData(canvas.toDataURL('image/jpeg', 0.78));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || !item) return;
    setSubmitting(true);
    setError(null);
    try {
      const offering = await postOffering(
        {
          name: name.trim() || undefined,
          item,
          body: body.trim() || undefined,
          ...(dropHere && dropCoords ? { dropX: Number(dropCoords.x.toFixed(2)), dropZ: Number(dropCoords.z.toFixed(2)) } : {}),
          ...(imageData ? { imageData } : {}),
        },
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
          <label className="btn btn-paper" style={{ padding: '7px 13px', fontSize: '0.76rem', cursor: 'pointer' }}>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              style={{ display: 'none' }}
              onChange={(e) => handlePhotoFile(e.target.files?.[0] ?? null)}
            />
            {imageData ? 'Change photo' : 'Attach a photo (optional)'}
          </label>
          {imageData && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <img src={imageData} alt="Offering preview" style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '8px', border: '1px solid rgba(58,49,36,0.2)' }} />
              <button type="button" className="btn btn-ghost" style={{ padding: '4px 8px', fontSize: '0.74rem' }} onClick={() => setImageData(null)}>
                Remove
              </button>
            </div>
          )}
        </div>
        {dropCoords && (
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={dropHere} onChange={(e) => setDropHere(e.target.checked)} />
            Drop physically on the grass right where I’m standing
          </label>
        )}
        <FormError message={error} />
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Never mind
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting || !item}>
            <GiftIcon width={17} height={17} />
            {submitting ? 'Setting it down…' : dropHere && dropCoords ? 'Drop right here' : 'Set it on the stone'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function formatVisitDate(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return 'recently';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function BondModal({ selfBond, creatureName, onClose }: { selfBond: SelfBond; creatureName: string; onClose: () => void }) {
  const titleId = useId();
  const { tie, bond, wishes } = selfBond;
  const visits = tie.interactionsCount;
  const percent = Math.round(bond.progress * 100);
  const progressLabel = bondProgressLabel(bond);

  return (
    <Modal onClose={onClose} labelledBy={titleId} sheet className="bond-modal">
      <p className="kicker">Your thread with {creatureName}</p>
      <h2 id={titleId} className="modal-title">
        {bond.name}
      </h2>
      <div className="bond-pips" role="img" aria-label={`Bond level ${bond.level} of ${BOND_TIERS.length}`}>
        {BOND_TIERS.map((tier) => (
          <span key={tier.level} className={`bond-pip${tier.level <= bond.level ? ' is-lit' : ''}`} aria-hidden="true" />
        ))}
      </div>
      <p className="modal-copy bond-perk">Right now: {bond.perk}</p>
      {bond.nextName !== null && bond.nextMin !== null && (
        <p className="bond-next">
          Next — {bond.nextName} at {bond.nextMin} visit{bond.nextMin === 1 ? '' : 's'}: {bond.nextPerk}
        </p>
      )}
      <div
        className="bond-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={progressLabel}
      >
        <i style={{ width: `${percent}%` }} />
      </div>
      <p className="bond-progress-label">{progressLabel}</p>
      <dl className="bond-stats">
        <div>
          <dt>Visits</dt>
          <dd>{visits}</dd>
        </div>
        <div>
          <dt>Wishes</dt>
          <dd>{wishes.asked > 0 ? `${wishes.answered} of ${wishes.asked} answered` : 'None yet'}</dd>
        </div>
        <div>
          <dt>Last visited</dt>
          <dd>{formatVisitDate(tie.lastSeenAt)}</dd>
        </div>
      </dl>
      {wishes.asked === 0 && (
        <p className="bond-hint">You haven’t left a wish yet — {creatureName} would love to hear one when you’re ready.</p>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Back to the clearing
        </button>
      </div>
    </Modal>
  );
}

export function WishModal({
  slug,
  residentName,
  defaultName,
  wishes,
  onClose,
  onCreated,
}: {
  slug?: string;
  residentName: string;
  defaultName?: string;
  /** Snapshot-driven list: open wishes first, then a few recently answered ones. */
  wishes: VisitorRequest[];
  onClose: () => void;
  onCreated: (wish: VisitorRequest) => void;
}) {
  const titleId = useId();
  const [kind, setKind] = useState<VisitorWishKind | null>(null);
  const [name, setName] = useState(defaultName ?? '');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || !kind) return;
    setSubmitting(true);
    setError(null);
    try {
      const wish = await postWish({ kind, message: message.trim() || undefined, name: name.trim() || undefined }, slug);
      onCreated(wish);
      setSent(true);
      setKind(null);
      setMessage('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The wish would not stay pinned.');
    } finally {
      setSubmitting(false);
    }
  };

  const open = wishes.filter((w) => w.status === 'open');
  const answered = wishes.filter((w) => w.status === 'fulfilled');

  return (
    <Modal onClose={onClose} labelledBy={titleId} sheet>
      <p className="kicker">the wishing board</p>
      <h2 id={titleId} className="modal-title">
        Leave {residentName} a little wish
      </h2>
      <p className="modal-copy">
        Ask for something small. {residentName} sees open wishes when it wakes — it may answer, in its own time and its own way.
      </p>
      {sent ? (
        <div className="wish-sent" role="status">
          <p>Your wish is pinned beside the others — {residentName} will see it when it wakes.</p>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setSent(false)}>
              Make another
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form className="composer" onSubmit={submit}>
          <fieldset className="offering-picker">
            <legend className="field-label">What would you wish for?</legend>
            <div className="offering-grid wish-grid">
              {VISITOR_WISH_KINDS.map((id) => {
                const def = VISITOR_WISHES[id];
                const selected = kind === id;
                return (
                  <button
                    type="button"
                    key={id}
                    className={`offering-option${selected ? ' selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => setKind(id)}
                  >
                    <span className="offering-emoji" aria-hidden="true">
                      {def.emoji}
                    </span>
                    <span className="offering-label">{def.label}</span>
                  </button>
                );
              })}
            </div>
            {kind && <p className="offering-note">{capitalize(VISITOR_WISHES[kind].hint)}.</p>}
          </fieldset>
          <label className="field">
            <span className="field-label">
              Say a little more <span className="optional">optional</span>
            </span>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value.slice(0, MAX_WISH_MESSAGE))}
              placeholder="draw the moon over the pond…"
              rows={2}
              maxLength={MAX_WISH_MESSAGE}
            />
            <span className="char-count">
              {message.length}/{MAX_WISH_MESSAGE}
            </span>
          </label>
          <label className="field">
            <span className="field-label">
              Your name <span className="optional">optional</span>
            </span>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value.slice(0, 24))}
              placeholder="a visitor"
              maxLength={24}
              autoComplete="off"
            />
          </label>
          <FormError message={error} />
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Never mind
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting || !kind}>
              <SparkleIcon width={17} height={17} />
              {submitting ? 'Pinning it up…' : 'Make the wish'}
            </button>
          </div>
        </form>
      )}
      {(open.length > 0 || answered.length > 0) && (
        <div className="wish-board">
          {open.length > 0 && (
            <>
              <h3 className="wish-board-title">Waiting to be answered</h3>
              <ul className="wish-list">
                {open.map((wish) => (
                  <li key={wish.id} className="wish-item">
                    <span className="wish-kind">
                      <span aria-hidden="true">{VISITOR_WISHES[wish.kind]?.emoji ?? '✨'}</span> {VISITOR_WISHES[wish.kind]?.label ?? wish.kind}
                    </span>
                    {wish.message && <p className="wish-message">“{wish.message}”</p>}
                    <span className="wish-meta">
                      {wish.visitorName} · {formatRelative(wish.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {answered.length > 0 && (
            <>
              <h3 className="wish-board-title">Wishes come true</h3>
              <ul className="wish-list">
                {answered.map((wish) => (
                  <li key={wish.id} className="wish-item fulfilled">
                    <span className="wish-kind">
                      <span aria-hidden="true">{VISITOR_WISHES[wish.kind]?.emoji ?? '✨'}</span> {wish.visitorName} wished for a{' '}
                      {(VISITOR_WISHES[wish.kind]?.label ?? wish.kind).toLowerCase()}
                    </span>
                    {wish.message && <p className="wish-message">“{wish.message}”</p>}
                    {wish.reply && (
                      <blockquote className="wish-reply">
                        <span className="wish-reply-label">{residentName} answered:</span> {wish.reply}
                      </blockquote>
                    )}
                    {wish.fulfilledAt && <span className="wish-meta">{formatRelative(wish.fulfilledAt)}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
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
        {offering?.verdict && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <span className="verdict-pill">
              {snapshot.creature?.name ?? 'PopPop'}{' '}
              {offering.verdict === 'kept' ? 'kept it' : offering.verdict === 'remixed' ? 'remixed it' : 'pondered it'}
            </span>
            {offering.verdictNote && <span style={{ fontSize: '0.78rem', opacity: 0.78 }}>{offering.verdictNote}</span>}
          </div>
        )}
        {(offering?.imageData || offering?.hasPhoto) && (
          <img
            src={
              offering.imageData ||
              `${snapshot.slug ? `/api/clearings/${encodeURIComponent(snapshot.slug)}` : '/api'}/offerings/${offering.id}/image`
            }
            alt="Visitor offering photo"
            style={{ width: '100%', maxHeight: '240px', objectFit: 'cover', borderRadius: '14px', marginBottom: '12px', border: '1px solid rgba(58,49,36,0.18)' }}
          />
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', fontSize: '0.74rem', opacity: 0.78 }}>
          <span>
            Status:{' '}
            <strong>
              {responses.length > 0
                ? 'Replied'
                : item.seenAt
                  ? `Read by ${snapshot.creature?.name ?? 'resident'}`
                  : kind === 'note'
                    ? 'Pinned on post (waiting for next wake)'
                    : 'Waiting on the stone'}
            </strong>
          </span>
        </div>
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

const ACCENT_SWATCHES = ['#c98a3c', '#f1c46b', '#b4613e', '#5ea36a', '#4fb8b2', '#5a9be0', '#9b72cf', '#e88fb3', '#ece9e2', '#8f6544'];
const PROJECTILE_COLORS = ['#8f6544', '#e8be56', '#d9534f', '#5a9be0', '#5ea36a', '#9b72cf', '#eef6ff', '#ff9b45'];
const PROJECTILE_SHAPES = ['pebble', 'acorn', 'sphere', 'star', 'arrow', 'box', 'cone', 'gem'];

export function CreationModal({
  creation,
  slug,
  onClose,
  onEdited,
  onCreated,
  onDeleted,
  onArm,
  notify,
}: {
  creation: Creation;
  slug?: string;
  onClose: () => void;
  onEdited: (creation: Creation) => void;
  onCreated?: (creation: Creation) => void;
  onDeleted?: (id: number) => void;
  onArm?: (id: number) => void;
  notify?: (message: string) => void;
}) {
  const titleId = useId();
  const placeName = PLACES[creation.anchor.place]?.name ?? creation.anchor.place;
  const [windowState, setWindowState] = useState<'pending' | 'alive' | 'error'>('pending');
  const [windowError, setWindowError] = useState('');
  const reportedRef = useRef(false);
  const canEdit = Boolean(creation.canEdit);
  const traits = creation.traits ?? [];
  const state = creation.state ?? {};
  const verbs = creationVerbs(traits, state);

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [pull, setPull] = useState(0.8);
  const [traitsDraft, setTraitsDraft] = useState<CreationTrait[]>(() => JSON.parse(JSON.stringify(traits)) as CreationTrait[]);
  const [titleDraft, setTitleDraft] = useState(creation.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  // Esc leaves fullscreen first; the capture listener runs before the Modal's own Esc-to-close.
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setFullscreen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [fullscreen]);

  // Reset drafts whenever the server publishes a new version or a different creation opens.
  useEffect(() => {
    setTraitsDraft(JSON.parse(JSON.stringify(creation.traits ?? [])) as CreationTrait[]);
    setTitleDraft(creation.title);
    setConfirmDelete(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creation.id, creation.version]);

  // The served page heartbeats via postMessage; a silent or erroring window is reported once
  // so the creature can revise it (server dedupes to hourly).
  useEffect(() => {
    if (creation.kind !== 'web' || !creation.renderUrl) return;
    setWindowState('pending');
    setWindowError('');
    reportedRef.current = false;
    const reportUrl = creation.renderUrl.replace(/\/render$/, '/report');
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { poppopCreation?: string; message?: string } | null;
      if (!data || typeof data !== 'object') return;
      if (data.poppopCreation === 'alive') {
        setWindowState('alive');
      } else if (data.poppopCreation === 'error') {
        const msg = String(data.message ?? 'script error').slice(0, 200);
        setWindowState('error');
        setWindowError(msg);
        if (!reportedRef.current) {
          reportedRef.current = true;
          void fetch(reportUrl, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ message: msg }),
          }).catch(() => undefined);
        }
      }
    };
    window.addEventListener('message', onMessage);
    const timer = window.setTimeout(() => {
      setWindowState((s) => (s === 'pending' ? 'error' : s));
    }, 3500);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
    };
  }, [creation.id, creation.kind, creation.renderUrl]);

  const runVerb = async (verb: string, params?: Record<string, unknown>) => {
    if (busy) return;
    setBusy(verb);
    setError(null);
    try {
      const result = await interactCreation(creation.id, { verb, ...(params ? { params } : {}) }, slug);
      setFeedback(result.message ? `${result.label} ${result.message}` : result.label);
      onEdited(result.creation);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That did not work.');
    } finally {
      setBusy(null);
    }
  };

  const saveTraits = async () => {
    if (busy) return;
    setBusy('tune');
    setError(null);
    try {
      const updated = await editCreation(creation.id, { traits: traitsDraft }, slug);
      onEdited(updated);
      notify?.('Tuning saved.');
      setFeedback('Saved. Try it out!');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save the tuning.');
    } finally {
      setBusy(null);
    }
  };

  const saveTitle = async () => {
    const clean = titleDraft.trim();
    if (!clean || clean === creation.title || busy) return;
    setBusy('rename');
    setError(null);
    try {
      const updated = await editCreation(creation.id, { title: clean }, slug);
      onEdited(updated);
      notify?.(`Renamed to “${updated.title}”.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not rename it.');
    } finally {
      setBusy(null);
    }
  };

  const saveAccent = async (accent: string) => {
    if (accent === creation.accent || busy) return;
    setBusy('accent');
    setError(null);
    try {
      const updated = await editCreation(creation.id, { accent }, slug);
      onEdited(updated);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not recolor it.');
    } finally {
      setBusy(null);
    }
  };

  const moveBy = async (dx: number, dz: number) => {
    if (busy) return;
    setBusy('move');
    setError(null);
    const free = Boolean(creation.anchor.freeCoords);
    const limit = free ? 55 : 18;
    const clamp = (v: number) => Math.max(-limit, Math.min(limit, Number(v.toFixed(2))));
    try {
      const updated = await editCreation(
        creation.id,
        {
          anchor: {
            place: creation.anchor.place,
            offsetX: clamp(creation.anchor.offsetX + dx),
            offsetY: creation.anchor.offsetY ?? 0,
            offsetZ: clamp(creation.anchor.offsetZ + dz),
            freeCoords: free,
          },
        },
        slug,
      );
      onEdited(updated);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not move it.');
    } finally {
      setBusy(null);
    }
  };

  const handleRemix = async () => {
    if (busy) return;
    setBusy('remix');
    setError(null);
    try {
      const copy = await remixCreation(creation.id, {}, slug);
      notify?.(`Remixed “${creation.title}” — your copy is yours to change.`);
      onCreated?.(copy);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not remix it right now.');
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy('delete');
    setError(null);
    try {
      await deleteCreation(creation.id, slug);
      notify?.(`Took down “${creation.title}”.`);
      onDeleted?.(creation.id);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not take it down.');
      setConfirmDelete(false);
    } finally {
      setBusy(null);
    }
  };

  const dirtyTraits = JSON.stringify(traitsDraft) !== JSON.stringify(traits);

  const updateTrait = (index: number, updater: (trait: CreationTrait) => CreationTrait) => {
    setTraitsDraft((prev) => prev.map((trait, i) => (i === index ? updater(trait) : trait)));
  };

  const launcherLabel =
    creation.traits?.some((t) => t.type === 'launcher') && typeof state.ammoRemaining === 'number'
      ? state.ammoRemaining === 0
        ? 'Out of ammunition'
        : `${state.ammoRemaining} shots left`
      : null;

  return (
    <Modal
      onClose={onClose}
      labelledBy={titleId}
      wide={creation.kind === 'web'}
      className={fullscreen ? 'creation-modal-full' : undefined}
    >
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
          <div className="creation-frame-bar">
            <button
              type="button"
              className="btn btn-ghost creation-verb-btn"
              onClick={() => setFullscreen((f) => !f)}
              aria-pressed={fullscreen}
            >
              {fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            </button>
          </div>
          <p className="creation-frame-hint">
            Made and maintained by the creature. Runs sandboxed with no access to the world outside its window.
            {' '}Version {creation.version}.
          </p>
          {windowState === 'error' && (
            <p className="creation-frame-hint" role="status">
              {windowError
                ? `This window seems to have hit a snag (${windowError}). The creature has been told and may revise it.`
                : 'This window seems blank — its script may not have started. Give it a moment, or try closing and reopening it.'}
            </p>
          )}
        </>
      ) : (
        <div className="creation-object-note">
          <p>
            {creation.kind === 'mesh'
              ? `A sculpted 3D piece made to order: "${creation.title}". It stands near ${placeName}. Go and find it in the clearing.`
              : `A 3D object built by the creature from simple shapes. It stands near ${placeName}. Go and find it in the clearing.`}
          </p>
          <p className="detail-date">
            Version {creation.version} · {formatDateTime(creation.updatedAt)}
          </p>
        </div>
      )}

      {verbs.length > 0 && (
        <section className="creation-section creation-play" aria-label="Play with this creation">
          <h3 className="creation-section-title">Play</h3>
          <p className="creation-state">
            {describeCreationState(traits, state) || 'Ready to play.'}
            {launcherLabel ? ` · ${launcherLabel}` : ''}
          </p>
          {traits.some((t) => t.type === 'launcher') && (
            <label className="creation-slider">
              <span className="field-label">
                Pull strength <span className="optional">{Math.round(pull * 100)}%</span>
              </span>
              <input
                type="range"
                min={0.3}
                max={1}
                step={0.05}
                value={pull}
                onChange={(event) => setPull(Number(event.target.value))}
              />
            </label>
          )}
          <div className="creation-verb-row">
            {verbs.map((verb) => {
              const disabled = Boolean(busy) ||
                (verb.id === 'fire' && typeof state.ammoRemaining === 'number' && state.ammoRemaining <= 0);
              return (
                <button
                  key={verb.id}
                  type="button"
                  className={`btn ${verb.primary ? 'btn-primary' : 'btn-ghost'} creation-verb-btn`}
                  disabled={disabled}
                  title={verb.hint}
                  onClick={() => void runVerb(verb.id, verb.id === 'fire' ? { pull } : undefined)}
                >
                  {busy === verb.id ? '…' : verb.label}
                </button>
              );
            })}
            {verbs.some((v) => v.id === 'fire') && onArm && (
              <button
                type="button"
                className="btn btn-ghost creation-verb-btn"
                onClick={() => onArm(creation.id)}
                title="Close this card and drag the launcher in the clearing to aim and fire"
              >
                Drag to aim in clearing
              </button>
            )}
            {traits.some((t) => t.type === 'launcher') && typeof state.ammoRemaining === 'number' && (
              <button
                type="button"
                className="btn btn-ghost creation-verb-btn"
                disabled={Boolean(busy)}
                onClick={() => void runVerb('reload')}
              >
                Reload
              </button>
            )}
          </div>
          {feedback && <p className="creation-feedback" role="status">{feedback}</p>}
        </section>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {canEdit && traits.length > 0 && (
        <details className="creation-section creation-tune">
          <summary className="creation-section-title">Tune behaviour</summary>
          {traitsDraft.map((trait, index) => {
            if (trait.type === 'launcher') {
              const launcher = trait as LauncherTrait;
              return (
                <div key={index} className="creation-tune-block">
                  <label className="creation-slider">
                    <span className="field-label">
                      Power <span className="optional">{launcher.maxSpeed.toFixed(1)}</span>
                    </span>
                    <input
                      type="range"
                      min={5}
                      max={22}
                      step={0.5}
                      value={launcher.maxSpeed}
                      onChange={(event) =>
                        updateTrait(index, (t) => ({ ...(t as LauncherTrait), maxSpeed: Math.max(5, Number(event.target.value)) }))
                      }
                    />
                  </label>
                  <label className="creation-slider">
                    <span className="field-label">
                      Spread <span className="optional">{Math.round(launcher.spread)}°</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      step={1}
                      value={launcher.spread}
                      onChange={(event) =>
                        updateTrait(index, (t) => ({ ...(t as LauncherTrait), spread: Number(event.target.value) }))
                      }
                    />
                  </label>
                  <label className="creation-slider">
                    <span className="field-label">
                      Cooldown <span className="optional">{(launcher.cooldownMs / 1000).toFixed(2)}s</span>
                    </span>
                    <input
                      type="range"
                      min={150}
                      max={5000}
                      step={50}
                      value={launcher.cooldownMs}
                      onChange={(event) =>
                        updateTrait(index, (t) => ({ ...(t as LauncherTrait), cooldownMs: Number(event.target.value) }))
                      }
                    />
                  </label>
                  <div className="creation-picker-row">
                    <span className="field-label">Projectile</span>
                    <select
                      aria-label="Projectile shape"
                      value={launcher.projectile.shape}
                      onChange={(event) =>
                        updateTrait(index, (t) => ({
                          ...(t as LauncherTrait),
                          projectile: { ...(t as LauncherTrait).projectile, shape: event.target.value },
                        }))
                      }
                    >
                      {PROJECTILE_SHAPES.map((shape) => (
                        <option key={shape} value={shape}>
                          {shape}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="creation-swatches" role="group" aria-label="Projectile color">
                    {PROJECTILE_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`creation-swatch${launcher.projectile.color.toLowerCase() === hex ? ' active' : ''}`}
                        style={{ backgroundColor: hex }}
                        aria-label={`Projectile color ${hex}`}
                        onClick={() =>
                          updateTrait(index, (t) => ({
                            ...(t as LauncherTrait),
                            projectile: { ...(t as LauncherTrait).projectile, color: hex },
                          }))
                        }
                      />
                    ))}
                  </div>
                </div>
              );
            }
            if (trait.type === 'target') {
              const target = trait as TargetTrait;
              return (
                <div key={index} className="creation-tune-block">
                  <div className="creation-picker-row">
                    <span className="field-label">Reaction</span>
                    <select
                      aria-label="Target reaction"
                      value={target.reaction}
                      onChange={(event) =>
                        updateTrait(index, (t) => ({
                          ...(t as TargetTrait),
                          reaction: event.target.value as TargetTrait['reaction'],
                        }))
                      }
                    >
                      {['wobble', 'topple', 'ring', 'burst'].map((reaction) => (
                        <option key={reaction} value={reaction}>
                          {reaction}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="creation-slider">
                    <span className="field-label">
                      Points per hit <span className="optional">{target.score}</span>
                    </span>
                    <input
                      type="range"
                      min={1}
                      max={50}
                      step={1}
                      value={target.score}
                      onChange={(event) =>
                        updateTrait(index, (t) => ({ ...(t as TargetTrait), score: Number(event.target.value) }))
                      }
                    />
                  </label>
                </div>
              );
            }
            if (trait.type === 'instrument') {
              const instrument = trait as InstrumentTrait;
              return (
                <div key={index} className="creation-tune-block">
                  <div className="creation-picker-row">
                    <span className="field-label">Voice</span>
                    <select
                      aria-label="Instrument voice"
                      value={instrument.timbre}
                      onChange={(event) =>
                        updateTrait(index, (t) => ({
                          ...(t as InstrumentTrait),
                          timbre: event.target.value as InstrumentTrait['timbre'],
                        }))
                      }
                    >
                      {['chime', 'bell', 'drum', 'harp', 'horn', 'gong'].map((timbre) => (
                        <option key={timbre} value={timbre}>
                          {timbre}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            }
            if (trait.type === 'toggle') {
              const toggle = trait as ToggleTrait;
              return (
                <div key={index} className="creation-tune-block">
                  <div className="creation-picker-row">
                    <span className="field-label">Glow colour</span>
                    <span className="creation-swatches" role="group" aria-label="Glow color">
                      {PROJECTILE_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          className={`creation-swatch${(toggle.lightColor ?? '#ffd584').toLowerCase() === hex ? ' active' : ''}`}
                          style={{ backgroundColor: hex }}
                          aria-label={`Glow color ${hex}`}
                          onClick={() => updateTrait(index, (t) => ({ ...(t as ToggleTrait), lightColor: hex }))}
                        />
                      ))}
                    </span>
                  </div>
                </div>
              );
            }
            return null;
          })}
          <button
            type="button"
            className="btn btn-primary creation-save-btn"
            disabled={!dirtyTraits || Boolean(busy)}
            onClick={() => void saveTraits()}
          >
            {busy === 'tune' ? 'Saving…' : 'Save tuning'}
          </button>
        </details>
      )}

      <div className="creation-actions">
        <button type="button" className="btn btn-ghost" disabled={Boolean(busy)} onClick={() => void handleRemix()}>
          {busy === 'remix' ? 'Remixing…' : 'Remix'}
        </button>
        {canEdit && (
          <button
            type="button"
            className={`btn ${confirmDelete ? 'btn-danger' : 'btn-ghost'}`}
            disabled={Boolean(busy)}
            onClick={() => void handleDelete()}
            onBlur={() => setConfirmDelete(false)}
          >
            {busy === 'delete' ? 'Taking down…' : confirmDelete ? 'Really take down?' : 'Take down'}
          </button>
        )}
      </div>

      {canEdit && (
        <details className="creation-section creation-edit">
          <summary className="creation-section-title">Move, rename &amp; recolor</summary>
          <div className="creation-edit-row">
            <div className="creation-move-pad" role="group" aria-label="Move creation">
              <button type="button" className="btn btn-ghost creation-move-btn" aria-label="Move left" disabled={Boolean(busy)} onClick={() => void moveBy(-0.6, 0)}>←</button>
              <button type="button" className="btn btn-ghost creation-move-btn" aria-label="Move forward" disabled={Boolean(busy)} onClick={() => void moveBy(0, -0.6)}>↑</button>
              <button type="button" className="btn btn-ghost creation-move-btn" aria-label="Move back" disabled={Boolean(busy)} onClick={() => void moveBy(0, 0.6)}>↓</button>
              <button type="button" className="btn btn-ghost creation-move-btn" aria-label="Move right" disabled={Boolean(busy)} onClick={() => void moveBy(0.6, 0)}>→</button>
            </div>
            <div className="creation-rename-row">
              <input
                type="text"
                maxLength={80}
                value={titleDraft}
                aria-label="Creation title"
                onChange={(event) => setTitleDraft(event.target.value)}
              />
              <button
                type="button"
                className="btn btn-ghost"
                disabled={Boolean(busy) || !titleDraft.trim() || titleDraft.trim() === creation.title}
                onClick={() => void saveTitle()}
              >
                Rename
              </button>
            </div>
          </div>
          <div className="creation-swatches" role="group" aria-label="Accent color">
            {[...new Set([creation.accent, ...ACCENT_SWATCHES])].map((hex) => (
              <button
                key={hex}
                type="button"
                className={`creation-swatch${creation.accent.toLowerCase() === hex.toLowerCase() ? ' active' : ''}`}
                style={{ backgroundColor: hex }}
                aria-label={`Accent color ${hex}`}
                disabled={Boolean(busy)}
                onClick={() => void saveAccent(hex)}
              />
            ))}
          </div>
          <p className="creation-frame-hint">
            Position: {creation.anchor.freeCoords ? `world (${creation.anchor.offsetX}, ${creation.anchor.offsetY ?? 0}, ${creation.anchor.offsetZ})` : `${placeName}, offset (${creation.anchor.offsetX}, ${creation.anchor.offsetZ})`}.
          </p>
        </details>
      )}

      {!canEdit && (
        <p className="creation-frame-hint">
          Only its maker, PopPop, or the clearing’s caretaker can move or retune it. Remix makes your own playable copy.
        </p>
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const moreBelow = useMoreBelow(scrollRef, snapshot.creature?.name);
  useEffect(() => {
    buttonRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismissRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const creature = snapshot.creature;
  const biome = snapshot.biome ? BIOMES[snapshot.biome] : null;
  const stageLabel = snapshot.growth?.stageLabel;
  const ageMs = creature ? Date.now() - Date.parse(creature.createdAt) : 0;
  const kicker = !creature
    ? 'a small world with a life of its own'
    : !(ageMs >= 86_400_000)
      ? 'just hatched in the clearing'
      : stageLabel
        ? `${stageLabel.toLowerCase()} of the clearing`
        : 'resident of the clearing';
  return (
    <div className="intro-backdrop" role="dialog" aria-modal="true" aria-labelledby="intro-title">
      <div className="intro-card">
        <button type="button" className="intro-close" onClick={onDismiss} aria-label="Close intro">
          ×
        </button>
        <div className={`intro-scroll scroll-fade${moreBelow ? ' more-below' : ''}`} ref={scrollRef}>
        <div className="intro-mark" aria-hidden="true">
          <LeafMark width={30} height={30} />
        </div>
        {creature && (
          <div className="creature-swatches centered" aria-hidden="true">
            {creature.palette.slice(0, 3).map((hex, i) => (
              <span key={i} className="swatch lg" style={{ backgroundColor: hex }} />
            ))}
          </div>
        )}
        <p className="kicker">{kicker}</p>
        <h2 id="intro-title" className="intro-title">
          {creature ? `Meet ${creature.name}` : 'PopPop'}
        </h2>
        <p className="intro-copy">
          {creature
            ? `A ${creature.species}${biome ? ` waking inside ${biome.label}` : ''}.`
            : 'In this clearing lives a small creature with a life of its own.'}
        </p>
        {creature && (
          <>
            <div className="trait-row centered">
              {creature.traits.map((t) => (
                <span key={t} className="trait-chip">
                  {t}
                </span>
              ))}
            </div>
            <blockquote className="intro-birth-quote">{creature.birthNote}</blockquote>
            {snapshot.lastThought && (
              <p className="intro-first-thought">
                First thought: “{snapshot.lastThought.body}”
              </p>
            )}
          </>
        )}
        <div className="intro-points">
          <span>
            <EyeIcon width={18} height={18} /> watch it live
          </span>
          <span>
            <NoteIcon width={18} height={18} /> leave a note
          </span>
          <span>
            <BenchIcon width={18} height={18} /> sit at the tea bench
          </span>
        </div>
        </div>
        <button ref={buttonRef} type="button" className="btn btn-primary intro-btn" onClick={onDismiss}>
          {creature ? `Say hello to ${creature.name}` : 'Step into the clearing'}
        </button>
      </div>
    </div>
  );
}

export function Toast({ message, raised = false }: { message: string; raised?: boolean }) {
  return (
    <div className={`toast${raised ? ' toast-raised' : ''}`} role="status">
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
  const inputRef = useRef<HTMLInputElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const turnsUsed = Math.floor(session.turns.length / 2);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' });
  }, [session.turns.length]);

  useEffect(() => {
    if (!sending && session.status === 'active') {
      inputRef.current?.focus();
    }
  }, [sending, session.status]);

  const submitMessage = async () => {
    const trimmed = body.trim();
    if (sending || !trimmed || session.status === 'ended') return;
    setSending(true);
    setError(null);
    try {
      const res = await sendBenchMessage(session.id, trimmed, slug);
      setBody('');
      onUpdate(res.session);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The bench fell quiet.');
    } finally {
      setSending(false);
    }
  };

  const send = (event: FormEvent) => {
    event.preventDefault();
    void submitMessage();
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

      <div className="bench-thread" ref={threadRef}>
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
              ref={inputRef}
              type="text"
              value={body}
              onChange={(e) => setBody(e.target.value.slice(0, 240))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void submitMessage();
                }
              }}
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

export function CreatureProfileModal({
  snapshot,
  follow,
  onToggleFollow,
  onSitAtBench,
  onLeaveNote,
  onRingChime,
  onClose,
}: {
  snapshot: WorldSnapshot;
  follow: boolean;
  onToggleFollow: () => void;
  onSitAtBench: () => void;
  onLeaveNote: () => void;
  onRingChime: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const creature = snapshot.creature;
  if (!creature) return null;
  const biome = snapshot.biome ? BIOMES[snapshot.biome] : null;
  const favPlace = PLACES[creature.favoritePlace]?.name ?? creature.favoritePlace;
  const growth = snapshot.growth;

  return (
    <Modal onClose={onClose} labelledBy={titleId}>
      <div className="creature-modal-head">
        <div className="creature-swatches" aria-hidden="true">
          {creature.palette.slice(0, 3).map((hex, i) => (
            <span key={i} className="swatch lg" style={{ backgroundColor: hex }} />
          ))}
        </div>
        <div>
          <p className="kicker">
            the {creature.species}
            {biome ? ` · ${biome.label}` : ''}
          </p>
          <h2 id={titleId} className="modal-title">
            {creature.name}
          </h2>
        </div>
      </div>

      <p className="creature-modal-state">
        <strong>{snapshot.mood ? `Feeling ${snapshot.mood}` : 'Settling in'}</strong>
        {snapshot.act ? ` · ${snapshot.act.label}` : ''}
        {growth ? ` · Level ${growth.level} ${growth.stageLabel}` : ''}
        {snapshot.evolution ? ` · ${snapshot.evolution.label}` : ''}
      </p>

      <div className="trait-row">
        {creature.traits.map((trait) => (
          <span key={trait} className="trait-chip">
            {trait}
          </span>
        ))}
      </div>

      <dl className="creature-facts">
        <div>
          <dt>Favorite spot</dt>
          <dd>{favPlace}</dd>
        </div>
        <div>
          <dt>Longing</dt>
          <dd>{creature.longing}</dd>
        </div>
        <div>
          <dt>Quiet fear</dt>
          <dd>{creature.fear}</dd>
        </div>
        {creature.outfit && (
          <div>
            <dt>Wearing</dt>
            <dd>
              {creature.outfit.name}
              {creature.outfit.designedBy ? ` (designed by ${creature.outfit.designedBy})` : ''}
            </dd>
          </div>
        )}
      </dl>

      {snapshot.abilities && snapshot.abilities.length > 0 && (
        <div className="creature-skills-mini">
          {snapshot.abilities.map((a) => (
            <span key={a.id} className="skill-pill" title={a.description}>
              ✦ {a.name}
            </span>
          ))}
        </div>
      )}

      {snapshot.selfStory && (
        <div className="creature-story-box">
          <span className="kicker">Who it is becoming</span>
          <p>{snapshot.selfStory}</p>
        </div>
      )}

      {growth && (
        <div className="creature-skills-mini">
          {growth.skills.map((s) => (
            <span key={s.id} className="skill-pill">
              {s.label} Lv{s.level}
            </span>
          ))}
        </div>
      )}

      <div className="creature-modal-actions">
        {snapshot.benchPolicy !== 'off' && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onClose();
              onSitAtBench();
            }}
          >
            Sit at bench
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            onClose();
            onLeaveNote();
          }}
        >
          Leave a note
        </button>
        <button type="button" className="btn btn-ghost" onClick={onRingChime}>
          Ring chime
        </button>
        <button type="button" className="btn btn-ghost" onClick={onToggleFollow}>
          {follow ? 'Stop following' : 'Follow camera'}
        </button>
      </div>
    </Modal>
  );
}

export { OFFERINGS_LIST };
