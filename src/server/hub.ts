import type { ServerMessage, VisitorWisp } from '../shared/types';

export interface HubClient {
  readyState: number;
  send(data: string): void;
  ping?: () => void;
  terminate?: () => void;
}

/**
 * Minimum time a pinged client gets to pong before a sweep may treat it as dead. Guards against
 * a hub being swept twice in quick succession (e.g. the same hub reached via two lists in one
 * timer tick): the second sweep must not kill clients whose pong simply hasn't arrived yet.
 */
export const PONG_GRACE_MS = 5_000;

export interface HubOptions {
  /** Clock override for tests. */
  now?: () => number;
}

export class Hub {
  private clients = new Set<HubClient>();
  private silentClients = new Set<HubClient>();
  private alive = new WeakMap<HubClient, boolean>();
  /** When each client was last pinged by sweepLiveness. */
  private pingedAt = new WeakMap<HubClient, number>();
  private wisps = new Map<HubClient, VisitorWisp>();
  private readonly now: () => number;

  constructor(opts: HubOptions = {}) {
    this.now = opts.now ?? Date.now;
  }

  add(client: HubClient, opts: { silent?: boolean } = {}): void {
    this.clients.add(client);
    this.alive.set(client, true);
    if (opts.silent) this.silentClients.add(client);
  }

  markAlive(client: HubClient): void {
    this.alive.set(client, true);
  }

  remove(client: HubClient): void {
    this.clients.delete(client);
    this.silentClients.delete(client);
    if (this.wisps.delete(client)) {
      this.broadcast({ type: 'visitors', data: this.getWisps() });
    }
  }

  setWisp(client: HubClient, wisp: VisitorWisp): void {
    if (!this.clients.has(client) || this.silentClients.has(client)) return;
    this.wisps.set(client, wisp);
  }

  getWisps(): VisitorWisp[] {
    return [...this.wisps.values()];
  }

  isSilent(client: HubClient): boolean {
    return this.silentClients.has(client);
  }

  count(): number {
    return this.clients.size - this.silentClients.size;
  }

  broadcast(message: ServerMessage): void {
    const payload = JSON.stringify(message);
    for (const client of this.clients) {
      if (client.readyState === 1) {
        try {
          client.send(payload);
        } catch {
          this.remove(client);
        }
      }
    }
  }

  /**
   * Sweeps stale sockets that missed the previous ping interval. Returns true if any non-silent client dropped.
   *
   * Invariant: a client is only terminated for liveness if it was pinged at least PONG_GRACE_MS ago and has
   * not ponged (markAlive) since. A client pinged more recently than that is left alone — neither killed nor
   * re-pinged — so back-to-back sweeps within one tick are harmless. Closed sockets are always removed.
   */
  sweepLiveness(): boolean {
    const now = this.now();
    let watcherDropped = false;
    for (const client of this.clients) {
      if (client.readyState !== 1) {
        if (!this.silentClients.has(client)) watcherDropped = true;
        this.remove(client);
        continue;
      }
      if (this.alive.get(client) === false) {
        const pingedAt = this.pingedAt.get(client);
        if (pingedAt !== undefined && now - pingedAt < PONG_GRACE_MS) continue; // pong still in flight
        if (!this.silentClients.has(client)) watcherDropped = true;
        this.remove(client);
        try {
          client.terminate?.();
        } catch {
          // ignore
        }
        continue;
      }
      this.alive.set(client, false);
      this.pingedAt.set(client, now);
      try {
        client.ping?.();
      } catch {
        // ignore
      }
    }
    return watcherDropped;
  }

  closeAll(): void {
    for (const client of this.clients) {
      try {
        (client as unknown as { close?: () => void }).close?.();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    this.silentClients.clear();
    this.wisps.clear();
  }
}
