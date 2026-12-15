import { randomBytes, randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { ActorCard } from '../../shared/types';
import { verifyEd25519 } from '../crypto';
import { HttpError } from '../errors';
import { setDirectoryEntryOnline, upsertDirectoryEntry, type HubDb } from '../hub-db';
import type { FederationEnvelope } from './protocol';

interface RelayConnection {
  socket: WebSocket;
  challengeNonce: string;
  handles: Set<string>;
}

interface RelayedActorEntry {
  actor: ActorCard;
  connection: RelayConnection;
  ownerDisplayName: string;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
  connection: RelayConnection;
}

export interface RelayRegisterItem {
  actor: ActorCard;
  ownerDisplayName?: string;
  signature: string;
}

export class RelayServer {
  private readonly connections = new Set<RelayConnection>();
  private readonly actorsByHandle = new Map<string, RelayedActorEntry>();
  private readonly pendingRpcs = new Map<string, PendingRpc>();

  constructor(
    private readonly hubDb: HubDb,
    private readonly hooks: {
      onOutboundEnvelope: (toHandle: string, envelope: FederationEnvelope) => Promise<unknown>;
      onLookupActor: (handle: string) => Promise<ActorCard | null>;
    },
  ) {}

  handleConnection(socket: WebSocket): void {
    const conn: RelayConnection = {
      socket,
      challengeNonce: randomBytes(24).toString('hex'),
      handles: new Set(),
    };
    this.connections.add(conn);

    this.sendJson(socket, { type: 'challenge', nonce: conn.challengeNonce });

    socket.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      void this.handleMessage(conn, msg);
    });

    const cleanup = () => this.cleanupConnection(conn);
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  }

  private sendJson(socket: WebSocket, payload: unknown): void {
    if (socket.readyState !== socket.OPEN) return;
    try {
      socket.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket
    }
  }

  private cleanupConnection(conn: RelayConnection): void {
    if (!this.connections.has(conn)) return;
    this.connections.delete(conn);
    for (const handle of conn.handles) {
      const existing = this.actorsByHandle.get(handle);
      if (existing?.connection === conn) {
        this.actorsByHandle.delete(handle);
        setDirectoryEntryOnline(this.hubDb, handle, false);
      }
    }
    conn.handles.clear();

    for (const [reqId, pending] of this.pendingRpcs.entries()) {
      if (pending.connection === conn) {
        clearTimeout(pending.timer);
        this.pendingRpcs.delete(reqId);
        pending.reject(new HttpError(502, 'relay_disconnected', 'Relayed clearing disconnected.'));
      }
    }
  }

  private async handleMessage(conn: RelayConnection, msg: Record<string, unknown>): Promise<void> {
    if (msg.type === 'register' && Array.isArray(msg.entries)) {
      const accepted: string[] = [];
      for (const rawItem of msg.entries) {
        const item = rawItem as Partial<RelayRegisterItem>;
        if (!item?.actor?.handle || !item.actor.publicKeyPem || typeof item.signature !== 'string') {
          continue;
        }
        const expected = `poppop-relay-auth:${conn.challengeNonce}:${item.actor.handle}`;
        if (!verifyEd25519(expected, item.signature, item.actor.publicKeyPem)) {
          continue;
        }
        const key = item.actor.handle.toLowerCase();
        conn.handles.add(key);
        this.actorsByHandle.set(key, {
          actor: { ...item.actor, serverUrl: null },
          connection: conn,
          ownerDisplayName: item.ownerDisplayName?.trim() || 'self-hosted',
        });
        upsertDirectoryEntry(this.hubDb, {
          handle: item.actor.handle,
          slug: item.actor.slug,
          serverUrl: null,
          viaRelay: true,
          displayName: item.actor.name,
          species: item.actor.species,
          palette: item.actor.appearance.palette,
          stage: item.actor.stage,
          mood: item.actor.mood,
          ownerDisplayName: item.ownerDisplayName?.trim() || 'self-hosted',
          publicKeyPem: item.actor.publicKeyPem,
          online: true,
        });
        accepted.push(item.actor.handle);
      }
      this.sendJson(conn.socket, { type: 'registered', handles: accepted });
      return;
    }

    if (msg.type === 'deliver_ack' && typeof msg.reqId === 'string') {
      const pending = this.pendingRpcs.get(msg.reqId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pendingRpcs.delete(msg.reqId);
      if (msg.ok) {
        pending.resolve(msg.body ?? { ok: true });
      } else {
        const status = typeof msg.status === 'number' ? msg.status : 502;
        const message = typeof msg.error === 'string' ? msg.error : 'Relayed clearing rejected request.';
        pending.reject(new HttpError(status, 'relay_remote_error', message));
      }
      return;
    }

    if (msg.type === 'outbound' && typeof msg.reqId === 'string' && typeof msg.toHandle === 'string') {
      try {
        const body = await this.hooks.onOutboundEnvelope(msg.toHandle, msg.envelope as FederationEnvelope);
        this.sendJson(conn.socket, { type: 'outbound_ack', reqId: msg.reqId, ok: true, body });
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 502;
        const message = error instanceof Error ? error.message : 'Outbound relay delivery failed.';
        this.sendJson(conn.socket, {
          type: 'outbound_ack',
          reqId: msg.reqId,
          ok: false,
          status,
          error: message,
        });
      }
      return;
    }

    if (msg.type === 'actor_lookup' && typeof msg.reqId === 'string' && typeof msg.handle === 'string') {
      try {
        const actor = await this.hooks.onLookupActor(msg.handle);
        this.sendJson(conn.socket, { type: 'actor_lookup_ack', reqId: msg.reqId, ok: Boolean(actor), actor });
      } catch (error) {
        this.sendJson(conn.socket, {
          type: 'actor_lookup_ack',
          reqId: msg.reqId,
          ok: false,
          error: error instanceof Error ? error.message : 'Actor lookup failed.',
        });
      }
    }
  }

  hasOnlineHandle(handle: string): boolean {
    return this.actorsByHandle.has(handle.trim().replace(/^@+/, '').toLowerCase());
  }

  getOnlineActor(handle: string): ActorCard | null {
    const clean = handle.trim().replace(/^@+/, '').toLowerCase();
    return this.actorsByHandle.get(clean)?.actor ?? null;
  }

  forwardEnvelope<T = unknown>(toHandle: string, envelope: FederationEnvelope): Promise<T> {
    const clean = toHandle.trim().replace(/^@+/, '').toLowerCase();
    const target = this.actorsByHandle.get(clean);
    if (!target || target.connection.socket.readyState !== target.connection.socket.OPEN) {
      return Promise.reject(new HttpError(502, 'relay_offline', `Relayed clearing "@${clean}" is offline.`));
    }

    const reqId = randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpcs.delete(reqId);
        reject(new HttpError(504, 'relay_timeout', `Timed out waiting for "@${clean}" over relay.`));
      }, 15_000);

      this.pendingRpcs.set(reqId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
        connection: target.connection,
      });

      this.sendJson(target.connection.socket, {
        type: 'deliver',
        reqId,
        envelope,
      });
    });
  }

  closeAll(): void {
    for (const [reqId, pending] of this.pendingRpcs.entries()) {
      clearTimeout(pending.timer);
      this.pendingRpcs.delete(reqId);
      pending.reject(new HttpError(503, 'relay_closed', 'Relay server shut down.'));
    }
    for (const conn of [...this.connections]) {
      this.cleanupConnection(conn);
      try {
        conn.socket.terminate();
      } catch {
        // ignore
      }
    }
  }
}
