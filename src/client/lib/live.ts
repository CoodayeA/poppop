import type { NudgeKind } from '../../shared/catalog';

export interface LivePosition {
  x: number;
  z: number;
}

export class LiveState {
  position: LivePosition | null = null;
  private listeners = new Set<(position: LivePosition) => void>();
  private nudgeListeners = new Set<(kind: NudgeKind) => void>();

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

  emitNudge(kind: NudgeKind): void {
    for (const listener of this.nudgeListeners) listener(kind);
  }

  subscribeNudge(listener: (kind: NudgeKind) => void): () => void {
    this.nudgeListeners.add(listener);
    return () => {
      this.nudgeListeners.delete(listener);
    };
  }
}
