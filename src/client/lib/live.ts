import type { NudgeKind } from '../../shared/catalog';
import type { NudgeEvent } from '../../shared/types';

export interface LivePosition {
  x: number;
  z: number;
}

export class LiveState {
  position: LivePosition | null = null;
  private listeners = new Set<(position: LivePosition) => void>();
  private nudgeListeners = new Set<(kind: NudgeKind, event?: NudgeEvent) => void>();
  private readonly nudgeIds = new Set<number>();
  private readonly localNudgeRequests = new Set<string>();
  private readonly queuedNudges = new Map<number, NudgeEvent>();
  private pendingNudges = 0;
  private nudgeGeneration = 0;
  resetNudges(): void {
    this.nudgeIds.clear();
    this.localNudgeRequests.clear();
    this.queuedNudges.clear();
    this.pendingNudges = 0;
    this.nudgeGeneration++;
  }

  beginLocalNudge(kind: NudgeKind, requestId?: string): (accepted?: NudgeEvent) => void {
    const generation = this.nudgeGeneration;
    if (requestId) {
      this.localNudgeRequests.add(requestId);
      if (this.localNudgeRequests.size > 128) this.localNudgeRequests.delete(this.localNudgeRequests.values().next().value!);
    }
    this.pendingNudges++;
    this.emitNudge(kind);
    let finished = false;
    return accepted => {
      if (finished || generation !== this.nudgeGeneration) return;
      finished = true;
      if (accepted) {
        this.rememberNudge(accepted.id);
        this.queuedNudges.delete(accepted.id);
      }
      this.pendingNudges--;
      if (this.pendingNudges === 0) {
        const queued = [...this.queuedNudges.values()];
        this.queuedNudges.clear();
        for (const event of queued) this.emitNudge(event.kind, event);
      }
    };
  }

  private rememberNudge(id: number): void {
    this.nudgeIds.add(id);
    if (this.nudgeIds.size > 128) this.nudgeIds.delete(this.nudgeIds.values().next().value!);
  }

  setPosition(position: LivePosition | null): void {
    this.position = position;
    if (!position) return;
    for (const listener of this.listeners) listener(position);
  }

  subscribe(listener: (position: LivePosition) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emitNudge(kind: NudgeKind, event?: NudgeEvent): void {
    if (event) {
      if (this.nudgeIds.has(event.id)) return;
      // Retain request identities after timeout: a committed POST can still broadcast later.
      if (event.requestId && this.localNudgeRequests.has(event.requestId)) {
        this.rememberNudge(event.id);
        return;
      }
      if (!event.requestId && this.pendingNudges > 0) {
        this.queuedNudges.set(event.id, event);
        if (this.queuedNudges.size > 128) this.queuedNudges.delete(this.queuedNudges.keys().next().value!);
        return;
      }
      this.rememberNudge(event.id);
    }
    for (const listener of this.nudgeListeners) listener(kind, event);
  }

  subscribeNudge(listener: (kind: NudgeKind, event?: NudgeEvent) => void): () => void {
    this.nudgeListeners.add(listener);
    return () => {
      this.nudgeListeners.delete(listener);
    };
  }
}
