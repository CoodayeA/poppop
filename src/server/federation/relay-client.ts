import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import type { ActorCard } from '../../shared/types';
import { signEd25519 } from '../crypto';
import { HttpError } from '../errors';
import type { FederationEnvelope } from './protocol';

export interface RelayClientClearing {
  actor: ActorCard;
  ownerDisplayName: string;
  privateKeyPem: string;
}

interface PendingOutbound {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class RelayClient {
  private socket: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private registered = false;
  private registeredWaiters: Array<() => void> = [];
  private lastChallengeNonce: string | null = null;
  private readonly pending = new Map<string, PendingOutbound>();

  constructor(
    private readonly relayUrl: string,
    private readonly allowLocalhost: boolean,
    private readonly hooks: {
      listRelayedClearings: () => RelayClientClearing[];
      onIncomingEnvelope: (envelope: FederationEnvelope) => Promise<unknown>;
    },
  ) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.registered = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const [reqId, p] of this.pending.entries()) {
      clearTimeout(p.timer);
      this.pending.delete(reqId);
      p.reject(new HttpError(503, 'relay_stopped', 'Relay client stopped.'));
    }
    if (this.socket) {
      try {
        this.socket.terminate();
      } catch {
        // ignore
      }
      this.socket = null;
    }
  }

  isConnected(): boolean {
    return this.registered && this.socket?.readyState === WebSocket.OPEN;
  }

  async waitUntilRegistered(timeoutMs = 5000): Promise<void> {
    if (this.isConnected()) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.registeredWaiters = this.registeredWaiters.filter((fn) => fn !== onDone);
        reject(new Error('Timed out waiting for relay registration.'));
      }, timeoutMs);
      const onDone = () => {
        clearTimeout(timer);
        resolve();
      };
      this.registeredWaiters.push(onDone);
    });
  }

  refreshRegistrations(): void {
    if (!this.lastChallengeNonce || this.socket?.readyState !== WebSocket.OPEN) return;
    this.sendRegistrations(this.lastChallengeNonce);
  }

  private sendRegistrations(nonce: string): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    const entries = this.hooks.listRelayedClearings().map((item) => ({
      actor: item.actor,
      ownerDisplayName: item.ownerDisplayName,
      signature: signEd25519(`poppop-relay-auth:${nonce}:${item.actor.handle}`, item.privateKeyPem),
    }));
    this.socket.send(JSON.stringify({ type: 'register', entries }));
  }

  private connect(attempt = 0): void {
    if (this.stopped) return;
    let parsed: URL;
    try {
      parsed = new URL(this.relayUrl);
    } catch {
      return;
    }
    const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname.toLowerCase());
    if (parsed.protocol !== 'wss:' && !(this.allowLocalhost && isLoopback && parsed.protocol === 'ws:')) {
      return;
    }

    const ws = new WebSocket(this.relayUrl);
    this.socket = ws;

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      void this.handleMessage(msg);
    });

    const onDisconnect = () => {
      this.registered = false;
      this.lastChallengeNonce = null;
      if (this.socket === ws) this.socket = null;
      for (const [reqId, p] of this.pending.entries()) {
        clearTimeout(p.timer);
        this.pending.delete(reqId);
        p.reject(new HttpError(502, 'relay_disconnected', 'Lost connection to federation relay.'));
      }
      if (!this.stopped) {
        const delay = Math.min(15_000, 300 * 2 ** Math.min(attempt, 5));
        this.reconnectTimer = setTimeout(() => this.connect(attempt + 1), delay);
      }
    };

    ws.on('close', onDisconnect);
    ws.on('error', () => {
      try {
        ws.close();
      } catch {
        // ignore
      }
    });
  }

  private async handleMessage(msg: Record<string, unknown>): Promise<void> {
    if (msg.type === 'challenge' && typeof msg.nonce === 'string') {
      this.lastChallengeNonce = msg.nonce;
      this.sendRegistrations(msg.nonce);
      return;
    }

    if (msg.type === 'registered') {
      this.registered = true;
      const waiters = [...this.registeredWaiters];
      this.registeredWaiters = [];
      for (const fn of waiters) fn();
      return;
    }

    if (msg.type === 'deliver' && typeof msg.reqId === 'string') {
      try {
        const body = await this.hooks.onIncomingEnvelope(msg.envelope as FederationEnvelope);
        this.socket?.send(JSON.stringify({ type: 'deliver_ack', reqId: msg.reqId, ok: true, body }));
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 500;
        const message = error instanceof Error ? error.message : 'Failed to process relayed envelope.';
        this.socket?.send(
          JSON.stringify({ type: 'deliver_ack', reqId: msg.reqId, ok: false, status, error: message }),
        );
      }
      return;
    }

    if ((msg.type === 'outbound_ack' || msg.type === 'actor_lookup_ack') && typeof msg.reqId === 'string') {
      const p = this.pending.get(msg.reqId);
      if (!p) return;
      clearTimeout(p.timer);
      this.pending.delete(msg.reqId);
      if (msg.ok) {
        p.resolve(msg.type === 'actor_lookup_ack' ? msg.actor : msg.body);
      } else {
        const status = typeof msg.status === 'number' ? msg.status : 502;
        const errorMsg = typeof msg.error === 'string' ? msg.error : 'Relay request failed.';
        p.reject(new HttpError(status, 'relay_error', errorMsg));
      }
    }
  }

  sendViaRelay<T = unknown>(toHandle: string, envelope: FederationEnvelope): Promise<T> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new HttpError(502, 'relay_offline', 'Not connected to federation relay.'));
    }
    const reqId = randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new HttpError(504, 'relay_timeout', 'Relay delivery timed out.'));
      }, 15_000);
      this.pending.set(reqId, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.socket!.send(JSON.stringify({ type: 'outbound', reqId, toHandle, envelope }));
    });
  }

  lookupActorViaRelay(handle: string): Promise<ActorCard> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new HttpError(502, 'relay_offline', 'Not connected to federation relay.'));
    }
    const reqId = randomUUID();
    return new Promise<ActorCard>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new HttpError(504, 'relay_timeout', 'Relay actor lookup timed out.'));
      }, 10_000);
      this.pending.set(reqId, {
        resolve: (actor) => {
          if (!actor) reject(new HttpError(404, 'neighbor_not_found', `Neighbor "@${handle}" not found.`));
          else resolve(actor as ActorCard);
        },
        reject,
        timer,
      });
      this.socket!.send(JSON.stringify({ type: 'actor_lookup', reqId, handle }));
    });
  }
}
