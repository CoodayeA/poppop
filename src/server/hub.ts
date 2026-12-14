import type { ServerMessage } from '../shared/types';

export interface HubClient {
  readyState: number;
  send(data: string): void;
}

export class Hub {
  private clients = new Set<HubClient>();

  add(client: HubClient): void {
    this.clients.add(client);
  }

  remove(client: HubClient): void {
    this.clients.delete(client);
  }

  count(): number {
    return this.clients.size;
  }

  broadcast(message: ServerMessage): void {
    const payload = JSON.stringify(message);
    for (const client of this.clients) {
      if (client.readyState === 1) {
        try {
          client.send(payload);
        } catch {
          this.clients.delete(client);
        }
      }
    }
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
  }
}
