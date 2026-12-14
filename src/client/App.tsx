import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Note, Offering, ServerMessage, WorldSnapshot } from '../shared/types';
import { WorldCanvas } from './components/WorldCanvas';
import { SidePanel, type PanelTab } from './components/SidePanel';
import type { GazeMode } from './scene/WorldScene';
import {
  ArtifactModal,
  CreationModal,
  IntroOverlay,
  NoteComposerModal,
  OfferingComposerModal,
  Toast,
  VisitorDetailModal,
} from './components/Modals';
import { EyeIcon, FollowIcon, GiftIcon, LeafMark, MoonIcon, NoteIcon, SunIcon } from './components/Icons';
import { LiveState } from './lib/live';
import { getWorld } from './lib/api';
import { capitalize, formatAge, formatClock, getLocalHour, phaseLabel, phaseOfHour } from './lib/format';

const INTRO_KEY = 'poppop.intro.seen.v1';

type SelectedVisitor = { kind: 'note' | 'offering'; id: number } | null;

function mergeNote(snapshot: WorldSnapshot, note: Note): WorldSnapshot {
  if (snapshot.notes.some((existing) => existing.id === note.id)) return snapshot;
  return { ...snapshot, notes: [...snapshot.notes, note].sort((a, b) => a.id - b.id) };
}

function mergeOffering(snapshot: WorldSnapshot, offering: Offering): WorldSnapshot {
  if (snapshot.offerings.some((existing) => existing.id === offering.id)) return snapshot;
  return {
    ...snapshot,
    offerings: [...snapshot.offerings, offering].sort((a, b) => a.id - b.id),
  };
}

function activityText(snapshot: WorldSnapshot): string {
  if (!snapshot.creature) return snapshot.status === 'genesis' ? 'still becoming…' : 'not here yet';
  if (snapshot.act?.label) return snapshot.act.label;
  if (snapshot.status === 'resting') return 'resting for now';
  if (snapshot.status === 'quiet') return 'sitting quietly';
  return 'wondering what to do';
}

export default function App() {
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null);
  const gazeMode = useMemo<GazeMode | null>(() => {
    const value = new URLSearchParams(window.location.search).get('gaze');
    return value === 'wide' || value === 'creature' ? value : null;
  }, []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [follow, setFollow] = useState(false);
  const [activeTab, setActiveTab] = useState<PanelTab>('mind');
  const [panelOpen, setPanelOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [offeringOpen, setOfferingOpen] = useState(false);
  const [selectedVisitor, setSelectedVisitor] = useState<SelectedVisitor>(null);
  const [selectedArtifactId, setSelectedArtifactId] = useState<number | null>(null);
  const [selectedCreationId, setSelectedCreationId] = useState<number | null>(null);
  const [showIntro, setShowIntro] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => new Date());

  const live = useRef<LiveState>(new LiveState()).current;
  const gotSnapshot = useRef(false);
  const toastTimer = useRef<number | null>(null);
  const introShownFor = useRef<string | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  // Initial fetch. The WebSocket snapshot usually wins; never overwrite a fresher snapshot with this one.
  useEffect(() => {
    let cancelled = false;
    getWorld()
      .then((data) => {
        if (cancelled || gotSnapshot.current) return;
        gotSnapshot.current = true;
        if (data.position) live.setPosition(data.position);
        setSnapshot(data);
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : 'Could not reach the clearing.');
      });
    return () => {
      cancelled = true;
    };
  }, [live]);

  // Live WebSocket connection.
  useEffect(() => {
    let closed = false;
    let retryTimer: number | null = null;
    let attempt = 0;
    let socket: WebSocket | null = null;

    const handle = (message: ServerMessage) => {
      if (message.type === 'snapshot') {
        gotSnapshot.current = true;
        setSnapshot(message.data);
        if (message.data.position) live.setPosition(message.data.position);
        return;
      }
      if (message.type === 'position') {
        live.setPosition(message.data);
        return;
      }
      if (message.type === 'act') {
        setSnapshot((prev) => (prev ? { ...prev, act: message.data } : prev));
        return;
      }
      if (message.type === 'thought') {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                lastThought: message.data,
                thoughts: [message.data, ...prev.thoughts].slice(0, 60),
              }
            : prev,
        );
        return;
      }
      if (message.type === 'presence') {
        setSnapshot((prev) => (prev ? { ...prev, watchers: message.data.count } : prev));
        return;
      }
      if (message.type === 'note') {
        setSnapshot((prev) => (prev ? mergeNote(prev, message.data) : prev));
        return;
      }
      if (message.type === 'offering') {
        setSnapshot((prev) => (prev ? mergeOffering(prev, message.data) : prev));
        return;
      }
      if (message.type === 'atelier') {
        setSnapshot((prev) => (prev ? { ...prev, liveAtelier: message.data } : prev));
        return;
      }
      if (message.type === 'meta') {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                status: message.data.status,
                mood: message.data.mood,
                weather: message.data.weather,
              }
            : prev,
        );
      }
    };

    const connect = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      try {
        socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
      } catch {
        retryTimer = window.setTimeout(connect, 2000);
        return;
      }
      socket.onopen = () => {
        attempt = 0;
        setConnected(true);
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data as string) as ServerMessage;
          handle(message);
        } catch {
          // ignore malformed frames
        }
      };
      socket.onclose = () => {
        setConnected(false);
        if (closed) return;
        attempt += 1;
        retryTimer = window.setTimeout(connect, Math.min(9000, 700 * attempt));
      };
      socket.onerror = () => {
        try {
          socket?.close();
        } catch {
          // ignore
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      try {
        socket?.close();
      } catch {
        // ignore
      }
    };
  }, [live]);

  // A gentle once-a-minute clock for the world-time header.
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Document title.
  const creatureKey = snapshot?.creature ? `${snapshot.creature.name}@${snapshot.creature.createdAt}` : null;
  useEffect(() => {
    if (snapshot?.creature) {
      document.title = `${snapshot.siteName} · ${snapshot.creature.name}, the ${snapshot.creature.species}`;
    } else {
      document.title = snapshot?.siteName ?? 'PopPop';
    }
  }, [snapshot?.creature, snapshot?.siteName]);

  // First-visit welcome, once a creature exists.
  useEffect(() => {
    if (!creatureKey || introShownFor.current === creatureKey) return;
    introShownFor.current = creatureKey;
    let seen = false;
    try {
      seen = window.localStorage.getItem(INTRO_KEY) === '1';
    } catch {
      seen = false;
    }
    if (!seen) setShowIntro(true);
  }, [creatureKey]);

  const dismissIntro = useCallback(() => {
    setShowIntro(false);
    try {
      window.localStorage.setItem(INTRO_KEY, '1');
    } catch {
      // ignore storage failures
    }
  }, []);

  const createdNote = useCallback(
    (note: Note) => {
      setSnapshot((prev) => (prev ? mergeNote(prev, note) : prev));
      notify('Your note is pinned to the notice post.');
    },
    [notify],
  );

  const createdOffering = useCallback(
    (offering: Offering) => {
      setSnapshot((prev) => (prev ? mergeOffering(prev, offering) : prev));
      notify('Your offering is resting on the stone.');
    },
    [notify],
  );

  const openNote = useCallback((id: number) => setSelectedVisitor({ kind: 'note', id }), []);
  const openOffering = useCallback((id: number) => setSelectedVisitor({ kind: 'offering', id }), []);
  const openCreation = useCallback((id: number) => setSelectedCreationId(id), []);

  const artifact = useMemo(
    () => (selectedArtifactId === null ? null : snapshot?.artifacts.find((item) => item.id === selectedArtifactId) ?? null),
    [selectedArtifactId, snapshot],
  );

  const selectedCreation = useMemo(
    () => (selectedCreationId === null ? null : snapshot?.creations.find((item) => item.id === selectedCreationId) ?? null),
    [selectedCreationId, snapshot],
  );

  const phase = useMemo(() => {
    if (!snapshot) return 'night' as const;
    const hour = getLocalHour(clockNow, snapshot.timezone);
    return phaseOfHour(hour);
  }, [clockNow, snapshot]);

  const clockLabel = snapshot ? formatClock(clockNow, snapshot.timezone) : '';
  const creature = snapshot?.creature ?? null;
  const watchers = snapshot?.watchers ?? 0;
  const hasCreature = Boolean(creature);
  const canInteract = Boolean(snapshot && creature);
  const visitorDetail = snapshot && selectedVisitor ? selectedVisitor : null;

  return (
    <div className={gazeMode ? 'app gaze-mode' : 'app'}>
      <WorldCanvas
        snapshot={snapshot}
        live={live}
        follow={follow}
        gaze={gazeMode}
        onSelectNote={openNote}
        onSelectOffering={openOffering}
        onSelectCreation={openCreation}
      />
      <div className="scene-vignette" aria-hidden="true" />

      {snapshot && (
        <header className="masthead">
          <div className="brand-row">
            <LeafMark className="brand-leaf" width={18} height={18} />
            <span className="brand">{snapshot.siteName}</span>
            <span className="brand-tag">a small world</span>
          </div>
          {creature ? (
            <>
              <h1 className="creature-title">
                {creature.name}
                <span className="creature-species">the {creature.species}</span>
              </h1>
              <p className="activity-line">
                <span className={`pulse${snapshot.status === 'quiet' || snapshot.status === 'resting' ? ' dim' : ''}`} aria-hidden="true" />
                {capitalize(activityText(snapshot))}
              </p>
              <p className="creature-meta">
                {snapshot.mood ? `feeling ${snapshot.mood}` : 'settling in'}
                <span className="dot-sep">·</span>
                {phase === 'night' ? <MoonIcon width={13} height={13} /> : <SunIcon width={13} height={13} />}
                {phaseLabel(phase)} {clockLabel}
                {snapshot.growth && (
                  <>
                    <span className="dot-sep">·</span>
                    <span className="growth-chip">
                      {snapshot.growth.stageLabel} · {formatAge(snapshot.growth.createdAt, clockNow)}
                    </span>
                  </>
                )}
              </p>
              {!connected && snapshot.status !== 'genesis' && <p className="offline-line">reconnecting to the clearing…</p>}
            </>
          ) : (
            <p className="activity-line">
              <span className="pulse" aria-hidden="true" />
              something is stirring…
            </p>
          )}
        </header>
      )}

      {snapshot && hasCreature && (
        <div className="view-tools">
          <button
            type="button"
            className={`tool-button${follow ? ' active' : ''}`}
            aria-pressed={follow}
            onClick={() => setFollow((value) => !value)}
            title={follow ? `Stop following ${creature?.name}` : `Keep the camera near ${creature?.name}`}
          >
            <FollowIcon width={15} height={15} />
            {follow ? 'Following' : 'Follow'}
          </button>
        </div>
      )}

      {snapshot && hasCreature && (
        <SidePanel
          snapshot={snapshot}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
          onOpenNote={openNote}
          onOpenOffering={openOffering}
          onOpenArtifact={(id) => setSelectedArtifactId(id)}
          onOpenCreation={openCreation}
        />
      )}

      {snapshot && hasCreature && !panelOpen && (
        <button type="button" className="panel-toggle" onClick={() => setPanelOpen(true)} aria-label="Open field notes">
          <NoteIcon width={16} height={16} />
          Field notes
        </button>
      )}

      {snapshot && (
        <div className="bottom-bar">
          <div className="action-buttons">
            <button
              type="button"
              className="btn btn-paper"
              onClick={() => setNoteOpen(true)}
              disabled={!canInteract}
            >
              <NoteIcon width={17} height={17} />
              <span className="label-full">Leave a note</span>
              <span className="label-short">Note</span>
            </button>
            <button
              type="button"
              className="btn btn-paper"
              onClick={() => setOfferingOpen(true)}
              disabled={!canInteract}
            >
              <GiftIcon width={17} height={17} />
              <span className="label-full">Leave an offering</span>
              <span className="label-short">Offering</span>
            </button>
          </div>
          <div className="presence" aria-live="polite">
            <EyeIcon width={16} height={16} />
            {watchers === 0 ? 'only the wind is watching' : `${watchers} watching`}
          </div>
        </div>
      )}

      {!snapshot && (
        <div className="boot-screen" role="status">
          <div className="boot-mark">
            <LeafMark width={34} height={34} />
          </div>
          <p className="kicker">a small world with a life of its own</p>
          <h1>PopPop</h1>
          <p className="boot-copy">{loadError ?? 'Waking the clearing…'}</p>
          {loadError && <p className="boot-copy soft">Still trying to reach it.</p>}
        </div>
      )}

      {snapshot && !hasCreature && (
        <div className="becoming-card" role="status">
          <span className="pulse" aria-hidden="true" />
          <p className="becoming-title">Something is deciding what to be.</p>
          <p className="becoming-copy">Give it a moment. It has never existed before.</p>
        </div>
      )}

      {noteOpen && (
        <NoteComposerModal onClose={() => setNoteOpen(false)} onCreated={createdNote} />
      )}
      {offeringOpen && (
        <OfferingComposerModal onClose={() => setOfferingOpen(false)} onCreated={createdOffering} />
      )}
      {snapshot && visitorDetail && (
        <VisitorDetailModal
          snapshot={snapshot}
          kind={visitorDetail.kind}
          id={visitorDetail.id}
          onClose={() => setSelectedVisitor(null)}
        />
      )}
      {artifact && <ArtifactModal artifact={artifact} onClose={() => setSelectedArtifactId(null)} />}
      {selectedCreation && (
        <CreationModal creation={selectedCreation} onClose={() => setSelectedCreationId(null)} />
      )}
      {showIntro && snapshot && hasCreature && <IntroOverlay snapshot={snapshot} onDismiss={dismissIntro} />}
      {toast && <Toast message={toast} />}
    </div>
  );
}
