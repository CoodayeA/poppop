import { useEffect, useRef } from 'react';
import type { WorldSnapshot } from '../../shared/types';
import { OFFERINGS, PROJECT_KINDS } from '../../shared/catalog';
import { capitalize, formatDateTime, formatRelative } from '../lib/format';
import { CloseIcon } from './Icons';

export type PanelTab = 'mind' | 'journal' | 'projects' | 'artifacts' | 'visitors';

interface SidePanelProps {
  snapshot: WorldSnapshot;
  activeTab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  open: boolean;
  onClose: () => void;
  onOpenNote: (id: number) => void;
  onOpenOffering: (id: number) => void;
  onOpenArtifact: (id: number) => void;
}

const TABS: { id: PanelTab; label: string }[] = [
  { id: 'mind', label: 'Mind' },
  { id: 'journal', label: 'Journal' },
  { id: 'projects', label: 'Projects' },
  { id: 'artifacts', label: 'Artifacts' },
  { id: 'visitors', label: 'Visitors' },
];

function Empty({ children }: { children: string }) {
  return <p className="empty-note">{children}</p>;
}

function MindTab({ snapshot }: { snapshot: WorldSnapshot }) {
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
        </div>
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
    </div>
  );
}

function JournalTab({ snapshot }: { snapshot: WorldSnapshot }) {
  if (snapshot.journal.length === 0) {
    return (
      <div className="tab-content">
        <Empty>Nothing written yet. It will find a page when it has something to say.</Empty>
      </div>
    );
  }
  return (
    <div className="tab-content">
      <p className="tab-intro">Written in its own hand, when it had a moment.</p>
      {snapshot.journal.map((entry) => (
        <article className="journal-entry" key={entry.id}>
          <header>
            <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
            {entry.mood && <span className="mood-pill small">{capitalize(entry.mood)}</span>}
          </header>
          <h3>{entry.title}</h3>
          <p>{entry.body}</p>
        </article>
      ))}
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
}: {
  snapshot: WorldSnapshot;
  onOpenArtifact: (id: number) => void;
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
          <button
            type="button"
            className="artifact-card"
            key={artifact.id}
            onClick={() => onOpenArtifact(artifact.id)}
            aria-label={`Open painting: ${artifact.title}`}
          >
            <img src={artifact.imageUrl} alt={artifact.title} />
            <span className="artifact-meta">
              <span className="artifact-title">{artifact.title}</span>
              <span className="artifact-date">{formatRelative(artifact.createdAt)}</span>
            </span>
          </button>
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

export function SidePanel({
  snapshot,
  activeTab,
  onTabChange,
  open,
  onClose,
  onOpenNote,
  onOpenOffering,
  onOpenArtifact,
}: SidePanelProps) {
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);

  return (
    <aside className={`panel${open ? ' open' : ''}`} aria-label="Field notes">
      <div className="panel-head">
        <span className="kicker">Field notes</span>
        <button type="button" className="panel-close" onClick={onClose} aria-label="Close field notes">
          <CloseIcon width={18} height={18} />
        </button>
      </div>
      <nav className="tabs" role="tablist" aria-label="Field notes">
        {TABS.map((tab) => (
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
      <div className="tab-body" ref={bodyRef} role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`}>
        {activeTab === 'mind' && <MindTab snapshot={snapshot} />}
        {activeTab === 'journal' && <JournalTab snapshot={snapshot} />}
        {activeTab === 'projects' && <ProjectsTab snapshot={snapshot} />}
        {activeTab === 'artifacts' && <ArtifactsTab snapshot={snapshot} onOpenArtifact={onOpenArtifact} />}
        {activeTab === 'visitors' && (
          <VisitorsTab snapshot={snapshot} onOpenNote={onOpenNote} onOpenOffering={onOpenOffering} />
        )}
      </div>
    </aside>
  );
}
