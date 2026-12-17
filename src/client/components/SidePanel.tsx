import { useEffect, useRef, useState } from 'react';
import type { LibraryEntry, ReactionCounts, WorldSnapshot } from '../../shared/types';
import { OFFERINGS, PLACES, PROJECT_KINDS, REACTION_KINDS, REACTION_META, type ReactionKind } from '../../shared/catalog';
import { capitalize, formatAge, formatDateTime, formatRelative } from '../lib/format';
import { navigate } from '../lib/router';
import { CloseIcon } from './Icons';
import { describeSky, moonPhaseName } from '../../shared/world-clock';
import { readSightings } from '../lib/sightings';
import { HOME_SPOT_META, HOME_SPOTS } from '../../shared/home';
import { PART_META, PATCH_ANCHOR, PATCH_IDS, PATCH_META, type PartKind, type PatchId } from '../../shared/watershed';
import { describePetInterest, describePetStage } from '../../shared/pet';
import { GOOD_META, MARKET_GOODS } from '../../shared/residents';
import type { DreamScene } from '../../shared/dreams';
import { describeSkyStage } from '../../shared/other-skies';
import { LAW_META } from '../../shared/world-laws';
import { useWorldSky } from '../lib/world-sky';
import { computeMoodArc } from '../../shared/needs';
import { composeClearingDialogue } from '../../shared/dialogues';
import { getLibrary } from '../lib/api';
import { useMoreBelow } from '../lib/scroll-fade';

export type PanelTab = 'mind' | 'journal' | 'projects' | 'artifacts' | 'atelier' | 'world' | 'eyes' | 'visitors' | 'neighbors';

interface SidePanelProps {
  snapshot: WorldSnapshot;
  slug?: string;
  activeTab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  open: boolean;
  onClose: () => void;
  onOpenNote: (id: number) => void;
  onOpenOffering: (id: number) => void;
  onOpenArtifact: (id: number) => void;
  onOpenCreation: (id: number) => void;
  onToggleReaction?: (targetKind: 'artifact' | 'journal' | 'creation', targetId: number, kind: ReactionKind) => void;
  onIntroduceNeighbor?: (handle: string) => Promise<void>;
  onToggleBlockNeighbor?: (handle: string, blocked: boolean) => Promise<void>;
  onSendPostcard?: (handle: string, message: string) => Promise<void>;
  onStartVisit?: (handle: string) => Promise<void>;
  onFocusPoint?: (x: number, y: number, z: number) => void;
  onEnterDream?: (dream: DreamScene) => void;
}

function ReactionBar({
  snapshot,
  targetKind,
  targetId,
  onToggle,
}: {
  snapshot: WorldSnapshot;
  targetKind: 'artifact' | 'journal' | 'creation';
  targetId: number;
  onToggle?: (targetKind: 'artifact' | 'journal' | 'creation', targetId: number, kind: ReactionKind) => void;
}) {
  if (!onToggle) return null;
  const counts: ReactionCounts | undefined = snapshot.reactions?.[`${targetKind}:${targetId}`];
  return (
    <div className="reaction-bar" role="group" aria-label="Quiet reactions">
      {REACTION_KINDS.map((kind) => {
        const count = counts?.[kind] ?? 0;
        const meta = REACTION_META[kind];
        return (
          <button
            key={kind}
            type="button"
            className={`reaction-pill${count > 0 ? ' has-count' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(targetKind, targetId, kind);
            }}
            title={meta.label}
          >
            <span aria-hidden="true">{meta.glyph}</span>
            <span>{meta.label}</span>
            {count > 0 && <span className="reaction-count">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

const TABS: { id: PanelTab; label: string }[] = [
  { id: 'mind', label: 'Mind' },
  { id: 'journal', label: 'Journal' },
  { id: 'projects', label: 'Projects' },
  { id: 'artifacts', label: 'Artifacts' },
  { id: 'atelier', label: 'Atelier' },
  { id: 'world', label: 'World' },
  { id: 'eyes', label: 'Eyes' },
  { id: 'visitors', label: 'Visitors' },
  { id: 'neighbors', label: 'Neighbors' },
];

function Empty({ children }: { children: string }) {
  return <p className="empty-note">{children}</p>;
}

function safeExternalUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function GrowthMini({ snapshot }: { snapshot: WorldSnapshot }) {
  const growth = snapshot.growth;
  if (!growth) return null;
  const atCap = growth.nextLevelXp === null;
  const pct = atCap
    ? 100
    : Math.min(100, Math.max(0, (growth.xpIntoLevel / Math.max(1, growth.xpForLevelSpan)) * 100));
  const toNext = atCap ? 0 : Math.max(0, (growth.nextLevelXp ?? 0) - growth.xp);
  return (
    <section className="panel-section growth-section">
      <div className="growth-head">
        <h2 className="eyebrow">Growing up</h2>
        <span className="stage-pill">{growth.stageLabel}</span>
      </div>
      <p className="growth-level">
        <strong>Level {growth.level}</strong>
        <span>
          {atCap ? ` — the top of the road (Level ${growth.levelCap})` : ` · ${toNext} xp to Level ${growth.level + 1}`}
        </span>
      </p>
      <div
        className="progress-track"
        role="progressbar"
        aria-label={`Progress to Level ${Math.min(growth.levelCap, growth.level + 1)}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <i style={{ width: `${pct}%` }} />
      </div>
      <p className="growth-meta">
        {formatAge(growth.createdAt)} · {growth.xp} xp
        {growth.nextStageLabel && growth.nextStageLevel !== null
          ? ` · ${growth.nextStageLabel} at Level ${growth.nextStageLevel}`
          : ' · fully grown'}
      </p>
      <ul className="skill-grid">
        {growth.skills.map((skill) => (
          <li key={skill.id}>
            <span>{skill.label}</span>
            <span className="skill-level">Lv {skill.level}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LibrarySection({ slug, active }: { slug?: string; active: boolean }) {
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setEntries(null);
    setError(null);
  }, [slug]);

  useEffect(() => {
    if (!active || entries !== null) return;
    let cancelled = false;
    getLibrary(slug)
      .then((list) => {
        if (!cancelled) setEntries(list);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load the library.');
      });
    return () => {
      cancelled = true;
    };
  }, [active, entries, slug, attempt]);

  return (
    <section className="panel-section">
      <h2 className="eyebrow">Readings &amp; notes</h2>
      {error ? (
        <div className="library-error">
          <Empty>{error}</Empty>
          <button type="button" className="btn btn-paper" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : entries === null ? (
        <Empty>Opening its reading notes…</Empty>
      ) : entries.length === 0 ? (
        <Empty>Its library is empty for now. Ask it something later.</Empty>
      ) : (
        <ul className="library-list">
          {entries.map((entry) => {
            const safeUrl = safeExternalUrl(entry.url);
            return (
              <li key={entry.id} className="library-item">
                <div className="library-meta">
                  <span className="library-kind">{entry.kind}</span>
                  <span>{formatRelative(entry.createdAt)}</span>
                </div>
                <h3>
                  {safeUrl ? (
                    <a href={safeUrl} target="_blank" rel="noreferrer noopener">
                      {entry.title}
                    </a>
                  ) : (
                    entry.title
                  )}
                </h3>
                <p>{entry.summary}</p>
                {entry.query && <span className="library-query">searched: {entry.query}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function MindTab({ snapshot, slug, active }: { snapshot: WorldSnapshot; slug?: string; active: boolean }) {
  const latest = snapshot.lastThought ?? snapshot.thoughts[0] ?? null;
  const stream = snapshot.thoughts.filter((thought) => thought.id !== latest?.id);
  return (
    <div className="tab-content">
      {latest ? (
        <figure className="latest-thought">
          <span className="quote-mark" aria-hidden="true">
            “
          </span>
          <blockquote>{latest.body}</blockquote>
          <figcaption>{formatRelative(latest.createdAt)}</figcaption>
        </figure>
      ) : (
        <Empty>It has not thought anything yet.</Empty>
      )}

      {snapshot.mood && (
        <div className="mood-row">
          <span className="eyebrow">mood</span>
          <span className="mood-pill">{capitalize(snapshot.mood)}</span>
          {snapshot.evolution && (
            <span className="epoch-pill" title={snapshot.evolution.summary}>
              {snapshot.evolution.label}
            </span>
          )}
        </div>
      )}

      <GrowthMini snapshot={snapshot} />

      {(snapshot.creature?.outfit || (snapshot.abilities?.length ?? 0) > 0 || (snapshot.wardrobe?.length ?? 0) > 0) && (
        <section className="panel-section">
          <h2 className="eyebrow">Form &amp; Attire</h2>
          {snapshot.creature?.outfit && (
            <div className="outfit-badge-card">
              <strong>{snapshot.creature.outfit.name}</strong>
              {snapshot.creature.outfit.description && <p>{snapshot.creature.outfit.description}</p>}
              {snapshot.creature.outfit.designedBy && (
                <span className="creation-meta">Tailored by {snapshot.creature.outfit.designedBy}</span>
              )}
            </div>
          )}
          {snapshot.abilities && snapshot.abilities.length > 0 && (
            <div className="creature-skills-mini">
              {snapshot.abilities.map((a) => (
                <span key={a.id} className="skill-pill" title={a.description}>
                  ✦ {a.name}
                </span>
              ))}
            </div>
          )}
          {snapshot.wardrobe && snapshot.wardrobe.filter((w) => w.fromHandle).length > 0 && (
            <ul className="wardrobe-gift-list">
              {snapshot.wardrobe
                .filter((w) => w.fromHandle)
                .slice(0, 6)
                .map((w) => (
                  <li key={w.id} className="creation-meta">
                    “{w.outfit.name}” from {w.fromName}
                  </li>
                ))}
            </ul>
          )}
        </section>
      )}

      {snapshot.memoryStats && (
        <section className="panel-section">
          <h2 className="eyebrow">Living memory</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div className="mood-arc-card" style={{ marginBottom: 0 }}>
              <div className="mood-arc-head">
                <span>Echoes (short)</span>
                <strong>{snapshot.memoryStats.shortCount}/{snapshot.memoryStats.shortCap}</strong>
              </div>
              <div className="needs-track">
                <div
                  className="needs-fill"
                  style={{
                    width: `${Math.min(100, Math.round((snapshot.memoryStats.shortCount / Math.max(1, snapshot.memoryStats.shortCap)) * 100))}%`,
                    background: '#8f6bd9',
                  }}
                />
              </div>
            </div>
            <div className="mood-arc-card" style={{ marginBottom: 0 }}>
              <div className="mood-arc-head">
                <span>Roots (long)</span>
                <strong>{snapshot.memoryStats.longCount}/{snapshot.memoryStats.longCap}</strong>
              </div>
              <div className="needs-track">
                <div
                  className="needs-fill"
                  style={{
                    width: `${Math.min(100, Math.round((snapshot.memoryStats.longCount / Math.max(1, snapshot.memoryStats.longCap)) * 100))}%`,
                    background: '#4f7c54',
                  }}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {stream.length > 0 && (
        <section className="panel-section">
          <h2 className="eyebrow">A running stream</h2>
          <ol className="thought-stream">
            {stream.slice(0, 14).map((thought) => (
              <li key={thought.id}>
                <p>{thought.body}</p>
                <time dateTime={thought.createdAt}>{formatRelative(thought.createdAt)}</time>
              </li>
            ))}
          </ol>
        </section>
      )}

      {snapshot.selfStory && (
        <section className="panel-section">
          <h2 className="eyebrow">Who it is becoming</h2>
          <p className="prose-block">{snapshot.selfStory}</p>
        </section>
      )}

      {snapshot.beliefs.length > 0 && (
        <section className="panel-section">
          <h2 className="eyebrow">What it believes</h2>
          <ul className="belief-list">
            {snapshot.beliefs.map((belief) => (
              <li key={belief.id}>
                <p>{belief.text}</p>
                <span className="belief-meter" aria-hidden="true">
                  <i style={{ width: `${Math.round(belief.confidence * 100)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <LibrarySection key={slug ?? 'home'} slug={slug} active={active} />
    </div>
  );
}

function JournalTab({
  snapshot,
  onToggleReaction,
}: {
  snapshot: WorldSnapshot;
  onToggleReaction?: (targetKind: 'artifact' | 'journal' | 'creation', targetId: number, kind: ReactionKind) => void;
}) {
  const arc = computeMoodArc(snapshot);
  const dialogue = composeClearingDialogue(snapshot);
  const arcPath = arc.points
    .map((v, i) => {
      const x = (i / Math.max(1, arc.points.length - 1)) * 260;
      const y = 26 - v * 22;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="tab-content">
      <div className="mood-arc-card" aria-label="Mood arc">
        <div className="mood-arc-head">
          <span>Mood Arc</span>
          <strong>{arc.label}</strong>
        </div>
        <svg viewBox="0 0 260 30" width="100%" height="30" preserveAspectRatio="none" aria-hidden="true">
          <path d={arcPath} fill="none" stroke="#4f7c54" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>

      {dialogue && (
        <article className="dialogue-card">
          <header>
            <strong>{dialogue.title}</strong>
            <span className="dialogue-badge">Talked</span>
          </header>
          <p className="dialogue-place">{dialogue.place}</p>
          <div className="dialogue-turns">
            {dialogue.turns.map((t, idx) => (
              <p key={idx} className={t.isPrimary ? 'turn primary' : 'turn partner'}>
                <strong>{t.speaker}:</strong> {t.line}
              </p>
            ))}
          </div>
        </article>
      )}

      {snapshot.journal.length === 0 ? (
        <Empty>Nothing written yet. It will find a page when it has something to say.</Empty>
      ) : (
        <>
          <p className="tab-intro">Written in its own hand, when it had a moment.</p>
          {snapshot.journal.map((entry) => (
            <article className="journal-entry" key={entry.id}>
              <header>
                <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
                {entry.mood && <span className="mood-pill small">{capitalize(entry.mood)}</span>}
              </header>
              <h3>{entry.title}</h3>
              <p>{entry.body}</p>
              <ReactionBar snapshot={snapshot} targetKind="journal" targetId={entry.id} onToggle={onToggleReaction} />
            </article>
          ))}
        </>
      )}
    </div>
  );
}

function ProjectsTab({ snapshot }: { snapshot: WorldSnapshot }) {
  const active = snapshot.projects.filter((project) => project.status === 'active');
  const completed = snapshot.projects.filter((project) => project.status === 'completed');
  const abandoned = snapshot.projects.filter((project) => project.status === 'abandoned');
  return (
    <div className="tab-content">
      {active.length === 0 && completed.length === 0 && abandoned.length === 0 && (
        <Empty>No projects yet. It will think of something.</Empty>
      )}
      {active.length > 0 && (
        <section className="panel-section first">
          <h2 className="eyebrow">In progress</h2>
          {active.map((project) => {
            const currentStage = project.stages[project.currentStage] ?? project.stages[project.currentStage - 1];
            const pct = Math.round((project.currentStage / Math.max(1, project.stages.length)) * 100);
            return (
              <article className="project-card" key={project.id}>
                <header>
                  <span className="project-kind">{PROJECT_KINDS[project.kind]?.label ?? project.kind}</span>
                  <span className="project-count">
                    {project.currentStage}/{project.stages.length}
                  </span>
                </header>
                <h3>{project.title}</h3>
                <p className="project-intention">{project.intention}</p>
                <div className="progress-track" aria-hidden="true">
                  <i style={{ width: `${pct}%` }} />
                </div>
                <ol className="stage-list">
                  {project.stages.map((stage, index) => (
                    <li
                      key={`${project.id}-${index}`}
                      className={
                        index < project.currentStage ? 'done' : index === project.currentStage ? 'current' : 'todo'
                      }
                    >
                      <span className="stage-dot" aria-hidden="true" />
                      <span>{stage}</span>
                    </li>
                  ))}
                </ol>
                {currentStage && (
                  <p className="project-next">
                    <span className="eyebrow">next</span> {currentStage}
                  </p>
                )}
              </article>
            );
          })}
        </section>
      )}
      {completed.length > 0 && (
        <section className="panel-section">
          <h2 className="eyebrow">Finished</h2>
          {completed.map((project) => (
            <article className="project-card completed" key={project.id}>
              <header>
                <span className="project-kind">{PROJECT_KINDS[project.kind]?.label ?? project.kind}</span>
                <span className="project-done">complete</span>
              </header>
              <h3>{project.title}</h3>
              <p className="project-intention">{project.intention}</p>
            </article>
          ))}
        </section>
      )}
      {abandoned.length > 0 && (
        <section className="panel-section">
          <h2 className="eyebrow">Set aside</h2>
          {abandoned.map((project) => (
            <article className="project-card abandoned" key={project.id}>
              <header>
                <span className="project-kind">{PROJECT_KINDS[project.kind]?.label ?? project.kind}</span>
                <span>unfinished</span>
              </header>
              <h3>{project.title}</h3>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

function ArtifactsTab({
  snapshot,
  onOpenArtifact,
  onToggleReaction,
}: {
  snapshot: WorldSnapshot;
  onOpenArtifact: (id: number) => void;
  onToggleReaction?: (targetKind: 'artifact' | 'journal' | 'creation', targetId: number, kind: ReactionKind) => void;
}) {
  if (snapshot.artifacts.length === 0) {
    return (
      <div className="tab-content">
        <Empty>No paintings yet. It only just found the easel.</Empty>
      </div>
    );
  }
  return (
    <div className="tab-content">
      <p className="tab-intro">Things it made when the light was right.</p>
      <div className="artifact-grid">
        {snapshot.artifacts.map((artifact) => (
          <div className="artifact-card-wrap" key={artifact.id}>
            <button
              type="button"
              className="artifact-card"
              onClick={() => onOpenArtifact(artifact.id)}
              aria-label={`Open painting: ${artifact.title}`}
            >
              <img src={artifact.imageUrl} alt={artifact.title} />
              <span className="artifact-meta">
                <span className="artifact-title">{artifact.title}</span>
                <span className="artifact-date">{formatRelative(artifact.createdAt)}</span>
              </span>
            </button>
            <ReactionBar snapshot={snapshot} targetKind="artifact" targetId={artifact.id} onToggle={onToggleReaction} />
          </div>
        ))}
      </div>
    </div>
  );
}

function VisitorsTab({
  snapshot,
  onOpenNote,
  onOpenOffering,
}: {
  snapshot: WorldSnapshot;
  onOpenNote: (id: number) => void;
  onOpenOffering: (id: number) => void;
}) {
  const notes = [...snapshot.notes].reverse();
  const offerings = [...snapshot.offerings].reverse();
  const replyCount = (noteId: number | null, offeringId: number | null) =>
    snapshot.responses.filter((response) =>
      noteId !== null ? response.noteId === noteId : response.offeringId === offeringId,
    ).length;

  return (
    <div className="tab-content">
      <p className="tab-intro">It reads these the next time it wakes.</p>
      <section className="panel-section first">
        <h2 className="eyebrow">Notes on the post</h2>
        {notes.length === 0 ? (
          <Empty>No notes yet. Be the first to pin one.</Empty>
        ) : (
          <ul className="visitor-list">
            {notes.map((note) => {
              const replies = replyCount(note.id, null);
              return (
                <li key={`note-${note.id}`}>
                  <button
                    type="button"
                    className="visitor-item"
                    onClick={() => onOpenNote(note.id)}
                    aria-label={`Read note from ${note.visitorName ?? 'a visitor'}`}
                  >
                    <span className="visitor-avatar" aria-hidden="true">
                      {(note.visitorName ?? '?').slice(0, 1).toUpperCase() || '?'}
                    </span>
                    <span className="visitor-copy">
                      <span className="visitor-meta">
                        <span>{note.visitorName ?? 'a visitor'}</span>
                        <time dateTime={note.createdAt}>{formatRelative(note.createdAt)}</time>
                      </span>
                      <span className="visitor-text">{note.body}</span>
                      {replies > 0 && <span className="reply-badge">{replies === 1 ? 'a reply' : `${replies} replies`}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="panel-section">
        <h2 className="eyebrow">On the offering stone</h2>
        {offerings.length === 0 ? (
          <Empty>Nothing on the stone yet.</Empty>
        ) : (
          <ul className="visitor-list">
            {offerings.map((offering) => {
              const def = OFFERINGS[offering.item];
              const replies = replyCount(null, offering.id);
              return (
                <li key={`offering-${offering.id}`}>
                  <button
                    type="button"
                    className="visitor-item"
                    onClick={() => onOpenOffering(offering.id)}
                    aria-label={`Read about the ${def?.label ?? offering.item} from ${offering.visitorName ?? 'a visitor'}`}
                  >
                    <span className="visitor-avatar offering" aria-hidden="true">
                      {def?.emoji ?? '🎁'}
                    </span>
                    <span className="visitor-copy">
                      <span className="visitor-meta">
                        <span>
                          {def?.label ?? offering.item}
                          <span className="muted"> · from {offering.visitorName ?? 'a visitor'}</span>
                        </span>
                        <time dateTime={offering.createdAt}>{formatRelative(offering.createdAt)}</time>
                      </span>
                      {offering.body && <span className="visitor-text">{offering.body}</span>}
                      {replies > 0 && <span className="reply-badge">{replies === 1 ? 'a reply' : `${replies} replies`}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function CodeStream({ code, status }: { code: string; status: string }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (status === 'writing' || status === 'thinking') {
      const el = ref.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [code, status]);
  if (!code) {
    return (
      <div className="studio-code-empty">
        <span className="studio-caret">▍</span> waiting for the first line…
      </div>
    );
  }
  return (
    <pre ref={ref} className="studio-code" aria-label="Live code from the atelier">
      <code>{code}</code>
    </pre>
  );
}

function AtelierTab({
  snapshot,
  onOpenCreation,
  active,
}: {
  snapshot: WorldSnapshot;
  onOpenCreation: (id: number) => void;
  active: boolean;
}) {
  const creatureName = snapshot.creature?.name ?? 'the creature';
  const ownerName = snapshot.ownerName || 'the caretaker';
  const session = snapshot.liveAtelier;
  const statusLabel: Record<string, string> = {
    queued: 'queued',
    thinking: 'thinking',
    writing: 'writing',
    validating: 'checking',
    done: 'finished',
    error: 'something went wrong',
  };
  const kindLabel = (kind: string) => (kind === 'web' ? 'web window' : '3D object');
  return (
    <div className="tab-content">
      {session && (
        <section className="panel-section first">
          <div className="studio-head">
            <h2 className="eyebrow">In the studio</h2>
            <span className={`studio-status ${session.status}`}>{statusLabel[session.status] ?? session.status}</span>
          </div>
          <div className="studio-card">
            <div className="studio-title-row">
              <h3>{session.title}</h3>
              <span className="creation-kind">{kindLabel(session.kind)}</span>
            </div>
            {session.message && <p className="studio-message">{session.message}</p>}
            <CodeStream code={session.code} status={session.status} />
          </div>
        </section>
      )}

      <section className="panel-section first">
        <h2 className="eyebrow">Things it has made</h2>
        {snapshot.creations.length === 0 ? (
          <Empty>{`Nothing yet. When ${creatureName} has an idea, the atelier will make it real.`}</Empty>
        ) : (
          <div className="creation-list">
            {snapshot.creations.map((creation) => (
              <button
                type="button"
                key={creation.id}
                className="creation-card"
                onClick={() => onOpenCreation(creation.id)}
                aria-label={`Open creation: ${creation.title}`}
              >
                <span className="creation-top">
                  <span className="creation-kind">{kindLabel(creation.kind)}</span>
                  <span className="creation-meta">
                    v{creation.version} ·{' '}
                    {creation.anchor.freeCoords
                      ? `(${Math.round(creation.anchor.offsetX)}, ${Math.round(creation.anchor.offsetY ?? 0)}, ${Math.round(creation.anchor.offsetZ)})`
                      : PLACES[creation.anchor.place]?.name ?? creation.anchor.place}
                  </span>
                </span>
                <span className="creation-title">{creation.title}</span>
                <span className="creation-description">{creation.description}</span>
                <span className="creation-open">{creation.kind === 'web' ? 'Open the window' : 'Visit it in the world'}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {(snapshot.proposalsEnabled || snapshot.proposals.length > 0) && (
        <section className="panel-section">
          <h2 className="eyebrow">Proposed core changes</h2>
          {snapshot.proposals.length === 0 ? (
            <Empty>{`No proposals yet. Core changes are drafted in a sandbox, tested, and left for ${ownerName} to approve.`}</Empty>
          ) : (
            <div className="proposal-list">
              {snapshot.proposals.map((proposal) => {
                const statusText: Record<string, string> = {
                  drafting: 'drafting',
                  testing: 'testing in the sandbox',
                  ready: `waiting for ${ownerName}`,
                  tests_failed: 'tests failed',
                  error: 'could not be built',
                  approved: 'approved',
                  rejected: 'set aside',
                  applied: 'deployed',
                };
                return (
                  <article key={proposal.id} className="proposal-card">
                    <div className="proposal-top">
                      <span className={`proposal-status ${proposal.status}`}>{statusText[proposal.status] ?? proposal.status}</span>
                      <span className="proposal-file">{proposal.filePath || 'undecided'}</span>
                    </div>
                    <h3>{proposal.title}</h3>
                    <p>{proposal.summary}</p>
                    {proposal.status === 'ready' && proposal.testStatus === 'passed' && (
                      <p className="proposal-note">
                        Typecheck and all tests passed in the isolated sandbox. It is not live yet; {ownerName} can approve the deploy.
                      </p>
                    )}
                    {proposal.status === 'testing' && (
                      <p className="proposal-note">The isolated sandbox is running typecheck and the test suite. Nothing has changed in the live world.</p>
                    )}
                    {proposal.diff && (
                      <details className="proposal-details">
                        <summary>See the proposed change</summary>
                        <pre className="proposal-diff">{proposal.diff}</pre>
                        <a className="proposal-download" href={`${snapshot.apiBase ?? '/api'}/proposals/${proposal.id}/file`} download>
                          Download the complete proposed file
                        </a>
                        {proposal.testOutput && (
                          <>
                            <h4>Test output</h4>
                            <pre className="proposal-tests">{proposal.testOutput}</pre>
                          </>
                        )}
                      </details>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

    </div>
  );
}

function EyesTab({ snapshot }: { snapshot: WorldSnapshot }) {
  const creatureName = snapshot.creature?.name ?? 'the creature';
  return (
    <div className="tab-content">
      <section className="panel-section first">
        <div className="studio-head">
          <h2 className="eyebrow">Through its eyes</h2>
          {snapshot.gaze[0] && <span className="studio-status done">{formatRelative(snapshot.gaze[0].createdAt)}</span>}
        </div>
        <p className="eyes-intro">
          {`Real screenshots of the clearing, taken by a headless browser so ${creatureName} can look around and let what it sees become thoughts, memories, and things to make.`}
        </p>
        {snapshot.gaze.length === 0 ? (
          <Empty>Its eyes are closed for now. The first view arrives shortly after it wakes.</Empty>
        ) : (
          <div className="eyes-list">
            {snapshot.gaze.map((frame) => (
              <figure key={frame.id} className="eye-shot">
                <img
                  src={frame.imageUrl}
                  alt={frame.caption}
                  loading="lazy"
                  width={1280}
                  height={800}
                />
                <figcaption>
                  <span className="eye-angle">{frame.angle}</span>
                  <span>{frame.caption}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function NeighborsTab({
  snapshot,
  onIntroduceNeighbor,
  onToggleBlockNeighbor,
  onSendPostcard,
  onStartVisit,
}: {
  snapshot: WorldSnapshot;
  onIntroduceNeighbor?: (handle: string) => Promise<void>;
  onToggleBlockNeighbor?: (handle: string, blocked: boolean) => Promise<void>;
  onSendPostcard?: (handle: string, message: string) => Promise<void>;
  onStartVisit?: (handle: string) => Promise<void>;
}) {
  const [introHandle, setIntroHandle] = useState('');
  const [postcardTarget, setPostcardTarget] = useState<string | null>(null);
  const [postcardMsg, setPostcardMsg] = useState('');
  const [busyHandle, setBusyHandle] = useState<string | null>(null);

  const neighbors = snapshot.neighbors ?? [];
  const postcards = snapshot.postcards ?? [];
  const recentVisits = snapshot.recentVisits ?? [];
  const activeVisit = snapshot.activeVisit ?? null;

  const handleIntroduce = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onIntroduceNeighbor || !introHandle.trim()) return;
    setBusyHandle('intro');
    try {
      await onIntroduceNeighbor(introHandle.trim());
      setIntroHandle('');
    } finally {
      setBusyHandle(null);
    }
  };

  const handlePostcard = async (e: React.FormEvent, handle: string) => {
    e.preventDefault();
    if (!onSendPostcard || !postcardMsg.trim()) return;
    setBusyHandle(handle);
    try {
      await onSendPostcard(handle, postcardMsg.trim());
      setPostcardMsg('');
      setPostcardTarget(null);
    } finally {
      setBusyHandle(null);
    }
  };

  return (
    <div className="tab-content">
      <section className="panel-section first">
        <div className="studio-head">
          <h2 className="eyebrow">Across The Waystone</h2>
          {snapshot.handle && <span className="handle-badge">@{snapshot.handle}</span>}
        </div>
        {activeVisit && (
          <div className="visit-live-card">
            <p className="visit-live-title">
              {activeVisit.direction === 'inbound'
                ? `${activeVisit.peerName} stepped through The Waystone`
                : `Visiting ${activeVisit.peerName} across The Waystone`}
            </p>
            <div className="visit-thread">
              {activeVisit.turns.map((turn, idx) => (
                <div key={idx} className={`visit-turn ${turn.speaker}`}>
                  <span className="bench-speaker">{turn.name}</span>
                  <p>{turn.text}</p>
                </div>
              ))}
            </div>
          </div>
        )}
        {snapshot.isOwner && onIntroduceNeighbor && (
          <form className="intro-neighbor-form" onSubmit={handleIntroduce}>
            <input
              type="text"
              placeholder="Introduce @slug or slug@domain"
              value={introHandle}
              onChange={(e) => setIntroHandle(e.target.value)}
              maxLength={160}
            />
            <button type="submit" className="btn btn-primary" disabled={busyHandle === 'intro' || !introHandle.trim()}>
              Introduce
            </button>
          </form>
        )}
        {snapshot.deploymentMode === 'multi' && (
          <div className="neighbors-friends-bar">
            <button type="button" className="btn-inline" onClick={() => navigate('/friends')}>
              Invite a friend / Friends list →
            </button>
          </div>
        )}
      </section>

      <section className="panel-section">
        <h2 className="eyebrow">Neighbors ({neighbors.length})</h2>
        {neighbors.length === 0 ? (
          <Empty>No neighboring PopPops have crossed The Waystone yet.</Empty>
        ) : (
          <ul className="neighbor-list">
            {neighbors.map((n) => (
              <li key={n.id} className={`neighbor-card${n.blocked ? ' blocked' : ''}`}>
                <div className="neighbor-head">
                  <span className="neighbor-dot" style={{ backgroundColor: n.accent }} aria-hidden="true" />
                  <div className="neighbor-id">
                    <strong>{n.displayName}</strong>
                    <span className="neighbor-handle">@{n.handle} · {n.species}</span>
                  </div>
                  <span className="neighbor-rel">{n.blocked ? 'blocked' : n.relationship.replace('_', ' ')}</span>
                </div>
                {snapshot.isOwner && (
                  <div className="neighbor-actions">
                    {!n.blocked && onStartVisit && (
                      <button
                        type="button"
                        className="btn-inline"
                        disabled={busyHandle === n.handle || Boolean(activeVisit)}
                        onClick={async () => {
                          setBusyHandle(n.handle);
                          try {
                            await onStartVisit(n.handle);
                          } finally {
                            setBusyHandle(null);
                          }
                        }}
                      >
                        Visit
                      </button>
                    )}
                    {!n.blocked && onSendPostcard && (
                      <button
                        type="button"
                        className="btn-inline"
                        onClick={() => {
                          setPostcardTarget((cur) => (cur === n.handle ? null : n.handle));
                          setPostcardMsg('');
                        }}
                      >
                        Postcard
                      </button>
                    )}
                    {onToggleBlockNeighbor && (
                      <button
                        type="button"
                        className="btn-inline subtle"
                        disabled={busyHandle === n.handle}
                        onClick={() => void onToggleBlockNeighbor(n.handle, !n.blocked)}
                      >
                        {n.blocked ? 'Unblock' : 'Block'}
                      </button>
                    )}
                  </div>
                )}
                {postcardTarget === n.handle && (
                  <form className="postcard-inline-form" onSubmit={(e) => handlePostcard(e, n.handle)}>
                    <input
                      type="text"
                      placeholder={`Write a postcard to ${n.displayName}…`}
                      value={postcardMsg}
                      onChange={(e) => setPostcardMsg(e.target.value)}
                      maxLength={400}
                    />
                    <button type="submit" className="btn btn-primary" disabled={!postcardMsg.trim() || busyHandle === n.handle}>
                      Send
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel-section">
        <h2 className="eyebrow">Postcards</h2>
        {postcards.length === 0 ? (
          <Empty>No postcards exchanged yet.</Empty>
        ) : (
          <ul className="postcard-list">
            {postcards.map((p) => (
              <li key={p.id} className="postcard-card">
                <div className="postcard-meta">
                  <span>{p.direction === 'inbound' ? `From ${p.peerName}` : `To ${p.peerName}`}</span>
                  <span>{formatRelative(p.ts)}</span>
                </div>
                <p>{p.message}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {recentVisits.length > 0 && (
        <section className="panel-section">
          <h2 className="eyebrow">Recent visits</h2>
          <ul className="postcard-list">
            {recentVisits.map((v) => (
              <li key={v.sessionId} className="postcard-card">
                <div className="postcard-meta">
                  <span>{v.direction === 'inbound' ? `${v.peerName} visited here` : `Visited ${v.peerName}`}</span>
                  <span>{formatRelative(v.endedAt ?? v.startedAt)}</span>
                </div>
                <p>{v.summary ?? `${v.turns.length} lines exchanged.`}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const LINK_VERB: Record<PartKind, string> = { collector: 'pours into', channel: 'leads to', vessel: 'linked to', float: 'rides in', hinge: 'follows', bell: 'rings with' };

const growthWord = (c: number) => (c >= 75 ? 'lush' : c >= 45 ? 'green' : c >= 20 ? 'thin' : 'parched');

const OUTCOME_LABEL = { expected: 'It happened as guessed', surprise: 'A surprise', interrupted: 'Interrupted' } as const;

function HomeNotes({ snapshot, creatureName, onFocusPoint }: {
  snapshot: WorldSnapshot;
  creatureName: string;
  onFocusPoint?: (x: number, y: number, z: number) => void;
}) {
  const home = snapshot.home;
  if (!home) return null;
  const door = PLACES.hollow.nav;
  return (
    <div className="panel-section">
      <h3>Home</h3>
      {home.items.length === 0
        ? <p className="empty-note">{creatureName} has not set anything around the Hollow yet. It may never want to.</p>
        : HOME_SPOTS.map(spot => {
          const here = home.items.filter(i => i.spot === spot);
          return here.length ? <p key={spot}><span className="wonder-label">{HOME_SPOT_META[spot].label.replace(/^the /, '')}</span> {here.map(i => i.label).join(', ')}</p> : null;
        })}
      {home.items.some(i => i.spot === null) && <p className="empty-note">Put away indoors: {home.items.filter(i => i.spot === null).map(i => i.label).join(', ')}</p>}
      {home.loose.length > 0 && <p className="empty-note">Kept but not set out: {home.loose.slice(0, 4).map(k => k.label).join(', ')}{home.loose.length > 4 ? ` and ${home.loose.length - 4} more` : ''}.</p>}
      {onFocusPoint && home.items.length > 0 && <button type="button" className="btn-inline" onClick={() => onFocusPoint(door.x, 0.6, door.z)}>Look at the Hollow</button>}
    </div>
  );
}

function WonderBook({ snapshot, creatureName, onFocusPoint }: {
  snapshot: WorldSnapshot;
  creatureName: string;
  onFocusPoint?: (x: number, y: number, z: number) => void;
}) {
  const water = snapshot.watershed;
  const pages = snapshot.wonderPages ?? [];
  if (!water) return null;
  const focusPatch = (patch: PatchId) => {
    const p = PLACES[PATCH_ANCHOR[patch]].feature;
    onFocusPoint?.(p.x, 0.4, p.z);
  };
  return (
    <>
      <div className="panel-section">
        <h3>Wonder Book</h3>
        {pages.length === 0
          ? <p className="empty-note">{creatureName} has not written down a guess yet. Questions appear here when it decides to test one.</p>
          : <ul className="wonder-pages">{pages.map(page => (
            <li key={page.id} className={`wonder-page ${page.outcome ?? 'waiting'}`}>
              <p className="wonder-q">{page.question}</p>
              <p><span className="wonder-label">Guess</span> {page.guess} <small>({page.subjectLabel} will {page.expect === 'same' ? 'stay the same' : page.expect})</small></p>
              {page.outcome
                ? <p><span className="wonder-label">{OUTCOME_LABEL[page.outcome]}</span> {page.outcome === 'interrupted' ? 'The test could not be read.' : `${page.baseline} → ${page.result}`} <small>{formatRelative(page.resolvedAt ?? page.checkAfter)}</small></p>
                : <p className="empty-note">Waiting to check, {formatRelative(page.checkAfter)}</p>}
            </li>))}</ul>}
      </div>
      <div className="panel-section">
        <h3>Water and working parts</h3>
        <div className="water-patches">
          {PATCH_IDS.map(id => (
            <button type="button" key={id} className="water-patch" onClick={() => focusPatch(id)} title={`Look at ${PATCH_META[id].name}`}>
              <span>{PATCH_META[id].name.replace(/^the /, '')}{id !== 'pond' && <small className="water-growth">{growthWord(water.cover[id])}</small>}</span>
              <span className="water-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (water.patches[id] / PATCH_META[id].capacity) * 100)}%` }} /></span>
              <strong>{water.patches[id]}</strong>
            </button>
          ))}
        </div>
        <p className="empty-note">Drops held. Rain has brought {water.ledger.rainIn}; {water.ledger.evaporated} dried away and {water.ledger.outflow} ran off the island.</p>
        {water.parts.length
          ? water.parts.map(part => {
            const linked = water.parts.find(p => p.id === part.linkId);
            return <p key={part.id}><strong>{part.name}</strong> <small>{part.shape ? `${part.shape} ` : ''}{part.kind} · {PATCH_META[part.patch].name}{linked ? ` · ${LINK_VERB[part.kind]} ${linked.name}` : ''}</small>{part.kind === 'vessel' ? ` — ${part.contents}/${PART_META.vessel.capacity}` : part.active ? ' — raised' : ''}</p>;
          })
          : <p className="empty-note">No working parts yet. Art can look like anything; only installed parts move water.</p>}
        <p className="empty-note">Pond life: {water.pondLife.moonfin} moonfin, {water.pondLife.grazers} shell grazers{water.pondLife.herons ? ', and a heron in the shallows' : ''}.</p>
        <p className="empty-note">Meadow: {water.meadowLife.honeyPuffs} honey puffs by day, {water.meadowLife.wickmoths} wickmoths by night, {water.meadowLife.fruit} berries on the shrubs.</p>
      </div>
    </>
  );
}

function IndependentLivesNotes({
  snapshot,
  creatureName,
  onFocusPoint,
  onEnterDream,
}: {
  snapshot: WorldSnapshot;
  creatureName: string;
  onFocusPoint?: (x: number, y: number, z: number) => void;
  onEnterDream?: (dream: DreamScene) => void;
}) {
  const [watchingDream, setWatchingDream] = useState<DreamScene | null>(null);
  const pet = snapshot.pet ?? null;
  const dreams = snapshot.dreams;
  const market = snapshot.market;
  const companions = snapshot.companions ?? [];
  const activeDream = dreams?.active ?? null;
  const recentDreams = dreams?.recent ?? [];

  return (
    <>
      {pet && (
        <div className="panel-section">
          <h3>Pocket Kite</h3>
          <p>
            <strong>{pet.name ?? 'Wild pocket kite'}</strong>{' '}
            <small>({describePetStage(pet.stage)})</small> — {describePetInterest(pet.interest)} near{' '}
            {pet.currentPlace.replace(/_/g, ' ')}.
          </p>
          {pet.windSqueak && <p className="empty-note">Its ribbon ears are lifted; it squeaks as the wind shifts.</p>}
          {onFocusPoint && (
            <button type="button" className="btn-inline" onClick={() => onFocusPoint(pet.x, 0.5, pet.z)}>
              Look at the kite
            </button>
          )}
        </div>
      )}

      {dreams && (activeDream || recentDreams.length > 0) && (
        <div className="panel-section">
          <h3>Dreams <small>(imagination)</small></h3>
          {watchingDream ? (
            <div className="wonder-page">
              <p className="wonder-q">
                {watchingDream.title} <small>· imagination ({watchingDream.kind})</small>
              </p>
              <p>
                <span className="wonder-label">Familiar details</span> {watchingDream.motifs.join(' · ')}
              </p>
              <p>{watchingDream.brokenRule}</p>
              {watchingDream.fragmentApplied && watchingDream.wakingFragment && (
                <p className="empty-note">Carried into waking: {watchingDream.wakingFragment}</p>
              )}
              <button type="button" className="btn-inline" onClick={() => setWatchingDream(null)}>
                Return to clearing
              </button>
            </div>
          ) : (
            <>
              {activeDream ? (
                <p>
                  {creatureName} is dreaming right now.{' '}
                  <button
                    type="button"
                    className="btn-inline"
                    onClick={() => (onEnterDream ? onEnterDream(activeDream) : setWatchingDream(activeDream))}
                  >
                    Step into 3D dream
                  </button>
                </p>
              ) : (
                <p className="empty-note">
                  Last dream: <strong>{recentDreams[0].title}</strong>{' '}
                  <button
                    type="button"
                    className="btn-inline"
                    onClick={() => (onEnterDream ? onEnterDream(recentDreams[0]) : setWatchingDream(recentDreams[0]))}
                  >
                    Replay in 3D
                  </button>
                </p>
              )}
            </>
          )}
        </div>
      )}

      {market && (
        <div className="panel-section">
          <h3>Local Market &amp; Neighbors</h3>
          {companions.length > 0 && (
            <div style={{ marginBottom: '0.5rem' }}>
              {companions.map((c) => (
                <p key={c.id}>
                  <strong>{c.name}</strong> <small>{c.role}{c.live ? ` · ${c.live.mood}` : ''}</small>
                  {c.live ? ` — ${c.live.errand.note}` : ''}
                  {onFocusPoint && c.live && (
                    <>
                      {' '}
                      <button type="button" className="btn-inline" onClick={() => onFocusPoint(c.live!.x, 0.5, c.live!.z)}>
                        Find
                      </button>
                    </>
                  )}
                </p>
              ))}
            </div>
          )}
          <p className="empty-note">
            {creatureName}’s supplies:{' '}
            {MARKET_GOODS.filter((g) => (market.founderStock[g] ?? 0) > 0)
              .map((g) => `${market.founderStock[g]} ${g}`)
              .join(', ') || 'none'}
          </p>
          {market.offers.filter((o) => o.status === 'open').length > 0 ? (
            market.offers
              .filter((o) => o.status === 'open')
              .map((o) => (
                <p key={o.id}>
                  <span className="wonder-label">Offer</span> {o.sellerName} offers {o.giveQty} {GOOD_META[o.giveItem].label} for{' '}
                  {o.wantQty} {GOOD_META[o.wantItem].label}
                </p>
              ))
          ) : (
            <p className="empty-note">No open offers on the market blanket right now.</p>
          )}
          {market.recentTransfers.slice(0, 4).map((t) => (
            <p key={t.id} className="empty-note">
              {t.kind === 'gift'
                ? `${t.fromName} gifted ${t.qty} ${t.item} to ${t.toName}`
                : `${t.fromName} & ${t.toName} traded ${t.qty} ${t.item} for ${t.counterQty} ${t.counterItem}`}{' '}
              <small>{formatRelative(t.createdAt)}</small>
            </p>
          ))}
        </div>
      )}
    </>
  );
}

function VillageMemoryNotes({
  snapshot,
  onFocusPoint,
}: {
  snapshot: WorldSnapshot;
  onFocusPoint?: (x: number, y: number, z: number) => void;
}) {
  const village = snapshot.village;
  if (!village) return null;
  const { succession, bankProtection, floods, traditions, apprenticeships, households, chronicle } = village;
  const pond = PLACES.pond.feature;

  return (
    <>
      <div className="panel-section">
        <h3>Seasonal Succession &amp; Reed Bank</h3>
        <p className="empty-note">
          Habitats: ridge ({succession.ridge.habitat}), meadow ({succession.meadow.habitat}), reed bank (
          {succession.reed_bank.habitat}).
        </p>
        <p>
          <span className="wonder-label">Bank works</span> levee height {bankProtection.bankHeight}/4 · raised shelves{' '}
          {bankProtection.raisedShelves}/4{bankProtection.pathClosed ? ' · low crossing muddied' : ' · crossing open'}
          {onFocusPoint && (
            <>
              {' '}
              <button type="button" className="btn-inline" onClick={() => onFocusPoint(pond.x - 1.5, 0.4, pond.z + 1.5)}>
                Look at bank
              </button>
            </>
          )}
        </p>
        {floods.slice(0, 3).map((f) => (
          <p key={f.eventKey} className="empty-note">
            {f.outcome} <small>{formatRelative(f.ts)}</small>
          </p>
        ))}
      </div>

      {(traditions.length > 0 || apprenticeships.length > 0 || households.length > 0) && (
        <div className="panel-section">
          <h3>Traditions, Apprentices &amp; Households</h3>
          {traditions.map((t) => (
            <p key={t.traditionKey}>
              <span className="wonder-label">{t.stage}</span> <strong>{t.label}</strong>{' '}
              <small>
                ({t.repetitions}× · {t.practitioners.length} resident{t.practitioners.length === 1 ? '' : 's'})
              </small>
            </p>
          ))}
          {apprenticeships.map((a) => (
            <p key={a.id} className="empty-note">
              {a.apprenticeName} {a.graduated ? 'learned' : 'is learning'} {a.craft} with {a.mentorName}.
            </p>
          ))}
          {households.map((h) => (
            <p key={h.id} className="empty-note">
              Household: <strong>{h.name}</strong> ({h.members.map((m) => m.name).join(', ')})
            </p>
          ))}
        </div>
      )}

      <div className="panel-section">
        <h3>Sky Atlas <small>({snapshot.skyAtlas?.discoverable ? 'opt-in active' : 'private sky'})</small></h3>
        {!snapshot.skyAtlas || snapshot.skyAtlas.contacts.length === 0 ? (
          <p className="empty-note">
            {snapshot.skyAtlas?.discoverable
              ? 'Watching the night sky for answering lights from other opted-in clearings.'
              : 'This clearing keeps its sky private. Caretakers can opt into ambient sky signals in Settings.'}
          </p>
        ) : (
          snapshot.skyAtlas.contacts.map((c) => (
            <div key={c.pairRef} className="wonder-page">
              <p className="wonder-q">
                <strong>{c.localStarName}</strong> <small>· {describeSkyStage(c.stage)}</small>
                {c.peerDisplayName ? <small> · {c.peerDisplayName}</small> : null}
              </p>
              {c.observations.length > 0 && (
                <p className="empty-note">{c.observations[c.observations.length - 1]}</p>
              )}
              {c.receivedClues.map((clue) => (
                <p key={clue.clueKey} className="empty-note">
                  <span className="wonder-label">{clue.testedWonderId ? 'Tested clue' : 'Clue'}</span> {clue.question}
                </p>
              ))}
            </div>
          ))
        )}
      </div>

      <div className="panel-section">
        <h3>Village Chronicle</h3>
        {chronicle.length === 0 ? (
          <p className="empty-note">
            No lasting village milestones yet. Floods, repairs, shared customs, and households are recorded here permanently.
          </p>
        ) : (
          <ul className="wonder-pages">
            {chronicle.slice(0, 8).map((entry) => (
              <li key={entry.entryKey} className="wonder-page">
                <p className="wonder-q">
                  <span className="wonder-label">{entry.kind}</span> {entry.outcome}{' '}
                  <small>{formatRelative(entry.ts)}</small>
                </p>
                <p className="empty-note">{entry.cause}</p>
                {entry.accounts.map((acc) => (
                  <p key={acc.residentKey} className="empty-note">
                    {acc.residentName} recalls: “{acc.account}”
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function GenerationsAndLawsNotes({ snapshot }: { snapshot: WorldSnapshot }) {
  const [treeMode, setTreeMode] = useState<'kin' | 'care' | 'influence'>('kin');
  const gen = snapshot.generations;
  if (!gen) return null;
  const { lineages, wishseeds, mortalityPolicy, echoes, laws } = gen;
  const nameOf = (key: string) => lineages.find((l) => l.residentKey === key)?.displayName ?? key;

  return (
    <>
      <div className="panel-section">
        <h3>Family Tree &amp; Generations</h3>
        <div style={{ display: 'flex', gap: '0.35rem', marginBottom: '0.5rem' }}>
          {(['kin', 'care', 'influence'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className="btn-inline"
              style={{ fontWeight: treeMode === mode ? 700 : 400 }}
              onClick={() => setTreeMode(mode)}
            >
              {capitalize(mode)}
            </button>
          ))}
        </div>
        <p className="empty-note">
          Continuity: {mortalityPolicy.finiteLives ? 'finite seasons' : 'ageless'} · {mortalityPolicy.continuityRule}
        </p>
        {lineages.length === 0 ? (
          <p className="empty-note">Origins will appear here as residents grow and raise wishseeds.</p>
        ) : (
          lineages.slice(0, 8).map((lin) => {
            const links =
              treeMode === 'kin' ? lin.kinParents : treeMode === 'care' ? lin.careParents : lin.influences;
            return (
              <p key={lin.residentKey}>
                <strong>{lin.displayName}</strong> <small>Gen {lin.generation} · {lin.birthPattern.ears.visible} ears, {lin.birthPattern.pattern.visible}</small>
                {links.length > 0 ? (
                  <span className="empty-note">
                    {' '}
                    — {treeMode === 'kin' ? 'kin' : treeMode === 'care' ? 'raised by' : 'influenced by'}:{' '}
                    {links.map(nameOf).join(', ')}
                  </span>
                ) : null}
              </p>
            );
          })
        )}
        {wishseeds.filter((w) => w.status === 'growing').map((w) => (
          <p key={w.wishseedKey} className="empty-note">
            Tending wishseed for <strong>{w.childName}</strong>.
          </p>
        ))}
        {echoes.length > 0 && (
          <div style={{ marginTop: '0.5rem' }}>
            {echoes.slice(0, 4).map((e) => (
              <p key={e.echoKey} className="empty-note">
                <span className="wonder-label">Echo</span> {e.residentName} at {e.place.replace(/_/g, ' ')}: {e.gesture}
              </p>
            ))}
          </div>
        )}
      </div>

      <div className="panel-section">
        <h3>World Laws &amp; Eras <small>(Era {laws.currentEra})</small></h3>
        {laws.activeLaws.length === 0 ? (
          <p className="empty-note">The clearing follows its natural seasons and laws.</p>
        ) : (
          laws.activeLaws.map((law) => (
            <p key={law}>
              <span className="wonder-label">Active</span> <strong>{LAW_META[law].label}</strong> —{' '}
              {LAW_META[law].description}
            </p>
          ))
        )}
        {laws.discoveredMysteries.map((m) => (
          <p key={m.id} className="empty-note">
            <span className="wonder-label">Mystery</span> {m.title} <small>(found by {m.discoverer})</small>
          </p>
        ))}
      </div>
    </>
  );
}

function WorldTab({
  snapshot,
  onFocusPoint,
  onEnterDream,
}: {
  snapshot: WorldSnapshot;
  onFocusPoint?: (x: number, y: number, z: number) => void;
  onEnterDream?: (dream: DreamScene) => void;
}) {
  const ws = snapshot.worldState;
  const features = snapshot.worldFeatures ?? [];
  const expeditions = snapshot.expeditions ?? [];
  const companions = snapshot.companions ?? [];
  const creatureName = snapshot.creature?.name ?? 'Your PopPop';
  const sky = useWorldSky(snapshot);
  const [sightings, setSightings] = useState(() => readSightings(snapshot.slug ?? 'home'));
  useEffect(() => {
    const refresh = () => setSightings(readSightings(snapshot.slug ?? 'home'));
    refresh();
    window.addEventListener('poppop:sightings', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('poppop:sightings', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [snapshot.slug]);

  const kindBadge: Record<string, string> = {
    island: 'Island',
    cavern: 'Underground',
    sculpt: 'Terrain',
    cosmos: 'Cosmos',
    settlement: 'City / Settlement',
    road: 'Road / Path',
  };

  return (
    <div className="tab-content">
      <section className="panel-section first">
        <h2 className="eyebrow">World &amp; Firmament</h2>
        {sky && (
          <div className="panel-section">
            <h3>Under this sky</h3>
            <p>{describeSky(sky)}.</p>
            <p className="empty-note">Day {sky.season.dayOfSeason} of {sky.season.season} · {moonPhaseName(sky.bodies.moonPhase)}</p>
          </div>
        )}
        <div className="panel-section">
          <h3>Field Notes</h3>
          <p className="empty-note">Your sightings stay in this browser. Watching does not interrupt the resident.</p>
          {sightings.length ? sightings.map(s => <p key={s.key}><svg width="32" height="20" viewBox="0 0 32 20" aria-hidden="true"><path d="M24 10 31 4v12z" fill="#799ba0"/><ellipse cx="14" cy="10" rx="12" ry="7" fill="#b7dce4"/><circle cx="6" cy="8" r="2" fill="#334e56"/></svg> {s.description} <small>{formatRelative(s.ts)}</small></p>) : <p className="empty-note">Watch the pond awhile. There is no checklist to finish.</p>}
          {(snapshot.landscapeTraces ?? []).length > 0 && <h3>While you were away</h3>}
          {(snapshot.landscapeTraces ?? []).map(trace => {
            const find = snapshot.landscapeFinds?.find(item => item.eventKey === trace.eventKey);
            const place = PLACES[find?.place ?? 'old_tree'].nav;
            return <p key={trace.eventKey}>{find?.discoveredAt ? 'A glass branch found beneath the old tree now rests at home.' : trace.summary} {onFocusPoint && <button type="button" className="btn-inline" onClick={() => onFocusPoint(place.x, 0.4, place.z)}>Find the trace</button>}</p>;
          })}
        </div>
        <HomeNotes snapshot={snapshot} creatureName={creatureName} onFocusPoint={onFocusPoint} />
        <WonderBook snapshot={snapshot} creatureName={creatureName} onFocusPoint={onFocusPoint} />
        <IndependentLivesNotes snapshot={snapshot} creatureName={creatureName} onFocusPoint={onFocusPoint} onEnterDream={onEnterDream} />
        <VillageMemoryNotes snapshot={snapshot} onFocusPoint={onFocusPoint} />
        <GenerationsAndLawsNotes snapshot={snapshot} />
        <div className="world-stat-row">
          <div className="world-stat-pill">
            <span>Land radius</span>
            <strong>{Math.round(ws?.landRadius ?? 14)}m</strong>
          </div>
          <div className="world-stat-pill">
            <span>Stars</span>
            <strong>{ws && ws.starDensity > 1.3 ? 'Dense' : 'Clear'}</strong>
          </div>
          {ws?.auroraColor && (
            <div className="world-stat-pill">
              <span>Aurora</span>
              <span className="world-color-dot" style={{ backgroundColor: ws.auroraColor }} />
            </div>
          )}
          {ws?.planetaryRing && (
            <div className="world-stat-pill">
              <span>Sky Ring</span>
              <strong>Active</strong>
            </div>
          )}
        </div>
        <p className="empty-note">
          Drag to orbit, right-drag or two-finger drag to pan, and tilt down to explore beneath the island.
        </p>
      </section>

      <section className="panel-section">
        <h2 className="eyebrow">Shaped Land &amp; Settlements ({features.length})</h2>
        {features.length === 0 ? (
          <Empty>{`${creatureName} is still exploring what is right around the clearing.`}</Empty>
        ) : (
          <ul className="world-feature-list">
            {features.map((f) => {
              const focusCoords =
                f.kind === 'cosmos'
                  ? {
                      x: Math.cos(f.spec.angle ?? (f.id * 1.25) % (Math.PI * 2)) * (f.spec.orbitRadius ?? 46),
                      y: f.spec.elevation ?? (f.y || 26),
                      z: Math.sin(f.spec.angle ?? (f.id * 1.25) % (Math.PI * 2)) * (f.spec.orbitRadius ?? 46),
                    }
                  : { x: f.x, y: f.y, z: f.z };
              return (
                <li key={f.id} className="world-feature-card">
                  <div className="world-feature-head">
                    <span className="creation-kind">{kindBadge[f.kind] ?? f.kind}</span>
                    <span className="creation-meta">
                      ({Math.round(f.x)}, {Math.round(f.y)}, {Math.round(f.z)})
                    </span>
                  </div>
                  <strong>{f.name}</strong>
                  <p>{f.description}</p>
                  {onFocusPoint && (
                    <button
                      type="button"
                      className="btn-inline"
                      onClick={() => onFocusPoint(focusCoords.x, focusCoords.y, focusCoords.z)}
                    >
                      Focus camera
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {companions.length > 0 && (
        <section className="panel-section">
          <h2 className="eyebrow">Companions ({companions.length})</h2>
          <ul className="world-feature-list">
            {companions.map((comp) => (
              <li key={comp.id} className="world-feature-card">
                <div className="world-feature-head">
                  <span className="creation-kind">{comp.role}</span>
                  <span className="creation-meta">the {comp.species}</span>
                </div>
                <strong>{comp.name}</strong>
                <p>{comp.personality}</p>
                {comp.outfit && <span className="creation-meta">Wearing: {comp.outfit.name}</span>}
                {onFocusPoint && (
                  <button
                    type="button"
                    className="btn-inline"
                    onClick={() => onFocusPoint(comp.homeX, 0.8, comp.homeZ)}
                  >
                    Focus camera
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel-section">
        <h2 className="eyebrow">Expeditions &amp; Voyages ({expeditions.length})</h2>
        {expeditions.length === 0 ? (
          <Empty>{`${creatureName} has not logged any distant expeditions yet.`}</Empty>
        ) : (
          <ul className="world-feature-list">
            {expeditions.map((exp) => (
              <li key={exp.id} className="expedition-card">
                <div className="world-feature-head">
                  <span className="creation-kind">{exp.realm}</span>
                  <span className="creation-meta">{formatRelative(exp.ts)}</span>
                </div>
                <strong>{exp.destination}</strong>
                <span className="expedition-vessel">via {exp.vessel}</span>
                <p>{exp.discovery}</p>
                {exp.relicTitle && <span className="relic-tag">Relic: {exp.relicTitle}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function SidePanel({
  snapshot,
  slug,
  activeTab,
  onTabChange,
  open,
  onClose,
  onOpenNote,
  onOpenOffering,
  onOpenArtifact,
  onOpenCreation,
  onToggleReaction,
  onIntroduceNeighbor,
  onToggleBlockNeighbor,
  onSendPostcard,
  onStartVisit,
  onFocusPoint,
  onEnterDream,
}: SidePanelProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const moreBelow = useMoreBelow(bodyRef, activeTab);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);

  const visibleTabs = snapshot.eyesEnabled === false ? TABS.filter((tab) => tab.id !== 'eyes') : TABS;

  useEffect(() => {
    if (activeTab === 'eyes' && snapshot.eyesEnabled === false) onTabChange('mind');
  }, [activeTab, snapshot.eyesEnabled, onTabChange]);

  return (
    <aside className={`panel${open ? ' open' : ''}`} aria-label="Field notes" inert={!open}>
      <div className="panel-head">
        <span className="kicker">Field notes</span>
        <button type="button" className="panel-close" onClick={onClose} aria-label="Close field notes">
          <CloseIcon width={18} height={18} />
        </button>
      </div>
      <nav className="tabs" role="tablist" aria-label="Field notes">
        {visibleTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            className={`tab${activeTab === tab.id ? ' active' : ''}`}
            onClick={() => onTabChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      <div className={`tab-body scroll-fade${moreBelow ? ' more-below' : ''}`} ref={bodyRef} role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`}>
        {activeTab === 'mind' && <MindTab snapshot={snapshot} slug={slug} active={open} />}
        {activeTab === 'journal' && <JournalTab snapshot={snapshot} onToggleReaction={onToggleReaction} />}
        {activeTab === 'projects' && <ProjectsTab snapshot={snapshot} />}
        {activeTab === 'artifacts' && (
          <ArtifactsTab snapshot={snapshot} onOpenArtifact={onOpenArtifact} onToggleReaction={onToggleReaction} />
        )}
        {activeTab === 'atelier' && <AtelierTab snapshot={snapshot} onOpenCreation={onOpenCreation} active={open} />}
        {activeTab === 'world' && <WorldTab snapshot={snapshot} onFocusPoint={onFocusPoint} onEnterDream={onEnterDream} />}
        {activeTab === 'eyes' && snapshot.eyesEnabled !== false && <EyesTab snapshot={snapshot} />}
        {activeTab === 'visitors' && (
          <VisitorsTab snapshot={snapshot} onOpenNote={onOpenNote} onOpenOffering={onOpenOffering} />
        )}
        {activeTab === 'neighbors' && (
          <NeighborsTab
            snapshot={snapshot}
            onIntroduceNeighbor={onIntroduceNeighbor}
            onToggleBlockNeighbor={onToggleBlockNeighbor}
            onSendPostcard={onSendPostcard}
            onStartVisit={onStartVisit}
          />
        )}
      </div>
    </aside>
  );
}
