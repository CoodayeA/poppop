import type { ServerMessage, VisitorWisp } from '../shared/types';

export interface HubClient {
  readyState: number;
  send(data: string): void;
  ping?: () => void;
  terminate?: () => void;
}

export class Hub {
  private clients = new Set<HubClient>();
  private silentClients = new Set<HubClient>();
  private alive = new WeakMap<HubClient, boolean>();
  private wisps = new Map<HubClient, VisitorWisp>();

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

  /** Sweeps stale sockets that missed the previous ping interval. Returns true if any non-silent client dropped. */
  sweepLiveness(): boolean {
    let watcherDropped = false;
    for (const client of this.clients) {
      if (client.readyState !== 1) {
        if (!this.silentClients.has(client)) watcherDropped = true;
        this.remove(client);
        continue;
      }
      if (this.alive.get(client) === false) {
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
