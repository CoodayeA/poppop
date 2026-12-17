import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { NudgeKind, ReactionKind } from '../shared/catalog';
import type {
  BenchSession,
  ClearingSummary,
  Creation,
  GrowthCelebration,
  Note,
  Offering,
  PublicUser,
  ServerMessage,
  VisitorRequest,
  VisitorWisp,
  WorldSnapshot,
} from '../shared/types';
import type { CreationLiveEvent } from '../shared/interactive';
import type { DreamScene } from '../shared/dreams';
import { clearingAudio } from './lib/audio';
const WorldCanvas = lazy(() =>
  import('./components/WorldCanvas').then((m) => ({ default: m.WorldCanvas })),
);
import { SidePanel, type PanelTab } from './components/SidePanel';
import { NeedsBar } from './components/NeedsBar';
import { RightNowCard } from './components/RightNowCard';
import { Minimap } from './components/Minimap';
import { SandboxModal } from './components/SandboxModal';
import { WindowShelf } from './components/WindowShelf';
import { LevelUpCelebration } from './components/LevelUpCelebration';
import { celebrationCopy, nextCelebration, parseSeenCelebration, seenCelebrationKey } from './lib/celebration';
import { selectWindows, windowShelfCountLabel } from './lib/window-shelf';
import type { AimPreview, CameraMode, GazeMode, MinimapState } from './scene/WorldScene';
import {
  ArtifactModal,
  BenchTalkModal,
  CreationModal,
  CreatureProfileModal,
  IntroOverlay,
  Modal,
  NoteComposerModal,
  OfferingComposerModal,
  WishModal,
  Toast,
  VisitorDetailModal,
  WhatsNewModal,
  BondModal,
} from './components/Modals';
import { APP_VERSION } from '../shared/changelog';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorldLoading } from './components/WorldLoading';
import { BenchIcon, BookIcon, CameraIcon, ChevronIcon, ChimeIcon, DoorIcon, EggIcon, EyeIcon, FollowIcon, FriendsIcon, GearIcon, GiftIcon, LanternIcon, LeafMark, MeadowIcon, MenuIcon, MoonIcon, NoteIcon, PondIcon, SoundOffIcon, SoundOnIcon, SparkleIcon, SunIcon, UserIcon, WalkIcon, WandIcon, WindowIcon } from './components/Icons';
import { PHONE_THOUGHT_LINGER_MS, activeDockTab, isFreshThought, speechPreview } from './lib/phone-chrome';
import { LiveState } from './lib/live';
import { PLACES } from '../shared/catalog';
import { recordSighting } from './lib/sightings';
import { mergeLiveSnapshot } from './lib/world-snapshot';
import { applySelfSnapshot, EMPTY_SELF, type SelfState } from './lib/self-bond';
import { movePatch, type GroundPoint } from './scene/creation-drag';
import { overlayPendingMoves, resolveMoveFailure, settleMoveSuccess, shouldToastMove, type PendingMoves } from './lib/creation-moves';
import { noteSnapshotReceived } from './lib/world-sky';
import { POND_SPECIES, type PondSpecies } from '../shared/pond';
import {
  getFriends,
  getMe,
  getMeadow,
  getWorld,
  editCreation,
  interactCreation,
  introduceNeighbor,
  launchPondLantern,
  logoutAccount,
  postNudge,
  postReaction,
  sendSocialPostcard,
  spawnPromptObject,
  setNeighborBlocked,
  startBenchSession,
  startSocialVisit,
  type AuthSessionResponse,
} from './lib/api';
import { WatchersPanel } from './components/Presence';
import { arrivalNotice, newVisitorIds, watcherSummary } from './lib/presence';
import { capitalize, formatAge, formatClock, getLocalHour, phaseLabel, phaseOfHour } from './lib/format';
import { navigate, useRoute } from './lib/router';
const FriendsPage = lazy(() => import('./pages/FriendsPage').then((m) => ({ default: m.FriendsPage })));
const HatchPage = lazy(() => import('./pages/HatchPage').then((m) => ({ default: m.HatchPage })));
const InvitePage = lazy(() => import('./pages/InvitePage').then((m) => ({ default: m.InvitePage })));
const MeadowPage = lazy(() => import('./pages/MeadowPage').then((m) => ({ default: m.MeadowPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const INTRO_KEY = 'poppop.intro.seen.v1';
const WHATS_NEW_KEY = 'poppop.whatsnew.seen.v1';

function readWhatsNewUnseen(): boolean {
  try {
    return window.localStorage.getItem(WHATS_NEW_KEY) !== APP_VERSION;
  } catch {
    return false;
  }
}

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

/** Upserts a wish, keeping open wishes first (newest first) and answered ones after. */
function mergeVisitorRequest(snapshot: WorldSnapshot, wish: VisitorRequest): WorldSnapshot {
  const others = (snapshot.visitorRequests ?? []).filter((existing) => existing.id !== wish.id);
  const all = [...others, wish];
  const open = all.filter((w) => w.status === 'open').sort((a, b) => b.id - a.id);
  const answered = all
    .filter((w) => w.status === 'fulfilled')
    .sort((a, b) => (b.fulfilledAt ?? '').localeCompare(a.fulfilledAt ?? '') || b.id - a.id);
  return { ...snapshot, visitorRequests: [...open, ...answered] };
}

function activityText(snapshot: WorldSnapshot): string {
  if (!snapshot.creature) return snapshot.status === 'genesis' ? 'still becoming…' : 'not here yet';
  if (snapshot.paused) return 'paused by caretaker';
  if (snapshot.status === 'resting') return 'resting for now';
  if (snapshot.act?.label) return snapshot.act.label;
  if (snapshot.status === 'quiet') return 'sitting quietly';
  return 'wondering what to do';
}

function ClearingScreen({
  slug,
  deploymentMode,
  user,
  friendsCount,
  pendingRequestsCount,
  onOpenAuth,
  onLogout,
}: {
  slug?: string;
  deploymentMode: 'single' | 'multi';
  user: PublicUser | null;
  friendsCount: number;
  pendingRequestsCount: number;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onLogout: () => void;
}) {
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null);
  const gazeMode = useMemo<GazeMode | null>(() => {
    const value = new URLSearchParams(window.location.search).get('gaze');
    return value === 'wide' || value === 'creature' ? value : null;
  }, []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [follow, setFollow] = useState(false);
  const [gentleMotion, setGentleMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [flashes, setFlashes] = useState(false);
  const [activeTab, setActiveTab] = useState<PanelTab>('mind');
  const [panelOpen, setPanelOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Phone chrome: the slim top bar's status sheet and menu sheet, and the speech card above the dock.
  const [statusSheetOpen, setStatusSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [speechId, setSpeechId] = useState<number | null>(null);
  const [speechExpanded, setSpeechExpanded] = useState(false);
  const [cardExpanded, setCardExpanded] = useState(() => !(typeof window !== 'undefined' && (window.matchMedia?.('(max-width: 720px)').matches ?? false)));
  const [insideHome, setInsideHome] = useState(false);
  const [leaveHomeSeq, setLeaveHomeSeq] = useState(0);
  const [activeDream, setActiveDream] = useState<DreamScene | null>(null);
  const [dreamChimeSeq, setDreamChimeSeq] = useState(0);
  const [dreamCaption, setDreamCaption] = useState<string>('');
  const [cameraMode, setCameraMode] = useState<CameraMode>('orbit');
  const [whistleSeq, setWhistleSeq] = useState(0);
  const [minimapState, setMinimapState] = useState<MinimapState | null>(null);
  const [visitors, setVisitors] = useState<VisitorWisp[]>([]);
  const [selfWispId, setSelfWispId] = useState<string | null>(null);
  const selfWispIdRef = useRef<string | null>(null);
  // Arrival notices: ids already seen, and whether the first batch after connecting has landed.
  const seenVisitorIds = useRef(new Set<string>());
  const visitorsInitialized = useRef(false);
  const [watchersOpen, setWatchersOpen] = useState(false);
  const [waveEvent, setWaveEvent] = useState<{ x: number; z: number; seq: number; id?: string } | null>(null);
  const wsSendRef = useRef<((msg: Record<string, unknown>) => void) | null>(null);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [windowShelfOpen, setWindowShelfOpen] = useState(false);
  const [awayDigest, setAwayDigest] = useState<string | null>(null);
  const [self, setSelf] = useState<SelfState>(EMPTY_SELF);
  const { selfTie, selfBond } = self;
  useEffect(() => {
    setSelf((prev) => applySelfSnapshot(prev, snapshot));
  }, [snapshot?.selfTie, snapshot?.selfBond]);
  const [bondOpen, setBondOpen] = useState(false);
  useEffect(() => {
    if (!selfBond) setBondOpen(false);
  }, [selfBond]);
  const awayCheckedFor = useRef<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [touchMove, setTouchMove] = useState<{ x: number; y: number } | null>(null);
  const [stickNub, setStickNub] = useState({ x: 0, y: 0 });
  const stickRef = useRef<HTMLDivElement | null>(null);
  const isCoarsePointer = useMemo(
    () => typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false),
    [],
  );
  const updateStick = useCallback((clientX: number, clientY: number) => {
    const rect = stickRef.current?.getBoundingClientRect();
    if (!rect) return;
    let dx = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    let dy = (clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    setTouchMove({ x: dx, y: dy });
    setStickNub({ x: dx * 34, y: dy * 34 });
  }, []);
  const resetStick = useCallback(() => {
    setTouchMove(null);
    setStickNub({ x: 0, y: 0 });
  }, []);
  const [calendarDismissed, setCalendarDismissed] = useState<string | null>(null);
  const calendarLine = useMemo(() => {
    if (!snapshot?.creature) return null;
    const now = new Date();
    const created = Date.parse(snapshot.creature.createdAt);
    const days = Number.isFinite(created) ? Math.floor((now.getTime() - created) / 86_400_000) : 0;
    if (days > 0 && days % 30 === 0) return `Hatch-day — ${days} days since ${snapshot.creature.name} first woke.`;
    const month = now.getUTCMonth() + 1;
    const day = now.getUTCDate();
    if (month === 6 && day === 21) return 'Summer solstice — the longest day of the year.';
    if (month === 12 && day === 21) return 'Winter solstice — the longest night of the year.';
    return null;
  }, [snapshot?.creature]);
  const [spawnOpen, setSpawnOpen] = useState(false);
  const [spawnPrompt, setSpawnPrompt] = useState('');
  const [spawnPlace, setSpawnPlace] = useState<string>('garden');
  const [spawnAtFeet, setSpawnAtFeet] = useState(false);
  const [spawnPicking, setSpawnPicking] = useState(false);
  const [spawnOffsets, setSpawnOffsets] = useState<{ offsetX: number; offsetZ: number } | null>(null);
  useEffect(() => {
    if (!spawnPicking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSpawnPicking(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [spawnPicking]);

  const [spawnBusy, setSpawnBusy] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [offeringOpen, setOfferingOpen] = useState(false);
  const [wishOpen, setWishOpen] = useState(false);
  const [selectedVisitor, setSelectedVisitor] = useState<SelectedVisitor>(null);
  const [selectedArtifactId, setSelectedArtifactId] = useState<number | null>(null);
  const [selectedCreationId, setSelectedCreationId] = useState<number | null>(null);
  const [armedCreationId, setArmedCreationId] = useState<number | null>(null);
  const [aimPreview, setAimPreview] = useState<AimPreview | null>(null);
  const [liveCreationEvent, setLiveCreationEvent] = useState<{ data: CreationLiveEvent; seq: number } | null>(null);
  const [benchModalSession, setBenchModalSession] = useState<BenchSession | null>(null);
  const [creatureProfileOpen, setCreatureProfileOpen] = useState(false);
  const [hatchPulseCounter, setHatchPulseCounter] = useState(0);
  const [hatchTapCount, setHatchTapCount] = useState(0);
  const [viewPreset, setViewPreset] = useState<{ id: 'clearing' | 'underground' | 'cosmos' | 'wide'; seq: number } | null>(null);
  const [focusTarget, setFocusTarget] = useState<{ x: number; y: number; z: number; seq: number } | null>(null);
  const [showIntro, setShowIntro] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [whatsNewUnseen, setWhatsNewUnseen] = useState(readWhatsNewUnseen);
  const [toast, setToast] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<GrowthCelebration | null>(null);
  const [clockNow, setClockNow] = useState(() => new Date());

  const live = useRef<LiveState>(new LiveState()).current;
  const viewerRef = useRef(user);
  viewerRef.current = user;
  // Creations this browser just made: live broadcast snapshots are shared by all viewers and
  // omit per-viewer `canEdit`, so keep edit rights for our own fresh creations between the
  // HTTP response and the next personalized read.
  const ownedCreationIds = useRef<Set<number>>(new Set());
  // Drops still waiting on their PATCH: a broadcast built before the save must not snap them back.
  const pendingMoves = useRef<PendingMoves>(new Map());
  const moveToken = useRef(0);
  const lastMoveToastAt = useRef(0);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const gotSnapshot = useRef(false);
  const toastTimer = useRef<number | null>(null);
  const introShownFor = useRef<string | null>(null);
  // Newest growth event this browser has seen, per clearing (mirrors localStorage).
  const seenCelebration = useRef<{ key: string; id: number | null } | null>(null);

  // Celebrate growth only when it happens while someone is watching: the first event a browser
  // sees is a quiet baseline, so reloading never replays an old level-up. Meeting a resident
  // before any growth stores a `0` baseline so their very first level-up still celebrates.
  const acceptCelebration = useCallback((event: GrowthCelebration | null | undefined, hasCreature: boolean) => {
    const key = seenCelebrationKey(slug ?? '');
    if (seenCelebration.current?.key !== key) {
      let stored: string | null = null;
      try {
        stored = window.localStorage.getItem(key);
      } catch {
        stored = null;
      }
      seenCelebration.current = { key, id: parseSeenCelebration(stored) };
    }
    const decision = nextCelebration(seenCelebration.current.id, event);
    if (decision.kind === 'ignore' || !event) {
      if (event || !hasCreature || seenCelebration.current.id !== null) return;
      seenCelebration.current = { key, id: 0 };
      try {
        window.localStorage.setItem(key, '0');
      } catch {
        // In-memory baseline still covers this visit.
      }
      return;
    }
    seenCelebration.current = { key, id: event.id };
    try {
      window.localStorage.setItem(key, String(event.id));
    } catch {
      // Storage can be full or blocked; the in-memory ref still prevents repeats this visit.
    }
    if (decision.kind === 'celebrate') setCelebration(event);
  }, [slug]);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  // Where our wisp stands (mirrors the wisp_move we send), so our own wave ripples in the right spot.
  const selfWispPos = useRef<{ x: number; z: number }>({ x: 0, z: 4 });
  const sendWave = useCallback(() => {
    wsSendRef.current?.({ type: 'wisp_wave' });
    const { x, z } = selfWispPos.current;
    setWaveEvent((prev) => ({ x, z, seq: (prev?.seq ?? 0) + 1 }));
  }, []);
  const [wavedRecently, setWavedRecently] = useState(false);
  const wavedTimer = useRef<number | null>(null);
  const waveHello = useCallback(() => {
    if (wavedTimer.current) return;
    sendWave();
    notify('You waved across the clearing.');
    setWavedRecently(true);
    wavedTimer.current = window.setTimeout(() => {
      wavedTimer.current = null;
      setWavedRecently(false);
    }, 2500);
  }, [notify, sendWave]);
  useEffect(() => () => {
    if (wavedTimer.current) window.clearTimeout(wavedTimer.current);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  // Reset snapshot cleanly when navigating between clearings.
  useEffect(() => {
    gotSnapshot.current = false;
    live.resetNudges();
    setSnapshot(null);
    setLoadError(null);
    setSelectedVisitor(null);
    setSelectedArtifactId(null);
    setSelectedCreationId(null);
    setWindowShelfOpen(false);
    setCelebration(null);
    setSelf(EMPTY_SELF);
    setBondOpen(false);
    setArmedCreationId(null);
    setAimPreview(null);
    ownedCreationIds.current = new Set();
    pendingMoves.current.clear();
  }, [slug]);

  useEffect(() => {
    let cancelled = false;
    getWorld(slug)
      .then((data) => {
        if (cancelled) return;
        noteSnapshotReceived(data.worldTime);
        if (gotSnapshot.current) {
          if (data.isOwner) setSnapshot(prev => prev ? { ...prev, isOwner: true } : prev);
          return;
        }
        gotSnapshot.current = true;
        if (data.position) live.setPosition(data.position);
        setSnapshot(data);
        acceptCelebration(data.celebration, Boolean(data.creature));
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : 'Could not reach the clearing.');
      });
    return () => {
      cancelled = true;
    };
  }, [acceptCelebration, live, slug]);

  // Live WebSocket connection.
  useEffect(() => {
    let closed = false;
    let retryTimer: number | null = null;
    let attempt = 0;
    let socket: WebSocket | null = null;

    const handle = (message: ServerMessage) => {
      if (message.type === 'snapshot') {
        noteSnapshotReceived(message.data.worldTime);
        gotSnapshot.current = true;
        const viewer = viewerRef.current;
        setSnapshot(previous => {
          let merged = mergeLiveSnapshot(previous, message.data, viewer ? { id: viewer.id, username: viewer.username } : null);
          if (pendingMoves.current.size > 0) {
            merged = { ...merged, creations: overlayPendingMoves(merged.creations, pendingMoves.current) };
          }
          if (ownedCreationIds.current.size === 0 || merged.creationEditPolicy === 'owner_only') return merged;
          return {
            ...merged,
            creations: merged.creations.map((c) =>
              ownedCreationIds.current.has(c.id) && c.canEdit === undefined ? { ...c, canEdit: true } : c,
            ),
          };
        });
        if (message.data.position) live.setPosition(message.data.position);
        acceptCelebration(message.data.celebration, Boolean(message.data.creature));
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
      if (message.type === 'wisp_self') {
        // A fresh connection: remember who we are and treat the next batch as the initial one.
        selfWispIdRef.current = message.data.id;
        setSelfWispId(message.data.id);
        visitorsInitialized.current = false;
        return;
      }
      if (message.type === 'visitors') {
        const others = message.data.filter((v) => v.id !== selfWispIdRef.current);
        const arrivedIds = new Set(newVisitorIds(seenVisitorIds.current, others, visitorsInitialized.current));
        for (const v of others) seenVisitorIds.current.add(v.id);
        visitorsInitialized.current = true;
        const notice = arrivalNotice(others.filter((v) => arrivedIds.has(v.id)));
        if (notice) notify(notice);
        setVisitors(message.data);
        return;
      }
      if (message.type === 'visitor_wave') {
        // Our own wave already rippled locally when we sent it.
        if (message.data.id === selfWispIdRef.current) return;
        setWaveEvent((prev) => ({ x: message.data.x, z: message.data.z, id: message.data.id, seq: (prev?.seq ?? 0) + 1 }));
        notify(`${message.data.name} waved across the clearing!`);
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
      if (message.type === 'request') {
        setSnapshot((prev) => (prev ? mergeVisitorRequest(prev, message.data) : prev));
        return;
      }
      if (message.type === 'atelier') {
        setSnapshot((prev) => (prev ? { ...prev, liveAtelier: message.data } : prev));
        return;
      }
      if (message.type === 'nudge') {
        live.emitNudge(message.data.kind, message.data);
        return;
      }
      if (message.type === 'reactions') {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                reactions: { ...(prev.reactions ?? {}), [message.data.key]: message.data.counts },
              }
            : prev,
        );
        return;
      }
      if (message.type === 'bench') {
        setSnapshot((prev) => (prev ? { ...prev, activeBench: message.data } : prev));
        if (message.data) {
          setBenchModalSession((prev) => (prev && prev.id === message.data?.id ? message.data : prev));
        }
        return;
      }
      if (message.type === 'visit') {
        setSnapshot((prev) => (prev ? { ...prev, activeVisit: message.data } : prev));
        return;
      }
      if (message.type === 'postcard') {
        setSnapshot((prev) => {
          if (!prev) return prev;
          const existing = prev.postcards ?? [];
          if (existing.some((p) => p.id === message.data.id)) return prev;
          return { ...prev, postcards: [message.data, ...existing].slice(0, 20) };
        });
        return;
      }
      if (message.type === 'entities') {
        setSnapshot((prev) => (prev ? { ...prev, entities: message.data } : prev));
        return;
      }
      if (message.type === 'creation') {
        const event = message.data;
        if (event.kind === 'state') {
          setSnapshot((prev) =>
            prev
              ? { ...prev, creations: prev.creations.map((c) => (c.id === event.id ? { ...c, state: event.state } : c)) }
              : prev,
          );
          return;
        }
        setLiveCreationEvent((prev) => ({ data: event, seq: (prev?.seq ?? 0) + 1 }));
        if (event.kind === 'hit') {
          if (event.targetKind === 'pop') notify(event.label);
          else if (event.points > 0) notify(`${event.label}${event.score ? ` · score ${event.score}` : ''}`);
          return;
        }
        if (event.kind === 'use' && event.text) notify(event.text);
        if (event.kind === 'fx' && event.fx === 'message' && event.text) notify(event.text);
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
      const basePath = slug ? `/ws/${encodeURIComponent(slug)}` : '/ws';
      const query = gazeMode ? '?gaze=1' : '';
      try {
        socket = new WebSocket(`${protocol}://${window.location.host}${basePath}${query}`);
      } catch {
        retryTimer = window.setTimeout(connect, 2000);
        return;
      }
      socket.onopen = () => {
        attempt = 0;
        setConnected(true);
        wsSendRef.current = (msg) => {
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify(msg));
          }
        };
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
        wsSendRef.current = null;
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
  }, [acceptCelebration, live, gazeMode, slug]);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const creatureKey = snapshot?.creature ? `${snapshot.slug ?? 'home'}:${snapshot.creature.name}@${snapshot.creature.createdAt}` : null;
  useEffect(() => {
    if (snapshot?.creature) {
      document.title = `${snapshot.siteName} · ${snapshot.creature.name}, the ${snapshot.creature.species}`;
    } else {
      document.title = snapshot?.siteName ?? 'PopPop';
    }
  }, [snapshot?.creature, snapshot?.siteName]);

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

  const openWhatsNew = useCallback(() => {
    setWhatsNewOpen(true);
    setWhatsNewUnseen(false);
    try {
      window.localStorage.setItem(WHATS_NEW_KEY, APP_VERSION);
    } catch {
      // ignore storage failures
    }
  }, []);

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

  const createdWish = useCallback((wish: VisitorRequest) => {
    setSnapshot((prev) => (prev ? mergeVisitorRequest(prev, wish) : prev));
  }, []);

  const openNote = useCallback((id: number) => setSelectedVisitor({ kind: 'note', id }), []);
  const openOffering = useCallback((id: number) => setSelectedVisitor({ kind: 'offering', id }), []);
  const openCreation = useCallback((id: number) => {
    setArmedCreationId((armed) => (armed !== null && armed !== id ? null : armed));
    if (armedCreationId !== null && armedCreationId !== id) setAimPreview(null);
    setSelectedCreationId(id);
  }, [armedCreationId]);

  const armedCreation = useMemo(
    () => (armedCreationId === null ? null : snapshot?.creations.find((item) => item.id === armedCreationId) ?? null),
    [armedCreationId, snapshot],
  );

  // Drop the armed launcher if the creation disappears (taken down, remixed away, clearing switched).
  useEffect(() => {
    if (armedCreationId !== null && snapshot && !snapshot.creations.some((item) => item.id === armedCreationId)) {
      setArmedCreationId(null);
      setAimPreview(null);
    }
  }, [armedCreationId, snapshot]);

  useEffect(() => {
    if (armedCreationId === null) return;
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.key === 'Escape') {
        setArmedCreationId(null);
        setAimPreview(null);
      } else if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        void interactCreation(armedCreationId, { verb: 'fire', params: { pull: 0.8 }, name: user?.displayName }, slug)
          .then((result) => notify(result.message ? `${result.label} ${result.message}` : result.label))
          .catch((caught) => notify(caught instanceof Error ? caught.message : 'Could not fire that.'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [armedCreationId, notify, slug, user?.displayName]);

  const handleAimRelease = useCallback(
    (aim: AimPreview) => {
      setAimPreview(null);
      if (aim.pull < 0.08) return;
      void interactCreation(
        aim.creationId,
        { verb: 'fire', params: { pull: aim.pull, yaw: aim.yaw, pitch: aim.pitch }, name: user?.displayName },
        slug,
      )
        .then((result) => {
          if (result.message) notify(`${result.label} ${result.message}`);
        })
        .catch((caught) => notify(caught instanceof Error ? caught.message : 'Could not fire that.'));
    },
    [notify, slug, user?.displayName],
  );

  const handleCreationEdited = useCallback((updated: Creation) => {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            creations: prev.creations.map((item) =>
              item.id === updated.id ? { ...item, ...updated, canEdit: updated.canEdit ?? item.canEdit, state: updated.state ?? item.state } : item,
            ),
          }
        : prev,
    );
  }, []);

  // The scene already shows the creation where it was dropped, so nothing is written to the
  // snapshot up front (that would rebuild every creation twice). Resolves false when the scene
  // should snap the mesh back to the snapshot's position.
  const handleMoveCreation = useCallback(
    (id: number, drop: GroundPoint, yaw?: number): boolean | Promise<boolean> => {
      const creation = snapshotRef.current?.creations.find((item) => item.id === id);
      if (!creation) return false;
      if (creation.canEdit !== true) {
        notify('Only its maker or the clearing’s caretaker can move that.');
        return false;
      }
      const previousAnchor = creation.anchor;
      const token = ++moveToken.current;
      pendingMoves.current.set(id, { drop, yaw, token, savedVersion: null });
      return editCreation(id, movePatch(drop, yaw), slug).then(
        (updated) => {
          const current = snapshotRef.current?.creations.find((item) => item.id === id);
          if (!settleMoveSuccess(pendingMoves.current, id, token, updated.version, current?.version)) return true;
          handleCreationEdited(updated);
          const now = Date.now();
          if (shouldToastMove(now, lastMoveToastAt.current)) {
            lastMoveToastAt.current = now;
            notify(`Moved “${updated.title || creation.title}”.`);
          }
          return true;
        },
        (caught) => {
          const current = snapshotRef.current?.creations.find((item) => item.id === id);
          const outcome = resolveMoveFailure(pendingMoves.current, id, token, current, previousAnchor);
          if (outcome.action === 'ignore') return true;
          if (outcome.action === 'revert') {
            setSnapshot((prev) =>
              prev
                ? {
                    ...prev,
                    creations: prev.creations.map((item) =>
                      item.id === id && item.anchor === current?.anchor ? { ...item, anchor: outcome.anchor } : item,
                    ),
                  }
                : prev,
            );
          }
          notify(caught instanceof Error ? caught.message : 'Could not move that.');
          return false;
        },
      );
    },
    [handleCreationEdited, notify, slug],
  );

  const handleCreationCreated = useCallback((created: Creation) => {
    if (created.canEdit) ownedCreationIds.current.add(created.id);
    setSnapshot((prev) => {
      if (!prev) return prev;
      if (prev.creations.some((item) => item.id === created.id)) {
        return {
          ...prev,
          creations: prev.creations.map((item) =>
            item.id === created.id ? { ...item, ...created, canEdit: created.canEdit ?? item.canEdit } : item,
          ),
        };
      }
      return { ...prev, creations: [...prev.creations, created] };
    });
  }, []);

  const handleCreationDeleted = useCallback((id: number) => {
    setSnapshot((prev) => (prev ? { ...prev, creations: prev.creations.filter((item) => item.id !== id) } : prev));
    setSelectedCreationId((current) => (current === id ? null : current));
    setArmedCreationId((current) => (current === id ? null : current));
  }, []);

  const handleNudge = useCallback(
    async (kind: NudgeKind) => {
      try {
        await postNudge(kind, user?.displayName, slug);
        let hint = '';
        if (!soundOn) {
          try {
            if (!window.localStorage.getItem('poppop.soundHint.v1')) {
              window.localStorage.setItem('poppop.soundHint.v1', '1');
              hint = ' (Sound is off — tap the speaker icon to hear the clearing.)';
            }
          } catch {
            // storage unavailable; stay quiet
          }
        }
        notify(`A gentle chime echoed across the clearing.${hint}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'The clearing stayed quiet.');
      }
    },
    [notify, slug, soundOn, user?.displayName],
  );

  const watchPond = useCallback(() => {
    const p = PLACES.pond.feature;
    setFollow(false);
    setFocusTarget(prev => ({ x: p.x, y: 0.4, z: p.z, seq: (prev?.seq ?? 0) + 1 }));
    const requestId = crypto.randomUUID();
    const finish = live.beginLocalNudge('ripple', requestId);
    notify('A ripple crosses your view. The resident can keep sleeping.');
    void postNudge('ripple', user?.displayName, slug, requestId).then(event => {
      finish(event);
      notify('Your ripple reached the other visitors. The resident can keep sleeping.');
    }).catch((err: { status?: number }) => {
      finish();
      // Only a 429 proves the ripple stayed local; a timeout may still have reached everyone.
      notify(err.status === 429
        ? 'A quiet ripple, just in your view. The shared pond is letting the last one settle.'
        : 'A ripple crosses your view. The connection is slow, so others may not see it.');
    });
  }, [live, notify, slug, user?.displayName]);

  const handleToggleReaction = useCallback(
    async (targetKind: 'artifact' | 'journal' | 'creation', targetId: number, kind: ReactionKind) => {
      try {
        const res = await postReaction(targetKind, targetId, kind, slug);
        const key = `${targetKind}:${targetId}`;
        setSnapshot((prev) =>
          prev ? { ...prev, reactions: { ...(prev.reactions ?? {}), [key]: res.counts } } : prev,
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not leave reaction.');
      }
    },
    [notify, slug],
  );

  const handleOpenBench = useCallback(async () => {
    try {
      const session = await startBenchSession(user?.displayName, slug);
      setBenchModalSession(session);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'The tea bench is unavailable right now.');
    }
  }, [notify, slug, user?.displayName]);

  const handleIntroduceNeighbor = useCallback(
    async (handle: string) => {
      try {
        const neighbor = await introduceNeighbor(handle, slug);
        notify(`Introduced ${neighbor.displayName} (@${neighbor.handle}).`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not introduce that neighbor.');
      }
    },
    [slug, notify],
  );

  const handleToggleBlockNeighbor = useCallback(
    async (handle: string, blocked: boolean) => {
      try {
        await setNeighborBlocked(handle, blocked, slug);
        notify(blocked ? `Muted @${handle}.` : `Welcomed @${handle} back.`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not update neighbor.');
      }
    },
    [slug, notify],
  );

  const handleSendPostcard = useCallback(
    async (handle: string, message: string) => {
      try {
        await sendSocialPostcard(handle, message, slug);
        notify(`Sent a postcard to @${handle}.`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not send postcard.');
      }
    },
    [slug, notify],
  );

  const handleStartVisit = useCallback(
    async (handle: string) => {
      try {
        await startSocialVisit(handle, undefined, slug);
        notify(`Waystone visit with @${handle} finished.`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not start Waystone visit.');
      }
    },
    [slug, notify],
  );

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
  const otherVisitors = useMemo(() => visitors.filter((v) => v.id !== selfWispId), [visitors, selfWispId]);
  const watcherText = watcherSummary(otherVisitors, watchers);

  // A fresh thought shows as the phone speech card for a little while (desktop keeps the floating bubble).
  const lastThought = snapshot?.lastThought ?? null;
  useEffect(() => {
    if (showIntro || !lastThought || !isFreshThought(lastThought.createdAt, Date.now())) return;
    setSpeechId(lastThought.id);
    setSpeechExpanded(false);
    const timer = window.setTimeout(() => setSpeechId((id) => (id === lastThought.id ? null : id)), PHONE_THOUGHT_LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [lastThought?.id, showIntro]);
  const watcherCount = Math.max(watchers, otherVisitors.length + 1);
  const closeWatchers = useCallback(() => setWatchersOpen(false), []);
  const hasCreature = Boolean(creature);
  const canInteract = Boolean(snapshot && creature);
  // Only offer camera views that have something to see.
  const features = snapshot?.worldFeatures ?? [];
  const viewPresets = (['clearing', 'underground', 'cosmos', 'wide'] as const).filter((preset) =>
    preset === 'underground'
      ? features.some((f) => f.kind === 'cavern')
      : preset === 'cosmos'
        ? (snapshot?.evolution?.epoch ?? 0) >= 4 || features.some((f) => f.kind === 'cosmos')
        : preset === 'wide'
          ? (snapshot?.worldState?.landRadius ?? 14) > 14 || features.length > 0
          : true,
  );
  const visitorDetail = snapshot && selectedVisitor ? selectedVisitor : null;
  const effectiveDeploymentMode = snapshot?.deploymentMode ?? deploymentMode;
  const clearingSlug = snapshot?.slug ?? slug;

  useEffect(() => {
    if (!snapshot?.creature) return;
    const keySlug = snapshot.slug ?? slug ?? 'home';
    if (awayCheckedFor.current === keySlug) return;
    awayCheckedFor.current = keySlug;
    const storageKey = `poppop.lastSeen.${keySlug}`;
    const prevRaw = localStorage.getItem(storageKey);
    const nowMs = Date.now();
    localStorage.setItem(storageKey, String(nowMs));
    if (!prevRaw) return;
    const prevMs = Number(prevRaw);
    if (!Number.isFinite(prevMs) || nowMs - prevMs < 5 * 60_000) return;

    const newJournals = snapshot.journal.filter((j) => Date.parse(j.createdAt) > prevMs);
    const newCreations = snapshot.creations.filter((c) => Date.parse(c.createdAt) > prevMs);
    const parts: string[] = [];
    if (newJournals.length > 0) parts.push(`wrote “${newJournals[0].title}”`);
    if (newCreations.length > 0) parts.push(`made ${newCreations.length} new work${newCreations.length > 1 ? 's' : ''}`);
    if (parts.length > 0 || (snapshot.status === 'sleeping' && snapshot.dreams?.active)) {
      const name = snapshot.creature.name;
      const tail = snapshot.status === 'sleeping' && snapshot.dreams?.active ? ' — and is dreaming right now.' : '.';
      setAwayDigest(
        parts.length > 0
          ? `While you were away, ${name} ${parts.join(' and ')}${tail}`
          : `Welcome back — ${name} is dreaming beneath the clearing right now.`,
      );
    }
  }, [snapshot, slug]);

  useEffect(() => {
    const onTabKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || activeDream || insideHome || gazeMode) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      setCameraMode((m) => (m === 'orbit' ? 'walk' : 'orbit'));
    };
    window.addEventListener('keydown', onTabKey);
    return () => window.removeEventListener('keydown', onTabKey);
  }, [activeDream, insideHome, gazeMode]);

  useEffect(() => {
    if (!activeDream) {
      setDreamCaption('');
      return;
    }
    const name = snapshot?.creature?.name ?? 'Your PopPop';
    setDreamCaption(`${name} is floating across the starry island, exploring ${activeDream.title.toLowerCase()}. Tap anywhere to send starlight!`);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveDream(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeDream, snapshot?.creature?.name]);

  const handleFloatLantern = useCallback(async () => {
    clearingAudio.playLanternLaunch();
    try {
      await launchPondLantern({ name: user?.displayName }, slug);
      const pond = PLACES.pond.feature;
      setFocusTarget((prev) => ({ x: pond.x, y: 0.35, z: pond.z, seq: (prev?.seq ?? 0) + 1 }));
      notify('A glowing paper lantern drifted onto the pond.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not launch a lantern right now.');
    }
  }, [user?.displayName, notify, slug]);

  const handleSpawnPoint = useCallback(
    (point: { x: number; z: number }) => {
      let bestId: keyof typeof PLACES = 'garden';
      let bestDist = Infinity;
      for (const id of Object.keys(PLACES) as Array<keyof typeof PLACES>) {
        const def = PLACES[id];
        const d = Math.hypot(point.x - def.nav.x, point.z - def.nav.z);
        if (d < bestDist) { bestDist = d; bestId = id; }
      }
      const feature = PLACES[bestId].feature;
      const clamp12 = (v: number) => Math.max(-12, Math.min(12, Number(v.toFixed(2))));
      setSpawnPlace(bestId);
      setSpawnOffsets({ offsetX: clamp12(point.x - feature.x), offsetZ: clamp12(point.z - feature.z) });
      setSpawnPicking(false);
      setSpawnOpen(true);
      notify('Spot chosen — conjure when you are ready.');
    },
    [notify],
  );

  const handleSpawnObject = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      const text = spawnPrompt.trim();
      if (text.length < 2 || spawnBusy) return;
      setSpawnBusy(true);
      try {
        let place = spawnPlace;
        let offsets: { offsetX?: number; offsetZ?: number } = {};
        if (spawnAtFeet && cameraMode === 'walk' && minimapState) {
          let bestId: keyof typeof PLACES = 'garden';
          let bestDist = Infinity;
          for (const id of Object.keys(PLACES) as Array<keyof typeof PLACES>) {
            const def = PLACES[id];
            const d = Math.hypot(minimapState.playerX - def.nav.x, minimapState.playerZ - def.nav.z);
            if (d < bestDist) { bestDist = d; bestId = id; }
          }
          place = bestId;
          const feature = PLACES[bestId].feature;
          const clamp12 = (v: number) => Math.max(-12, Math.min(12, Number(v.toFixed(2))));
          offsets = {
            offsetX: clamp12(minimapState.playerX - feature.x),
            offsetZ: clamp12(minimapState.playerZ - feature.z),
          };
        } else if (spawnOffsets) {
          offsets = spawnOffsets;
        }
        const created = await spawnPromptObject(
          { prompt: text, name: user?.displayName, place, ...offsets },
          slug,
        );
        clearingAudio.playLanternLaunch();
        // The spawn response is personal to this visitor: remember that this fresh creation is ours to edit.
        ownedCreationIds.current.add(created.id);
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                creations: prev.creations.map((item) => (item.id === created.id ? { ...item, canEdit: true } : item)),
              }
            : prev,
        );
        setSpawnOffsets(null);
        setSpawnOpen(false);
        setSpawnPrompt('');
        setFollow(false);
        setFocusTarget((prev) => ({ x: created.x, y: 0.65, z: created.z, seq: (prev?.seq ?? 0) + 1 }));
        notify(`Conjured "${created.title}" into the clearing!`);
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Could not conjure that right now.');
      } finally {
        setSpawnBusy(false);
      }
    },
    [notify, slug, spawnBusy, spawnPlace, spawnPrompt, spawnAtFeet, spawnOffsets, cameraMode, minimapState, user?.displayName],
  );

  const dreamScene = snapshot?.status === 'sleeping' ? snapshot.dreams?.active ?? null : null;
  const openDream = (dream: DreamScene) => {
    clearingAudio.playChime(4, true);
    setPanelOpen(false);
    setActiveDream(dream);
  };
  type DockAction = {
    id: string;
    label: string;
    short: string;
    icon: ReactNode;
    onClick: () => void;
    title: string;
    disabled?: boolean;
    primary: boolean;
    tone?: 'paper' | 'primary';
    className?: string;
    pressed?: boolean;
    hint?: string;
    /** Longer label for the More sheet, when the dock label is a single word. */
    sheetLabel?: string;
  };
  const openWishCount = snapshot?.visitorRequests?.filter((w) => w.status === 'open').length ?? 0;
  const windows = useMemo(() => selectWindows(snapshot?.creations ?? []), [snapshot?.creations]);
  const dockActions: DockAction[] = snapshot
    ? [
        ...(hasCreature
          ? [
              {
                id: 'notes',
                label: 'Field notes',
                short: 'Notes',
                icon: <BookIcon width={16} height={16} />,
                onClick: () => setPanelOpen(true),
                title: 'Open field notes',
                primary: true,
                className: 'dock-notes',
              },
            ]
          : []),
        {
          id: 'note',
          label: 'Leave a note',
          short: 'Write',
          icon: <NoteIcon width={16} height={16} />,
          onClick: () => setNoteOpen(true),
          title: 'Leave a note on the notice post',
          disabled: !canInteract,
          primary: true,
        },
        {
          id: 'offering',
          label: 'Offering',
          short: 'Offer',
          icon: <GiftIcon width={16} height={16} />,
          onClick: () => setOfferingOpen(true),
          title: 'Leave a gift at the offering stone',
          disabled: !canInteract,
          primary: false,
        },
        {
          id: 'wish',
          label: 'Wish',
          sheetLabel: 'Leave a wish',
          short: 'Wish',
          icon: <SparkleIcon width={16} height={16} />,
          onClick: () => setWishOpen(true),
          title: 'Leave the resident a little wish',
          disabled: !canInteract,
          primary: false,
          hint: openWishCount > 0 ? `${openWishCount} open wish${openWishCount === 1 ? '' : 'es'}` : undefined,
        },
        {
          id: 'bench',
          label: 'Bench',
          short: 'Bench',
          icon: <BenchIcon width={16} height={16} />,
          onClick: handleOpenBench,
          title: 'Sit at The Tea Bench for a brief quiet talk',
          disabled: !canInteract || snapshot.benchPolicy === 'off',
          primary: false,
        },
        {
          id: 'chime',
          label: 'Chime',
          short: 'Chime',
          icon: <ChimeIcon width={16} height={16} />,
          onClick: () => {
            clearingAudio.playChime();
            void handleNudge('chime');
          },
          title: 'Ring the wind chime gently',
          disabled: !canInteract,
          primary: false,
        },
        {
          id: 'pond',
          label: 'Pond',
          short: 'Pond',
          icon: <PondIcon width={16} height={16} />,
          onClick: () => {
            clearingAudio.playPondPlop();
            watchPond();
          },
          title: 'Watch the pond without waking the resident',
          disabled: !snapshot,
          primary: true,
        },
        {
          id: 'spawn',
          label: 'Spawn',
          short: 'Spawn',
          icon: <WandIcon width={16} height={16} />,
          onClick: () => setSpawnOpen(true),
          title: 'Conjure any 3D object into the clearing by prompting',
          disabled: !snapshot,
          primary: true,
        },
        ...(windows.length > 0
          ? [
              {
                id: 'windows',
                label: 'Windows',
                sheetLabel: 'The Window Shelf',
                short: 'Windows',
                icon: <WindowIcon width={16} height={16} />,
                onClick: () => setWindowShelfOpen(true),
                title: 'Browse the living windows written by the resident',
                primary: false,
                hint: windowShelfCountLabel(windows.length),
              },
            ]
          : []),
        {
          id: 'sandbox',
          label: 'Sandbox',
          short: 'Works',
          icon: <BookIcon width={16} height={16} />,
          onClick: () => setSandboxOpen(true),
          title: "Open PopPop's Creation Sandbox & iterated works",
          disabled: !snapshot,
          primary: false,
        },
        {
          id: 'lantern',
          label: 'Lantern',
          short: 'Lantern',
          icon: <LanternIcon width={16} height={16} />,
          onClick: handleFloatLantern,
          title: 'Float a glowing paper lantern onto the pond',
          disabled: !snapshot,
          primary: false,
        },
        ...(dreamScene
          ? [
              {
                id: 'dream',
                label: 'Dream',
                short: 'Dream',
                icon: <SparkleIcon width={16} height={16} />,
                onClick: () => openDream(dreamScene),
                title: "Step inside the sleeping PopPop's 3D dream",
                primary: true,
                tone: 'primary' as const,
              },
            ]
          : []),
        {
          id: 'sound',
          label: soundOn ? 'Sound' : 'Muted',
          short: soundOn ? 'On' : 'Off',
          icon: soundOn ? <SoundOnIcon width={16} height={16} /> : <SoundOffIcon width={16} height={16} />,
          onClick: () => setSoundOn(clearingAudio.toggle()),
          title: soundOn ? 'Mute ambient soundscape' : 'Enable gentle ambient soundscape',
          primary: false,
          pressed: soundOn,
          hint: soundOn ? 'On — tap to mute' : 'Off — tap to enable',
        },
      ]
    : [];
  const dockTab = activeDockTab({
    panelOpen,
    moreOpen,
    noteOpen,
    spawnOpen: spawnOpen || spawnPicking,
    moreChildOpen: offeringOpen || wishOpen || sandboxOpen || windowShelfOpen || Boolean(benchModalSession),
  });
  const speechThought = speechId !== null && lastThought?.id === speechId ? lastThought : null;

  return (
    <div
      className={`app${gazeMode ? ' gaze-mode' : ''}${!gazeMode && effectiveDeploymentMode === 'multi' ? ' has-top-nav' : ''}`}
    >
      <ErrorBoundary variant="overlay" label="The 3D clearing">
      <Suspense fallback={<WorldLoading />}>
      <WorldCanvas
        snapshot={snapshot}
        live={live}
        follow={follow}
        gentleMotion={gentleMotion}
        flashes={flashes}
        gaze={gazeMode}
        hatchPulseCounter={hatchPulseCounter}
        viewPreset={viewPreset}
        focusTarget={focusTarget}
        onSelectNote={openNote}
        onSelectOffering={openOffering}
        onSelectCreation={openCreation}
        onSelectBench={handleOpenBench}
        onSelectCreature={() => setCreatureProfileOpen(true)}
        onSelectGuest={() => {
          setActiveTab('neighbors');
          setPanelOpen(true);
        }}
        onSelectCompanion={(id) => {
          const comp = snapshot?.companions?.find((c) => c.id === id);
          if (comp) {
            notify(`${comp.name} (${comp.species} · ${comp.role}): ${comp.personality}`);
          }
        }}
        onTapHatchPod={() => setHatchTapCount((c) => c + 1)}
        onHomeChange={setInsideHome}
        leaveHomeSeq={leaveHomeSeq}
        onSelectPond={watchPond}
        onPondSighting={(key) => {
          const species = key.split(':')[0] as PondSpecies;
          if (POND_SPECIES[species]) recordSighting(snapshot?.slug ?? slug ?? 'home', species, POND_SPECIES[species].description);
        }}
        activeDream={activeDream}
        dreamChimeSeq={dreamChimeSeq}
        cameraMode={cameraMode}
        whistleSeq={whistleSeq}
        touchMove={touchMove}
        spawnPicking={spawnPicking}
        onSpawnPoint={handleSpawnPoint}
        armedCreationId={armedCreationId}
        liveEvent={liveCreationEvent}
        onAimPreview={setAimPreview}
        onAimRelease={handleAimRelease}
        onMoveCreation={handleMoveCreation}
        visitors={otherVisitors}
        waveEvent={waveEvent}
        onMinimapUpdate={(state) => {
          setMinimapState(state);
          selfWispPos.current = { x: state.playerX, z: state.playerZ };
          wsSendRef.current?.({ type: 'wisp_move', x: state.playerX, z: state.playerZ, yaw: state.playerYaw });
        }}
        onWhistle={() => {
          sendWave();
          if (canInteract) void postNudge('whistle', user?.displayName ?? undefined, slug).catch(() => {});
          const name = snapshot?.creature?.name ?? 'Your PopPop';
          notify(`You whistled gently — ${name} perked up and waved!`);
        }}
        onSelectDreamBubble={() => {
          if (snapshot?.dreams?.active) {
            setPanelOpen(false);
            setActiveDream(snapshot.dreams.active);
          }
        }}
        onDreamChime={(count) => {
          const name = snapshot?.creature?.name ?? 'Your PopPop';
          const lines = [
            `${name} fluttered over to investigate your starlight chime!`,
            `Golden sparks drifted up into the aurora as ${name} spun in midair.`,
            `${name} hummed softly along with the ringing dream note.`,
            `A warm ripple spread across the island — ${name} chased the glowing embers!`,
          ];
          setDreamCaption(lines[(count - 1) % lines.length]);
        }}
        onSelectPet={() => {
          const petName = snapshot?.pet?.name ?? 'The pocket kite';
          notify(`${petName} caught your yarn ribbon and did a joyful loop!`);
        }}
      />
      </Suspense>
      </ErrorBoundary>
      {activeDream && (
        <>
          <div
            className="dream-hud-top"
            role="dialog"
            aria-label="Watching a dream"
            style={{
              position: 'fixed',
              top: '18px',
              left: '18px',
              zIndex: 40,
              maxWidth: 'min(90vw, 340px)',
              background: 'rgba(13, 18, 38, 0.72)',
              color: '#eef2ff',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              border: '1px solid rgba(180, 210, 255, 0.22)',
              borderRadius: '18px',
              padding: '0.8rem 1rem',
              boxShadow: '0 14px 36px rgba(0, 0, 0, 0.38)',
            }}
          >
            <div style={{ fontSize: '0.64rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: '#a8c2ff', fontWeight: 650 }}>
              {creature?.name ?? 'PopPop'}’s Dream · {activeDream.kind}
            </div>
            <div style={{ fontSize: '0.96rem', fontWeight: 650, marginTop: '0.2rem', lineHeight: 1.25 }}>
              {activeDream.title}
            </div>
            <p style={{ margin: '0.38rem 0 0', fontSize: '0.78rem', lineHeight: 1.4, opacity: 0.84 }}>
              {activeDream.brokenRule}
            </p>
          </div>

          <div
            className="dream-hud-bottom"
            style={{
              position: 'fixed',
              bottom: '20px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 40,
              maxWidth: 'min(94vw, 680px)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              background: 'rgba(13, 18, 38, 0.78)',
              color: '#eef2ff',
              backdropFilter: 'blur(18px)',
              WebkitBackdropFilter: 'blur(18px)',
              border: '1px solid rgba(180, 210, 255, 0.24)',
              borderRadius: '999px',
              padding: '0.45rem 0.55rem 0.45rem 0.95rem',
              boxShadow: '0 16px 40px rgba(0, 0, 0, 0.42)',
            }}
          >
            <span style={{ fontSize: '0.78rem', color: '#ffe8a8', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {dreamCaption || `Click anywhere in the dream to call ${creature?.name ?? 'them'} with stardust`}
            </span>
            <button
              type="button"
              className="btn"
              style={{
                background: 'rgba(255, 224, 150, 0.16)',
                color: '#fff3cf',
                border: '1px solid rgba(255, 224, 150, 0.36)',
                padding: '7px 13px',
                fontSize: '0.76rem',
                whiteSpace: 'nowrap',
              }}
              onClick={() => setDreamChimeSeq((n) => n + 1)}
            >
              <SparkleIcon width={15} height={15} />
              Ring chime
            </button>
            <button
              type="button"
              className="btn btn-paper"
              style={{ padding: '7px 14px', fontSize: '0.76rem', whiteSpace: 'nowrap' }}
              onClick={() => setActiveDream(null)}
            >
              Return to clearing
            </button>
          </div>
        </>
      )}
      <div className="scene-vignette" aria-hidden="true" />

      {!gazeMode && !activeDream && effectiveDeploymentMode === 'multi' && (
        <nav className="top-nav" aria-label="World navigation">
          <button type="button" className="nav-pill" onClick={() => navigate('/meadow')}>
            Meadow
          </button>
          <button type="button" className="nav-pill" onClick={() => navigate('/friends')}>
            Friends
            {pendingRequestsCount > 0 ? (
              <span className="nav-badge alert" title="Incoming friend requests">
                {pendingRequestsCount}
              </span>
            ) : friendsCount > 0 ? (
              <span className="nav-badge" title="Online friends">
                {friendsCount}
              </span>
            ) : null}
          </button>
          <button type="button" className="nav-pill accent" onClick={() => navigate('/hatch')}>
            Hatch<span className="label-full"> yours</span>
          </button>
          {snapshot?.isOwner && clearingSlug && (
            <button
              type="button"
              className="nav-pill"
              onClick={() => navigate(`/c/${clearingSlug}/settings`)}
            >
              Settings
            </button>
          )}
          {user ? (
            <button
              type="button"
              className="nav-pill"
              onClick={onLogout}
              title={`Signed in as ${user.username}. Click to sign out.`}
            >
              <span className="label-full">{user.displayName} · </span>Sign out
            </button>
          ) : (
            <button type="button" className="nav-pill" onClick={() => onOpenAuth('login')}>
              Sign in
            </button>
          )}
        </nav>
      )}

      {snapshot && !activeDream && !gazeMode && (
        <div className="phone-topbar" role="banner">
          <button
            type="button"
            className="status-chip"
            onClick={() => setStatusSheetOpen(true)}
            aria-haspopup="dialog"
            aria-label={creature ? `${creature.name}: ${activityText(snapshot)}. Show details.` : 'Show clearing details'}
          >
            <LeafMark className="status-chip-leaf" width={16} height={16} />
            <span className="status-chip-name">{creature?.name ?? snapshot.siteName}</span>
            <span
              className={`pulse status-chip-pulse${snapshot.status === 'quiet' || snapshot.status === 'resting' ? ' dim' : ''}`}
              aria-hidden="true"
            />
            <span className="status-chip-text">{creature ? capitalize(activityText(snapshot)) : 'something is stirring…'}</span>
            <ChevronIcon className="status-chip-chevron" width={14} height={14} />
          </button>
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setMenuOpen(true)}
            aria-haspopup="dialog"
            aria-label="Open menu"
          >
            <MenuIcon width={20} height={20} />
            {(whatsNewUnseen || pendingRequestsCount > 0) && <span className="whats-new-dot mobile-menu-dot" aria-hidden="true" />}
          </button>
        </div>
      )}

      {snapshot && !activeDream && (
        <header className={`masthead${panelOpen ? ' masthead-behind' : ''}${cardExpanded ? ' masthead-expanded' : ''}`}>
          <div className="brand-row">
            <LeafMark className="brand-leaf" width={18} height={18} />
            <span className="brand">{snapshot.siteName}</span>
            <span className="brand-tag">{slug ? `/c/${slug}` : 'a small world'}</span>
          </div>
          {creature ? (
            <>
              <h1 className="creature-title">
                {creature.name}
                <span className="creature-species">the {creature.species}</span>
              </h1>
              <p className="activity-line">
                <span className={`pulse${snapshot.status === 'quiet' || snapshot.status === 'resting' ? ' dim' : ''}`} aria-hidden="true" />
                <span className="activity-text">{capitalize(activityText(snapshot))}</span>
                <button
                  type="button"
                  className="masthead-toggle"
                  onClick={() => setCardExpanded((v) => !v)}
                  aria-expanded={cardExpanded}
                  aria-label={cardExpanded ? 'Hide creature details' : 'Show creature details'}
                >
                  <ChevronIcon width={16} height={16} />
                </button>
              </p>
              <div className={`masthead-details${cardExpanded ? ' open' : ''}`}>
                <p className="creature-meta">
                  {snapshot.mood ? `feeling ${snapshot.mood}` : 'settling in'}
                  <span className="dot-sep">·</span>
                  {phase === 'night' ? <MoonIcon width={13} height={13} /> : <SunIcon width={13} height={13} />}
                  {phaseLabel(phase)} {clockLabel}
                  <span className="meta-watchers">
                    <span className="dot-sep">·</span>
                    <button
                      type="button"
                      className="meta-watchers-button"
                      data-watchers-trigger
                      onClick={() => setWatchersOpen((open) => !open)}
                      aria-expanded={watchersOpen}
                    >
                      {watcherText}
                    </button>
                  </span>
                </p>
                {snapshot.growth && (
                  <div style={{ marginTop: '6px' }}>
                    <span className="growth-chip">
                      Level {snapshot.growth.level} · {snapshot.growth.stageLabel} · {formatAge(snapshot.growth.createdAt, clockNow)}
                    </span>
                  </div>
                )}
                {!insideHome && !gazeMode && (
                  <RightNowCard
                    snapshot={snapshot}
                    onOpenDiary={() => {
                      setActiveTab('journal');
                      setPanelOpen(true);
                    }}
                    onEnterDream={
                      snapshot.status === 'sleeping' && snapshot.dreams?.active
                        ? () => {
                            clearingAudio.playChime(4, true);
                            setPanelOpen(false);
                            setActiveDream(snapshot.dreams!.active!);
                          }
                        : undefined
                    }
                  />
                )}
              </div>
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

      {snapshot && hasCreature && insideHome && (
        <div className="home-banner" role="status">
          <span>
            Inside {creature?.name}'s Hollow
            <small>Drag to look around</small>
          </span>
          <button type="button" className="btn btn-paper" onClick={() => setLeaveHomeSeq((n) => n + 1)}>
            <DoorIcon width={16} height={16} />
            Step outside
          </button>
        </div>
      )}

      {awayDigest && !activeDream && !gazeMode && (
        <div
          className="away-digest-banner"
          role="status"
          style={{
            position: 'fixed',
            top: '68px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 18,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '8px 14px',
            borderRadius: '999px',
            background: 'rgba(251, 246, 234, 0.96)',
            border: '1.5px solid rgba(58, 49, 36, 0.32)',
            color: '#2c251c',
            fontSize: '0.78rem',
            fontWeight: 600,
            boxShadow: '0 10px 26px rgba(10, 16, 12, 0.18)',
            maxWidth: '90vw',
          }}
        >
          <span>✦ {awayDigest}</span>
          <button
            type="button"
            className="rn-close"
            onClick={() => setAwayDigest(null)}
            aria-label="Dismiss welcome back message"
          >
            ×
          </button>
        </div>
      )}

      {calendarLine && calendarDismissed !== calendarLine && !activeDream && !gazeMode && (
        <div
          className="calendar-banner"
          role="status"
          style={{
            position: 'fixed',
            top: '112px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 17,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '6px 12px',
            borderRadius: '999px',
            background: 'rgba(251, 246, 234, 0.92)',
            border: '1.5px dashed rgba(58, 49, 36, 0.32)',
            color: '#2c251c',
            fontSize: '0.74rem',
            fontWeight: 600,
            boxShadow: '0 8px 20px rgba(10, 16, 12, 0.14)',
            maxWidth: '90vw',
          }}
        >
          <span>✦ {calendarLine}</span>
          <button
            type="button"
            className="rn-close"
            onClick={() => setCalendarDismissed(calendarLine)}
            aria-label="Dismiss calendar note"
          >
            ×
          </button>
        </div>
      )}

      {snapshot && hasCreature && !activeDream && !gazeMode && (
        <NeedsBar snapshot={snapshot} />
      )}

      {snapshot && hasCreature && !insideHome && !activeDream && cameraMode === 'walk' && (
        <div className="walk-hint-pill" role="status">
          W / A / S / D move · drag to look · E whistle · Tab switch camera
        </div>
      )}

      {spawnPicking && (
        <div
          className="calendar-banner"
          role="status"
          style={{
            position: 'fixed',
            top: '140px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 19,
            padding: '7px 14px',
            borderRadius: '999px',
            background: 'rgba(251, 246, 234, 0.95)',
            border: '1.5px solid rgba(58, 49, 36, 0.35)',
            color: '#2c251c',
            fontSize: '0.78rem',
            fontWeight: 600,
            boxShadow: '0 10px 26px rgba(10, 16, 12, 0.18)',
            pointerEvents: 'none',
          }}
        >
          ✦ Click anywhere in the clearing to place your piece · Esc cancels
        </div>
      )}

      {cameraMode === 'walk' && isCoarsePointer && !activeDream && !gazeMode && (
        <div
          className="walk-stick"
          ref={stickRef}
          role="application"
          aria-label="Walk joystick"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            updateStick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (e.buttons) updateStick(e.clientX, e.clientY);
          }}
          onPointerUp={resetStick}
          onPointerCancel={resetStick}
        >
          <div
            className="walk-stick-nub"
            style={{ transform: `translate(calc(-50% + ${stickNub.x}px), calc(-50% + ${stickNub.y}px))` }}
          />
        </div>
      )}

      {snapshot && hasCreature && !insideHome && !activeDream && !gazeMode && (
        <div className="view-tools">
          {cameraMode === 'walk' && (
            <Minimap
              state={minimapState}
              onToggleMode={() => setCameraMode('orbit')}
              onWhistle={() => setWhistleSeq((n) => n + 1)}
            />
          )}
          <button
            type="button"
            className={`tool-button${cameraMode === 'walk' ? ' active' : ''}`}
            onClick={() => {
              setViewMenuOpen(false);
              setCameraMode((m) => (m === 'orbit' ? 'walk' : 'orbit'));
            }}
            title="Switch between First-Person Walk Mode and God View (Tab)"
            aria-label={cameraMode === 'walk' ? 'Exit walk mode' : 'Walk inside the clearing'}
          >
            <WalkIcon className="tool-icon" width={18} height={18} />
            <span className="tool-label">{cameraMode === 'walk' ? 'Exit walk' : 'Walk inside'}</span>
          </button>
          <div className="view-popover-anchor">
            <button
              type="button"
              className={`tool-button${viewMenuOpen ? ' active' : ''}`}
              onClick={() => setViewMenuOpen((v) => !v)}
              aria-expanded={viewMenuOpen}
              aria-label="View and camera options"
            >
              <CameraIcon className="tool-icon" width={18} height={18} />
              <span className="tool-label">View ▾</span>
            </button>
            {viewMenuOpen && (
              <div className="view-popover" role="menu">
                <button type="button" className="view-popover-item" onClick={() => setGentleMotion((v) => !v)}>
                  <span>Gentle motion</span>
                  <span>{gentleMotion ? 'On' : 'Off'}</span>
                </button>
                <button type="button" className="view-popover-item" onClick={() => setFlashes((v) => !v)}>
                  <span>Lightning flashes</span>
                  <span>{flashes ? 'On' : 'Off'}</span>
                </button>
                {cameraMode === 'orbit' && (
                  <>
                    <button
                      type="button"
                      className="view-popover-item"
                      onClick={() => {
                        setFollow((v) => !v);
                        setViewMenuOpen(false);
                      }}
                    >
                      <span>Follow {creature?.name}</span>
                      <span>{follow ? 'On' : 'Off'}</span>
                    </button>
                    {viewPresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="view-popover-item"
                        onClick={() => {
                          setFollow(false);
                          setViewPreset((prev) => ({ id: preset, seq: (prev?.seq ?? 0) + 1 }));
                          setViewMenuOpen(false);
                        }}
                      >
                        <span>
                          Camera:{' '}
                          {preset === 'clearing'
                            ? 'Clearing'
                            : preset === 'underground'
                              ? 'Underground'
                              : preset === 'cosmos'
                                ? 'Cosmos'
                                : 'Horizon'}
                        </span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {snapshot && hasCreature && (
        <SidePanel
          snapshot={snapshot}
          slug={slug}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
          onOpenNote={openNote}
          onOpenOffering={openOffering}
          onOpenArtifact={(id) => setSelectedArtifactId(id)}
          onOpenCreation={openCreation}
          onToggleReaction={handleToggleReaction}
          onIntroduceNeighbor={handleIntroduceNeighbor}
          onToggleBlockNeighbor={handleToggleBlockNeighbor}
          onSendPostcard={handleSendPostcard}
          onStartVisit={handleStartVisit}
          onFocusPoint={(x, y, z) => {
            setFollow(false);
            setFocusTarget((prev) => ({ x, y, z, seq: (prev?.seq ?? 0) + 1 }));
            if (window.innerWidth <= 900) setPanelOpen(false);
          }}
          onEnterDream={(dream) => {
            setPanelOpen(false);
            clearingAudio.playChime(4, true);
            setActiveDream(dream);
          }}
        />
      )}

      {snapshot && snapshot.activeVisit && snapshot.activeVisit.status === 'active' && (
        <div className="visit-banner" role="status">
          <div className="visit-banner-text">
            <strong>
              {snapshot.activeVisit.direction === 'inbound'
                ? `${snapshot.activeVisit.peerName} is visiting at The Waystone`
                : `${creature?.name ?? 'Your creature'} is visiting ${snapshot.activeVisit.peerName}`}
            </strong>
            {snapshot.activeVisit.turns.length > 0 && (
              <span>
                “{snapshot.activeVisit.turns[snapshot.activeVisit.turns.length - 1].text}”
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn-inline"
            onClick={() => {
              setActiveTab('neighbors');
              setPanelOpen(true);
            }}
          >
            Listen
          </button>
        </div>
      )}


      {snapshot && !panelOpen && !gazeMode && !activeDream && (
        <div className="corner-pills">
          <button
            type="button"
            className="whats-new-pill"
            onClick={openWhatsNew}
            aria-label={`What's new in v${APP_VERSION}${whatsNewUnseen ? ' (new)' : ''}`}
            title="What's new"
          >
            <SparkleIcon width={14} height={14} />
            <span>What’s new</span>
            {whatsNewUnseen && <span className="whats-new-dot" aria-hidden="true" />}
          </button>
          {hasCreature && (
            <button type="button" className="panel-toggle" onClick={() => setPanelOpen(true)} aria-label="Open field notes">
              <NoteIcon width={16} height={16} />
              Field notes
            </button>
          )}
        </div>
      )}

      {snapshot && !activeDream && (
        <div className="bottom-bar">
          <div className="action-buttons" role="toolbar" aria-label="Visit">
            {dockActions.map((action) => (
              <button
                key={action.id}
                type="button"
                className={`btn ${action.tone === 'primary' ? 'btn-primary' : 'btn-paper'}${action.primary ? ' dock-primary' : ' dock-secondary'}${action.className ? ` ${action.className}` : ''}${dockTab === action.id ? ' is-active' : ''}`}
                onClick={action.onClick}
                disabled={action.disabled}
                title={action.title}
                aria-pressed={action.id === 'sound' ? action.pressed : undefined}
                aria-current={dockTab === action.id ? 'true' : undefined}
              >
                {action.icon}
                <span className="label-full">{action.label}</span>
                <span className="label-short">{action.short}</span>
              </button>
            ))}
            <button
              type="button"
              className={`btn btn-paper dock-more${dockTab === 'more' ? ' is-active' : ''}`}
              onClick={() => setMoreOpen(true)}
              title="More actions"
              aria-current={dockTab === 'more' ? 'true' : undefined}
            >
              <SparkleIcon width={16} height={16} />
              {whatsNewUnseen && <span className="whats-new-dot dock-more-dot" aria-label="(something new)" />}
              <span className="label-full">More</span>
              <span className="label-short">More</span>
            </button>
          </div>
          <div className={`presence${otherVisitors.length > 0 ? ' has-others' : ''}`}>
            <button
              type="button"
              className="presence-button"
              data-watchers-trigger
              onClick={() => setWatchersOpen((open) => !open)}
              aria-expanded={watchersOpen}
              aria-label={`${watcherText}. See who's here and wave.`}
            >
              <EyeIcon className="presence-eye" width={16} height={16} />
              {otherVisitors.length > 0 && (
                <span className="presence-dots" aria-hidden="true">
                  {otherVisitors.slice(0, 3).map((v) => (
                    <span key={v.id} className="watcher-dot" style={{ background: v.color }} />
                  ))}
                </span>
              )}
              <span className="presence-text" aria-live="polite">{watcherText}</span>
              <span className="presence-count" aria-hidden="true">{watcherCount}</span>
              <span className="presence-short" aria-hidden="true">
                {watcherCount} watching
              </span>
            </button>
            {selfTie && selfTie.interactionsCount > 0 && snapshot?.creature && (
              <button
                type="button"
                className="tie-chip tie-chip-btn"
                title={`${snapshot.creature.name} remembers your ${selfTie.interactionsCount} visit${selfTie.interactionsCount === 1 ? '' : 's'} — see your bond`}
                aria-haspopup="dialog"
                disabled={!selfBond}
                onClick={() => setBondOpen(true)}
              >
                {snapshot.creature.name} recognizes you · visit {selfTie.interactionsCount}
              </button>
            )}
          </div>
        </div>
      )}

      {speechThought && snapshot && hasCreature && !panelOpen && !insideHome && !activeDream && !gazeMode && cameraMode === 'orbit' && (
        <div className={`phone-speech${speechExpanded ? ' expanded' : ''}`} role="status" aria-live="polite">
          <button
            type="button"
            className="phone-speech-body"
            onClick={() => setSpeechExpanded((v) => !v)}
            aria-expanded={speechExpanded}
            aria-label={`${creature?.name ?? 'The resident'} thinks: ${speechThought.body}`}
          >
            <span className="phone-speech-leaf" aria-hidden="true">
              <LeafMark width={14} height={14} />
            </span>
            <span className="phone-speech-text">
              <span className="phone-speech-who">{creature?.name} thinks</span>
              <span className="phone-speech-words">“{speechExpanded ? speechThought.body.trim() : speechPreview(speechThought.body)}”</span>
            </span>
          </button>
          <button type="button" className="phone-speech-close" onClick={() => setSpeechId(null)} aria-label="Dismiss thought">
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}

      {statusSheetOpen && snapshot && !activeDream && (
        <Modal onClose={() => setStatusSheetOpen(false)} labelledBy="status-sheet-title" sheet className="status-sheet">
          <p className="kicker status-sheet-kicker">
            <LeafMark width={14} height={14} />
            {snapshot.siteName}
            <span className="status-sheet-slug">{slug ? `/c/${slug}` : 'a small world'}</span>
          </p>
          <h2 id="status-sheet-title" className="status-sheet-name">
            {creature?.name ?? 'Something is stirring'}
            {creature && <span className="status-sheet-species">the {creature.species}</span>}
          </h2>
          {creature && (
            <>
              <p className="status-sheet-activity">
                <span className={`pulse${snapshot.status === 'quiet' || snapshot.status === 'resting' ? ' dim' : ''}`} aria-hidden="true" />
                {capitalize(activityText(snapshot))}
              </p>
              <p className="status-sheet-meta">
                <span>{snapshot.mood ? `feeling ${snapshot.mood}` : 'settling in'}</span>
                <span className="status-sheet-meta-time">
                  {phase === 'night' ? <MoonIcon width={13} height={13} /> : <SunIcon width={13} height={13} />}
                  {phaseLabel(phase)} {clockLabel}
                </span>
                {snapshot.growth && (
                  <span className="growth-chip">
                    Level {snapshot.growth.level} · {snapshot.growth.stageLabel} · {formatAge(snapshot.growth.createdAt, clockNow)}
                  </span>
                )}
              </p>
              {!insideHome && (
                <RightNowCard
                  snapshot={snapshot}
                  onOpenDiary={() => {
                    setStatusSheetOpen(false);
                    setActiveTab('journal');
                    setPanelOpen(true);
                  }}
                  onEnterDream={
                    snapshot.status === 'sleeping' && snapshot.dreams?.active
                      ? () => {
                          setStatusSheetOpen(false);
                          openDream(snapshot.dreams!.active!);
                        }
                      : undefined
                  }
                />
              )}
              <div className="status-sheet-actions">
                <button
                  type="button"
                  className="btn btn-paper"
                  onClick={() => {
                    setStatusSheetOpen(false);
                    setActiveTab('mind');
                    setPanelOpen(true);
                  }}
                >
                  <BookIcon width={16} height={16} />
                  Field notes
                </button>
                {!insideHome && (
                  <button
                    type="button"
                    className="btn btn-paper"
                    onClick={() => {
                      setStatusSheetOpen(false);
                      setFollow(true);
                    }}
                  >
                    <FollowIcon width={16} height={16} />
                    Follow {creature.name}
                  </button>
                )}
              </div>
            </>
          )}
          {!connected && snapshot.status !== 'genesis' && <p className="offline-line">reconnecting to the clearing…</p>}
          <button
            type="button"
            className="status-sheet-watchers"
            data-watchers-trigger
            onClick={() => {
              setStatusSheetOpen(false);
              setWatchersOpen(true);
            }}
          >
            <EyeIcon width={14} height={14} />
            <span>{watcherText}</span>
            <span className="more-sheet-watchers-cta">See who’s here</span>
          </button>
        </Modal>
      )}

      {menuOpen && snapshot && !activeDream && (
        <Modal onClose={() => setMenuOpen(false)} labelledBy="phone-menu-title" sheet className="phone-menu-sheet">
          <p className="kicker">{snapshot.siteName}</p>
          <h2 id="phone-menu-title" className="modal-title">
            Menu
          </h2>
          {effectiveDeploymentMode === 'multi' && (
            <div className="more-sheet-list phone-menu-group" role="group" aria-label="Go to">
              <button type="button" className="btn btn-paper more-sheet-item" onClick={() => { setMenuOpen(false); navigate('/meadow'); }}>
                <MeadowIcon width={16} height={16} />
                <span className="more-sheet-label">Meadow</span>
                <span className="more-sheet-hint">every clearing</span>
              </button>
              <button type="button" className="btn btn-paper more-sheet-item" onClick={() => { setMenuOpen(false); navigate('/friends'); }}>
                <FriendsIcon width={16} height={16} />
                <span className="more-sheet-label">
                  Friends
                  {pendingRequestsCount > 0 && <span className="nav-badge alert">{pendingRequestsCount}</span>}
                </span>
                {friendsCount > 0 && <span className="more-sheet-hint">{friendsCount} online</span>}
              </button>
              <button type="button" className="btn btn-paper more-sheet-item phone-menu-accent" onClick={() => { setMenuOpen(false); navigate('/hatch'); }}>
                <EggIcon width={16} height={16} />
                <span className="more-sheet-label">Hatch yours</span>
              </button>
              {snapshot.isOwner && clearingSlug && (
                <button type="button" className="btn btn-paper more-sheet-item" onClick={() => { setMenuOpen(false); navigate(`/c/${clearingSlug}/settings`); }}>
                  <GearIcon width={16} height={16} />
                  <span className="more-sheet-label">Settings</span>
                </button>
              )}
              {user ? (
                <button type="button" className="btn btn-paper more-sheet-item" onClick={() => { setMenuOpen(false); onLogout(); }}>
                  <UserIcon width={16} height={16} />
                  <span className="more-sheet-label">Sign out</span>
                  <span className="more-sheet-hint">{user.displayName}</span>
                </button>
              ) : (
                <button type="button" className="btn btn-paper more-sheet-item" onClick={() => { setMenuOpen(false); onOpenAuth('login'); }}>
                  <UserIcon width={16} height={16} />
                  <span className="more-sheet-label">Sign in</span>
                </button>
              )}
            </div>
          )}
          <div className="more-sheet-list phone-menu-group" role="group" aria-label="In this clearing">
            {hasCreature && (
              <button type="button" className="btn btn-paper more-sheet-item" onClick={() => { setMenuOpen(false); setPanelOpen(true); }}>
                <BookIcon width={16} height={16} />
                <span className="more-sheet-label">Field notes</span>
                <span className="more-sheet-hint">mind, journal, projects</span>
              </button>
            )}
            {windows.length > 0 && (
              <button type="button" className="btn btn-paper more-sheet-item" onClick={() => { setMenuOpen(false); setWindowShelfOpen(true); }}>
                <WindowIcon width={16} height={16} />
                <span className="more-sheet-label">The Window Shelf</span>
                <span className="more-sheet-hint">{windowShelfCountLabel(windows.length)}</span>
              </button>
            )}
            <button type="button" className="btn btn-paper more-sheet-item" onClick={() => { setMenuOpen(false); openWhatsNew(); }}>
              <SparkleIcon width={16} height={16} />
              <span className="more-sheet-label">
                What’s new
                {whatsNewUnseen && <span className="whats-new-dot" aria-label="(new)" />}
              </span>
              <span className="more-sheet-hint">v{APP_VERSION}</span>
            </button>
          </div>
        </Modal>
      )}

      {watchersOpen && snapshot && !activeDream && !gazeMode && (
        <WatchersPanel
          others={otherVisitors}
          watchers={watchers}
          waved={wavedRecently}
          onWave={waveHello}
          onClose={closeWatchers}
        />
      )}

      {moreOpen && snapshot && !activeDream && (
        <Modal onClose={() => setMoreOpen(false)} labelledBy="more-actions-title" sheet>
          <p className="kicker">Visit</p>
          <h2 id="more-actions-title" className="modal-title">
            More things to do
          </h2>
          <div className="more-sheet-list">
            {dockActions
              .filter((action) => !action.primary)
              .map((action) => (
                <button
                  key={action.id}
                  type="button"
                  className="btn btn-paper more-sheet-item"
                  onClick={() => {
                    setMoreOpen(false);
                    action.onClick();
                  }}
                  disabled={action.disabled}
                  title={action.title}
                >
                  {action.icon}
                  <span className="more-sheet-label">{action.sheetLabel ?? action.label}</span>
                  {action.hint && <span className="more-sheet-hint">{action.hint}</span>}
                </button>
              ))}
            <button
              type="button"
              className="btn btn-paper more-sheet-item"
              onClick={() => {
                setMoreOpen(false);
                openWhatsNew();
              }}
              title="See what was recently added, improved and fixed"
            >
              <SparkleIcon width={16} height={16} />
              <span className="more-sheet-label">
                What’s new
                {whatsNewUnseen && <span className="whats-new-dot" aria-label="(new)" />}
              </span>
              <span className="more-sheet-hint">v{APP_VERSION}</span>
            </button>
          </div>
          <div className="more-sheet-presence">
            <button
              type="button"
              className="more-sheet-watchers"
              data-watchers-trigger
              onClick={() => {
                setMoreOpen(false);
                setWatchersOpen(true);
              }}
            >
              <EyeIcon width={14} height={14} />
              <span>{watcherText}</span>
              <span className="more-sheet-watchers-cta">See who’s here</span>
            </button>
            {selfTie && selfTie.interactionsCount > 0 && snapshot.creature && (
              <button
                type="button"
                className="tie-chip tie-chip-btn"
                aria-haspopup="dialog"
                disabled={!selfBond}
                onClick={() => {
                  setMoreOpen(false);
                  setBondOpen(true);
                }}
              >
                {snapshot.creature.name} recognizes you · visit {selfTie.interactionsCount}
              </button>
            )}
          </div>
        </Modal>
      )}

      {!snapshot && (
        <div className="boot-screen" role="status">
          <div className="boot-mark">
            <LeafMark width={34} height={34} />
          </div>
          <p className="kicker">a small world with a life of its own</p>
          <h1>PopPop</h1>
          <p className="boot-copy">{loadError ?? 'Waking the clearing…'}</p>
          {loadError && slug && (
            <button type="button" className="btn btn-paper" onClick={() => navigate('/')}>
              Return to main clearing
            </button>
          )}
        </div>
      )}

      {snapshot && !hasCreature && (
        <div className="becoming-card hatch-ritual-card" role="status">
          <span className="pulse" aria-hidden="true" />
          <p className="becoming-title">
            {hatchTapCount === 0
              ? 'Something warm is stirring inside the shell.'
              : hatchTapCount === 1
                ? 'A faint tap answers from inside…'
                : hatchTapCount === 2
                  ? 'Golden light ripples through the moss.'
                  : 'Almost awake — listening for its own name.'}
          </p>
          <p className="becoming-copy">
            Click the glowing shell in the clearing or warm it gently while your PopPop chooses its body and mind.
          </p>
          <button
            type="button"
            className="btn btn-primary hatch-warm-btn"
            onClick={() => {
              setHatchPulseCounter((c) => c + 1);
              setHatchTapCount((c) => c + 1);
            }}
          >
            Warm the shell ✨
          </button>
        </div>
      )}

      {noteOpen && (
        <NoteComposerModal slug={slug} onClose={() => setNoteOpen(false)} onCreated={createdNote} />
      )}
      {offeringOpen && (
        <OfferingComposerModal
          slug={slug}
          dropCoords={cameraMode === 'walk' && minimapState ? { x: minimapState.playerX, z: minimapState.playerZ } : null}
          onClose={() => setOfferingOpen(false)}
          onCreated={createdOffering}
        />
      )}
      {wishOpen && snapshot && (
        <WishModal
          slug={slug}
          residentName={snapshot.creature?.name ?? 'PopPop'}
          defaultName={user?.displayName}
          wishes={snapshot.visitorRequests ?? []}
          onClose={() => setWishOpen(false)}
          onCreated={createdWish}
        />
      )}
      {windowShelfOpen && snapshot && (
        <WindowShelf
          creatureName={snapshot.creature?.name ?? null}
          windows={windows}
          onClose={() => setWindowShelfOpen(false)}
          onOpenCreation={(id) => {
            setWindowShelfOpen(false);
            openCreation(id);
          }}
        />
      )}
      {sandboxOpen && snapshot && (
        <SandboxModal
          snapshot={snapshot}
          onClose={() => setSandboxOpen(false)}
          onOpenCreation={openCreation}
          onFocusPoint={(x, y, z) => {
            setCameraMode('orbit');
            setFollow(false);
            setFocusTarget((prev) => ({ x, y, z, seq: (prev?.seq ?? 0) + 1 }));
          }}
        />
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
        <CreationModal
          creation={selectedCreation}
          slug={slug}
          onClose={() => setSelectedCreationId(null)}
          onEdited={handleCreationEdited}
          onCreated={handleCreationCreated}
          onDeleted={handleCreationDeleted}
          onArm={(id) => {
            setSelectedCreationId(null);
            setArmedCreationId(id);
            setAimPreview(null);
            notify('Drag the launcher in the clearing to aim — release to fire. Space fires toward the nearest target; Esc stops.');
          }}
          notify={notify}
        />
      )}
      {benchModalSession && snapshot?.creature && (
        <BenchTalkModal
          session={benchModalSession}
          creatureName={snapshot.creature.name}
          mood={snapshot.mood}
          slug={slug}
          onUpdate={(next) => {
            setBenchModalSession(next);
            if (!next || next.status === 'ended') {
              setSnapshot((prev) => (prev ? { ...prev, activeBench: null } : prev));
            }
          }}
          onClose={() => setBenchModalSession(null)}
        />
      )}
      {creatureProfileOpen && snapshot && hasCreature && (
        <CreatureProfileModal
          snapshot={snapshot}
          follow={follow}
          onToggleFollow={() => setFollow((v) => !v)}
          onSitAtBench={handleOpenBench}
          onLeaveNote={() => setNoteOpen(true)}
          onRingChime={() => handleNudge('chime')}
          onClose={() => setCreatureProfileOpen(false)}
        />
      )}
      {whatsNewOpen && <WhatsNewModal onClose={() => setWhatsNewOpen(false)} />}
      {bondOpen && selfBond && snapshot?.creature && (
        <BondModal selfBond={selfBond} creatureName={snapshot.creature.name} onClose={() => setBondOpen(false)} />
      )}
      {showIntro && snapshot && hasCreature && <IntroOverlay snapshot={snapshot} onDismiss={dismissIntro} />}
      {spawnOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Spawn an object into the clearing"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSpawnOpen(false);
          }}
        >
          <div className="modal" style={{ maxWidth: '460px' }}>
            <div className="modal-head">
              <h2>Conjure into the clearing</h2>
              <button type="button" className="icon-btn" onClick={() => setSpawnOpen(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <form onSubmit={handleSpawnObject} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p className="muted" style={{ margin: 0 }}>
                Describe anything to spawn a 3D miniature for {creature?.name ?? 'the resident'} to discover.
              </p>
              <input
                type="text"
                value={spawnPrompt}
                onChange={(e) => setSpawnPrompt(e.target.value)}
                placeholder="e.g. a slingshot that shoots acorns, a tin can target, a glowing telescope..."
                maxLength={120}
                autoFocus
                style={{ padding: '0.65rem 0.8rem', borderRadius: '10px', border: '1px solid rgba(0,0,0,0.18)', fontSize: '0.95rem' }}
              />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {['Acorn slingshot', 'Tin can target', 'Glowing brass telescope', 'Red mushroom house', 'Chime harp', 'Cozy campfire'].map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    className="btn-inline"
                    onClick={() => setSpawnPrompt(idea)}
                  >
                    {idea}
                  </button>
                ))}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem' }}>
                <span>Place near:</span>
                <select
                  value={spawnPlace}
                  onChange={(e) => {
                    setSpawnPlace(e.target.value);
                    setSpawnOffsets(null);
                  }}
                  style={{ padding: '0.35rem 0.55rem', borderRadius: '8px' }}
                >
                  <option value="garden">The Garden Patch</option>
                  <option value="pond">The Quiet Pond</option>
                  <option value="hollow">The Hollow</option>
                  <option value="old_tree">The Old Tree</option>
                  <option value="bench">The Tea Bench</option>
                  <option value="workshop">The Workshop</option>
                </select>
              </label>
              {cameraMode === 'walk' && minimapState ? (
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem' }}>
                  <input
                    type="checkbox"
                    checked={spawnAtFeet}
                    onChange={(e) => setSpawnAtFeet(e.target.checked)}
                  />
                  <span>Conjure it right at my feet</span>
                </label>
              ) : (
                <p style={{ fontSize: '0.82rem', opacity: 0.75, margin: 0 }}>
                  Tip: in Walk Mode you can conjure a piece right where you stand.
                </p>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-inline"
                  onClick={() => {
                    setSpawnOpen(false);
                    setSpawnPicking(true);
                  }}
                >
                  {spawnOffsets ? 'Re-pick the spot in the clearing' : 'Click in the clearing to place it'}
                </button>
                {spawnOffsets && (
                  <span style={{ fontSize: '0.82rem', opacity: 0.85 }}>
                    Spot picked near {PLACES[spawnPlace as keyof typeof PLACES]?.name ?? spawnPlace} ✦
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.25rem' }}>
                <button type="button" className="btn btn-paper" onClick={() => setSpawnOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={spawnBusy || spawnPrompt.trim().length < 2}>
                  {spawnBusy ? 'Conjuring…' : 'Conjure into world'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {armedCreation && (
        <div className="creation-hud" role="region" aria-label="Playing with creation">
          <div className="creation-hud-copy">
            <strong>{armedCreation.title}</strong>
            <span>
              {aimPreview
                ? `Pull ${Math.round(aimPreview.pull * 100)}% — release to fire`
                : 'Drag the launcher in the clearing to pull & release. Space fires at the nearest target.'}
            </span>
          </div>
          <div className="creation-hud-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                void interactCreation(armedCreation.id, { verb: 'fire', params: { pull: 0.8 }, name: user?.displayName }, slug)
                  .then((result) => {
                    if (result.message) notify(`${result.label} ${result.message}`);
                  })
                  .catch((caught) => notify(caught instanceof Error ? caught.message : 'Could not fire that.'));
              }}
            >
              Fire
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setArmedCreationId(null);
                setAimPreview(null);
              }}
            >
              Done
            </button>
          </div>
        </div>
      )}
      <div className="levelup-live" role="status" aria-live="polite">
        {celebration ? celebrationCopy(celebration, snapshot?.creature?.name ?? 'Resident').title : ''}
      </div>
      {celebration && (
        <LevelUpCelebration
          event={celebration}
          name={snapshot?.creature?.name ?? 'Resident'}
          onDone={() => setCelebration(null)}
        />
      )}
      {toast && <Toast message={toast} raised={Boolean(armedCreation)} />}
    </div>
  );
}

export default function App() {
  const route = useRoute();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ownedClearings, setOwnedClearings] = useState<ClearingSummary[]>([]);
  const [deploymentMode, setDeploymentMode] = useState<'single' | 'multi'>('single');
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [meadowLoaded, setMeadowLoaded] = useState(false);
  const [onlineFriendsCount, setOnlineFriendsCount] = useState(0);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | null>(null);

  const refreshFriendsCounts = useCallback(() => {
    getFriends()
      .then((res) => {
        setOnlineFriendsCount(res.friends.filter((f) => f.online).length);
        setPendingRequestsCount(res.incomingRequests.length);
      })
      .catch(() => undefined);
  }, []);

  const refreshSession = useCallback(() => {
    getMe()
      .then((res) => {
        setUser(res.user);
        setOwnedClearings(res.clearings);
        if (res.user) refreshFriendsCounts();
        else {
          setOnlineFriendsCount(0);
          setPendingRequestsCount(0);
        }
      })
      .catch(() => undefined);
    getMeadow()
      .then((res) => {
        setDeploymentMode(res.deploymentMode);
        setNeedsOnboarding(Boolean(res.needsOnboarding));
      })
      .catch(() => undefined)
      .finally(() => setMeadowLoaded(true));
  }, [refreshFriendsCounts]);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const handleAuthenticated = useCallback((session: AuthSessionResponse) => {
    setUser(session.user);
    setOwnedClearings(session.clearings);
    if (session.user) refreshFriendsCounts();
  }, [refreshFriendsCounts]);

  const handleLogout = useCallback(async () => {
    await logoutAccount().catch(() => undefined);
    setUser(null);
    setOwnedClearings([]);
    setOnlineFriendsCount(0);
    setPendingRequestsCount(0);
  }, []);

  return (
    <>
      <ErrorBoundary variant="page" label="PopPop">
      <Suspense
        fallback={
          <div className="boot-screen" role="status">
            <p className="kicker">a small world with a life of its own</p>
            <h1>PopPop</h1>
            <p className="boot-copy">Listening to the clearing…</p>
          </div>
        }
      >
      {route.page === 'meadow' && <MeadowPage user={user} ownedClearings={ownedClearings} />}
      {route.page === 'friends' && (
        <FriendsPage
          user={user}
          ownedClearings={ownedClearings}
          onOpenAuth={(mode) => setAuthModalMode(mode)}
          onFriendsChanged={refreshFriendsCounts}
        />
      )}
      {route.page === 'invite' && (
        <InvitePage
          code={route.code}
          user={user}
          ownedClearings={ownedClearings}
          onAuthenticated={handleAuthenticated}
          onRefreshSession={refreshSession}
        />
      )}
      {route.page === 'hatch' && (
        <HatchPage
          user={user}
          deploymentMode={deploymentMode}
          inviteCode={route.inviteCode}
          onRequireAuth={(mode) => setAuthModalMode(mode)}
          onHatched={refreshSession}
        />
      )}
      {route.page === 'settings' && (
        <SettingsPage slug={route.slug} onChanged={refreshSession} />
      )}
      {route.page === 'clearing' && !route.slug && !meadowLoaded && (
        <div className="boot-screen" role="status">
          <div className="boot-mark">
            <LeafMark width={34} height={34} />
          </div>
          <p className="kicker">a small world with a life of its own</p>
          <h1>PopPop</h1>
          <p className="boot-copy">Listening to the clearing…</p>
        </div>
      )}
      {route.page === 'clearing' && !route.slug && meadowLoaded && needsOnboarding && (
        <HatchPage
          user={user}
          deploymentMode={deploymentMode}
          isFlagshipOnboarding
          onRequireAuth={(mode) => setAuthModalMode(mode)}
          onHatched={refreshSession}
        />
      )}
      {route.page === 'clearing' && (route.slug || (meadowLoaded && !needsOnboarding)) && (
        <ClearingScreen
          slug={route.slug}
          deploymentMode={deploymentMode}
          user={user}
          friendsCount={onlineFriendsCount}
          pendingRequestsCount={pendingRequestsCount}
          onOpenAuth={(mode) => setAuthModalMode(mode)}
          onLogout={handleLogout}
        />
      )}
      </Suspense>
      </ErrorBoundary>
      {authModalMode && (
        <AuthModal
          initialMode={authModalMode}
          onClose={() => setAuthModalMode(null)}
          onAuthenticated={handleAuthenticated}
        />
      )}
    </>
  );
}
