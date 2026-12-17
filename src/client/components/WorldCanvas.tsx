import { useEffect, useRef, useState } from 'react';
import type { VisitorWisp, WorldSnapshot } from '../../shared/types';
import type { CreationLiveEvent } from '../../shared/interactive';
import type { DreamScene } from '../../shared/dreams';
import type { LiveState } from '../lib/live';
import { WorldScene, type AimPreview, type CameraMode, type GazeMode, type MinimapState } from '../scene/WorldScene';

interface WorldCanvasProps {
  snapshot: WorldSnapshot | null;
  live: LiveState;
  follow: boolean;
  gentleMotion?: boolean;
  flashes?: boolean;
  gaze?: GazeMode | null;
  hatchPulseCounter?: number;
  viewPreset?: { id: 'clearing' | 'underground' | 'cosmos' | 'wide'; seq: number } | null;
  focusTarget?: { x: number; y: number; z: number; seq: number } | null;
  onSelectNote: (id: number) => void;
  onSelectOffering: (id: number) => void;
  onSelectCreation: (id: number) => void;
  onSelectBench?: () => void;
  onSelectCreature?: () => void;
  onSelectGuest?: () => void;
  onSelectCompanion?: (id: number) => void;
  onTapHatchPod?: () => void;
  onHomeChange?: (inside: boolean) => void;
  /** Bump to step back out of the Hollow. */
  leaveHomeSeq?: number;
  onSelectPond?: () => void;
  onPondSighting?: (key: string) => void;
  activeDream?: DreamScene | null;
  dreamChimeSeq?: number;
  cameraMode?: CameraMode;
  whistleSeq?: number;
  visitors?: VisitorWisp[];
  waveEvent?: { x: number; z: number; seq: number; id?: string } | null;
  onSelectDreamBubble?: () => void;
  onDreamChime?: (count: number) => void;
  onSelectPet?: () => void;
  onMinimapUpdate?: (state: MinimapState) => void;
  onWhistle?: () => void;
  touchMove?: { x: number; y: number } | null;
  spawnPicking?: boolean;
  onSpawnPoint?: (point: { x: number; z: number }) => void;
  /** Creation currently armed for drag-to-aim in the clearing. */
  armedCreationId?: number | null;
  liveEvent?: { data: CreationLiveEvent; seq: number } | null;
  onAimPreview?: (aim: AimPreview | null) => void;
  onAimRelease?: (aim: AimPreview) => void;
  /** An editable creation was dragged to a new spot; return (or resolve) false to snap it back to its snapshot spot. */
  onMoveCreation?: (id: number, point: { x: number; z: number }) => boolean | void | Promise<boolean>;
}

export function WorldCanvas({
  snapshot,
  live,
  follow,
  gentleMotion = false,
  flashes = false,
  gaze = null,
  hatchPulseCounter = 0,
  viewPreset = null,
  focusTarget = null,
  onSelectNote,
  onSelectOffering,
  onSelectCreation,
  onSelectBench,
  onSelectCreature,
  onSelectGuest,
  onSelectCompanion,
  onTapHatchPod,
  onHomeChange,
  leaveHomeSeq = 0,
  onSelectPond,
  onPondSighting,
  activeDream = null,
  dreamChimeSeq = 0,
  cameraMode = 'orbit',
  whistleSeq = 0,
  visitors = [],
  waveEvent = null,
  onSelectDreamBubble,
  onDreamChime,
  onSelectPet,
  onMinimapUpdate,
  onWhistle,
  touchMove = null,
  spawnPicking = false,
  onSpawnPoint,
  armedCreationId = null,
  liveEvent = null,
  onAimPreview,
  onAimRelease,
  onMoveCreation,
}: WorldCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<WorldScene | null>(null);
  const callbacksRef = useRef({
    onSelectNote,
    onSelectOffering,
    onSelectCreation,
    onSelectBench,
    onSelectCreature,
    onSelectGuest,
    onSelectCompanion,
    onTapHatchPod,
    onHomeChange,
    onSelectPond,
    onPondSighting,
    onSelectDreamBubble,
    onDreamChime,
    onSelectPet,
    onMinimapUpdate,
    onWhistle,
    onSpawnPoint,
    onAimPreview,
    onAimRelease,
    onMoveCreation,
  });
  callbacksRef.current = {
    onSelectNote,
    onSelectOffering,
    onSelectCreation,
    onSelectBench,
    onSelectCreature,
    onSelectGuest,
    onSelectCompanion,
    onTapHatchPod,
    onHomeChange,
    onSelectPond,
    onPondSighting,
    onSelectDreamBubble,
    onDreamChime,
    onSelectPet,
    onMinimapUpdate,
    onWhistle,
    onSpawnPoint,
    onAimPreview,
    onAimRelease,
    onMoveCreation,
  };
  const [sceneState, setSceneState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const gazeRef = useRef<GazeMode | null>(gaze);
  gazeRef.current = gaze;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let scene: WorldScene | null = null;
    let unsubscribe: (() => void) | null = null;
    setSceneState('loading');
    let unsubscribeNudge: (() => void) | null = null;
    try {
      scene = new WorldScene(container, {
        onSelectNote: (id) => callbacksRef.current.onSelectNote(id),
        onSelectOffering: (id) => callbacksRef.current.onSelectOffering(id),
        onSelectCreation: (id) => callbacksRef.current.onSelectCreation(id),
        onSelectBench: () => callbacksRef.current.onSelectBench?.(),
        onSelectCreature: () => callbacksRef.current.onSelectCreature?.(),
        onSelectGuest: () => callbacksRef.current.onSelectGuest?.(),
        onSelectCompanion: (id) => callbacksRef.current.onSelectCompanion?.(id),
        onTapHatchPod: () => callbacksRef.current.onTapHatchPod?.(),
        onHomeChange: (inside) => callbacksRef.current.onHomeChange?.(inside),
        onSelectPond: () => callbacksRef.current.onSelectPond?.(),
        onPondSighting: (key) => callbacksRef.current.onPondSighting?.(key),
        onSelectDreamBubble: () => callbacksRef.current.onSelectDreamBubble?.(),
        onDreamChime: (count) => callbacksRef.current.onDreamChime?.(count),
        onSelectPet: () => callbacksRef.current.onSelectPet?.(),
        onMinimapUpdate: (state) => callbacksRef.current.onMinimapUpdate?.(state),
        onWhistle: () => callbacksRef.current.onWhistle?.(),
        onSpawnPoint: (point) => callbacksRef.current.onSpawnPoint?.(point),
        onAimPreview: (aim) => callbacksRef.current.onAimPreview?.(aim),
        onAimRelease: (aim) => callbacksRef.current.onAimRelease?.(aim),
        onMoveCreation: (id, point) => callbacksRef.current.onMoveCreation?.(id, point),
        onReady: () => setSceneState('ready'),
      });
      sceneRef.current = scene;
      scene.setGazeMode(gazeRef.current);
      if (live.position) scene.setTargetPosition(live.position);
      unsubscribe = live.subscribe((position) => {
        scene?.setTargetPosition(position);
      });
      unsubscribeNudge = live.subscribeNudge((kind, event) => {
        scene?.triggerNudge(kind, event);
      });
    } catch (error) {
      console.error('[poppop] could not start the 3D scene', error);
      setSceneState('failed');
    }
    return () => {
      unsubscribe?.();
      unsubscribeNudge?.();
      sceneRef.current = null;
      scene?.dispose();
    };
  }, [live]);

  useEffect(() => {
    if (snapshot) sceneRef.current?.applySnapshot(snapshot);
  }, [snapshot]);

  useEffect(() => {
    sceneRef.current?.setFollow(follow);
  }, [follow]);
  useEffect(() => {
    sceneRef.current?.setVisualOptions(gentleMotion, flashes);
  }, [gentleMotion, flashes]);

  useEffect(() => {
    sceneRef.current?.setGazeMode(gaze);
  }, [gaze]);

  useEffect(() => {
    if (hatchPulseCounter > 0) sceneRef.current?.triggerHatchPulse();
  }, [hatchPulseCounter]);

  useEffect(() => {
    if (viewPreset) sceneRef.current?.setViewPreset(viewPreset.id);
  }, [viewPreset]);

  useEffect(() => {
    if (leaveHomeSeq > 0) sceneRef.current?.leaveHome();
  }, [leaveHomeSeq]);

  useEffect(() => {
    if (focusTarget) sceneRef.current?.focusPoint(focusTarget.x, focusTarget.y, focusTarget.z);
  }, [focusTarget]);

  useEffect(() => {
    sceneRef.current?.setActiveDream(activeDream);
  }, [activeDream]);

  useEffect(() => {
    if (dreamChimeSeq > 0) sceneRef.current?.ringDreamChime();
  }, [dreamChimeSeq]);

  useEffect(() => {
    sceneRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  useEffect(() => {
    if (whistleSeq > 0) sceneRef.current?.whistle();
  }, [whistleSeq]);

  useEffect(() => {
    sceneRef.current?.setTouchMove(touchMove);
  }, [touchMove]);

  useEffect(() => {
    sceneRef.current?.setSpawnPicking(spawnPicking);
  }, [spawnPicking]);

  useEffect(() => {
    sceneRef.current?.setVisitors(visitors);
  }, [visitors]);

  useEffect(() => {
    if (waveEvent) sceneRef.current?.triggerVisitorWaveAt(waveEvent.x, waveEvent.z, waveEvent.id);
  }, [waveEvent]);

  useEffect(() => {
    sceneRef.current?.setArmedCreation(armedCreationId ?? null);
  }, [armedCreationId]);

  useEffect(() => {
    if (liveEvent) sceneRef.current?.applyLiveEvent(liveEvent.data);
  }, [liveEvent]);

  if (sceneState === 'failed') {
    return (
      <div className="world-fallback" data-scene="failed" aria-hidden="true">
        <div className="world-fallback-moon" />
        <div className="world-fallback-hill" />
        <p>This browser could not show the 3D clearing. The story below still works.</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`world-wrap${sceneState === 'loading' ? ' world-loading' : ''}`}
      aria-hidden="true"
      data-scene={sceneState}
      data-ready={sceneState === 'ready' ? 'true' : 'false'}
    />
  );
}
