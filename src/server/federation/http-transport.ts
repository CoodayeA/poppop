import { randomUUID } from 'node:crypto';
import type { ActorCard, SketchSpec, VisitTurn } from '../../shared/types';
import { HttpError } from '../errors';
import { getDirectoryEntry, type HubDb } from '../hub-db';
import type {
  SocialTransport,
  VisitStartAck,
  VisitTurnAck,
} from '../social/visit-coordinator';
import {
  FEDERATION_PROTOCOL,
  assertSafeFederationUrl,
  originForHost,
  signEnvelope,
  type FederationMessageType,
} from './protocol';
import type { RelayClient } from './relay-client';
import type { RelayServer } from './relay-server';

function parseRemoteHandle(handle: string): { slug: string; host: string | null } {
  const clean = handle.trim().replace(/^@+/, '');
  const at = clean.indexOf('@');
  if (at === -1) return { slug: clean.toLowerCase(), host: null };
  return {
    slug: clean.slice(0, at).toLowerCase(),
    host: clean.slice(at + 1).toLowerCase() || null,
  };
}

export class FederatedSocialTransport implements SocialTransport {
  constructor(
    private readonly deps: {
      allowLocalhost: boolean;
      federationEnabled: boolean;
      hubDb: HubDb;
      getLocalHost: () => string | null;
      getPrivateKeyPem: (slug: string) => string;
      getRelayServer: () => RelayServer | null;
      getRelayClient: () => RelayClient | null;
    },
  ) {}

  canHandle(handle: string): boolean {
    if (!this.deps.federationEnabled) return false;
    const clean = handle.trim().replace(/^@+/, '').toLowerCase();
    if (!clean) return false;
    const relay = this.deps.getRelayServer();
    if (relay?.hasOnlineHandle(clean)) return true;
    const { host } = parseRemoteHandle(clean);
    if (!host) {
      // Bare handle might be connected through our outbound RelayClient hub.
      return Boolean(this.deps.getRelayClient()?.isConnected());
    }
    const localHost = this.deps.getLocalHost()?.toLowerCase() ?? null;
    if (localHost && host === localHost) return false;
    return true;
  }

  private async resolveOrigin(handle: string): Promise<string | null> {
    const clean = handle.trim().replace(/^@+/, '').toLowerCase();
    const { host } = parseRemoteHandle(clean);
    if (!host || host.endsWith('.relay')) {
      const dir = getDirectoryEntry(this.deps.hubDb, clean);
      if (dir?.serverUrl) {
        return assertSafeFederationUrl(dir.serverUrl, this.deps.allowLocalhost);
      }
      return null;
    }
    const rawOrigin = originForHost(host, this.deps.allowLocalhost);
    return assertSafeFederationUrl(rawOrigin, this.deps.allowLocalhost);
  }

  async fetchActorCard(handle: string): Promise<ActorCard> {
    const clean = handle.trim().replace(/^@+/, '');
    const relayServer = this.deps.getRelayServer();
    const relayed = relayServer?.getOnlineActor(clean);
    if (relayed) return relayed;

    const { slug, host } = parseRemoteHandle(clean);
    if (host && !host.endsWith('.relay')) {
      const origin = await this.resolveOrigin(clean);
      if (!origin) throw new HttpError(404, 'neighbor_not_found', `Cannot locate "@${clean}".`);
      const res = await fetch(`${origin}/api/federation/actors/${encodeURIComponent(slug)}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
        redirect: 'manual',
      });
      if (!res.ok) {
        throw new HttpError(res.status, 'neighbor_not_found', `Remote neighbor "@${clean}" unavailable.`);
      }
      return (await res.json()) as ActorCard;
    }

    const relayClient = this.deps.getRelayClient();
    if (relayClient?.isConnected()) {
      return relayClient.lookupActorViaRelay(clean);
    }
    throw new HttpError(404, 'neighbor_not_found', `Neighbor "@${clean}" is not online.`);
  }

  async sendRawEnvelope<T = unknown>(toHandle: string, envelope: import('./protocol').FederationEnvelope): Promise<T> {
    const relayServer = this.deps.getRelayServer();
    if (relayServer?.hasOnlineHandle(toHandle)) {
      return relayServer.forwardEnvelope<T>(toHandle, envelope);
    }
    const { host } = parseRemoteHandle(toHandle);
    if (host && !host.endsWith('.relay')) {
      const origin = await this.resolveOrigin(toHandle);
      if (origin) {
        const res = await fetch(`${origin}/api/federation/inbox`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(envelope),
          signal: AbortSignal.timeout(15_000),
          redirect: 'manual',
        });
        const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        if (!res.ok) {
          throw new HttpError(
            res.status,
            'federation_error',
            json.error?.message ?? `Remote clearing rejected ${envelope.type} (${res.status}).`,
          );
        }
        return json as T;
      }
    }
    throw new HttpError(502, 'federation_unreachable', `Could not reach "@${toHandle}".`);
  }

  private async deliver<T>(
    fromSlug: string,
    fromHandle: string,
    fromPublicKeyPem: string,
    toHandle: string,
    type: FederationMessageType,
    payload: unknown,
  ): Promise<T> {
    const privateKeyPem = this.deps.getPrivateKeyPem(fromSlug);
    const envelope = signEnvelope(
      {
        protocol: FEDERATION_PROTOCOL,
        id: randomUUID(),
        type,
        fromHandle,
        toHandle,
        sentAt: new Date().toISOString(),
        publicKeyPem: fromPublicKeyPem,
        payload,
      },
      privateKeyPem,
    );

    const relayServer = this.deps.getRelayServer();
    if (relayServer?.hasOnlineHandle(toHandle)) {
      return relayServer.forwardEnvelope<T>(toHandle, envelope);
    }

    const { host } = parseRemoteHandle(toHandle);
    if (host && !host.endsWith('.relay')) {
      const origin = await this.resolveOrigin(toHandle);
      if (origin) {
        const res = await fetch(`${origin}/api/federation/inbox`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(envelope),
          signal: AbortSignal.timeout(15_000),
          redirect: 'manual',
        });
        const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        if (!res.ok) {
          throw new HttpError(
            res.status,
            'federation_error',
            json.error?.message ?? `Remote clearing rejected ${type} (${res.status}).`,
          );
        }
        return json as T;
      }
    }

    const relayClient = this.deps.getRelayClient();
    if (relayClient?.isConnected()) {
      return relayClient.sendViaRelay<T>(toHandle, envelope);
    }

    throw new HttpError(502, 'federation_unreachable', `Could not reach "@${toHandle}".`);
  }

  async sendPostcard(input: {
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    message: string;
    sketch?: SketchSpec | null;
  }): Promise<void> {
    await this.deliver(
      input.fromSlug,
      input.fromActor.handle,
      input.fromActor.publicKeyPem ?? '',
      input.toHandle,
      'postcard',
      {
        fromActor: input.fromActor,
        message: input.message,
        sketch: input.sketch ?? null,
      },
    );
  }

  async startVisitSession(input: {
    sessionId: string;
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    greetingTurn: VisitTurn;
  }): Promise<VisitStartAck> {
    return this.deliver<VisitStartAck>(
      input.fromSlug,
      input.fromActor.handle,
      input.fromActor.publicKeyPem ?? '',
      input.toHandle,
      'visit.request',
      {
        sessionId: input.sessionId,
        fromActor: input.fromActor,
        greetingTurn: input.greetingTurn,
      },
    );
  }

  async exchangeVisitTurn(input: {
    sessionId: string;
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    guestTurn: VisitTurn;
    turnNumber: number;
    maxTurns: number;
  }): Promise<VisitTurnAck> {
    return this.deliver<VisitTurnAck>(
      input.fromSlug,
      input.fromActor.handle,
      input.fromActor.publicKeyPem ?? '',
      input.toHandle,
      'visit.turn',
      {
        sessionId: input.sessionId,
        guestTurn: input.guestTurn,
        turnNumber: input.turnNumber,
        maxTurns: input.maxTurns,
      },
    );
  }

  async endVisitSession(input: {
    sessionId: string;
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    summary?: string | null;
  }): Promise<void> {
    await this.deliver(
      input.fromSlug,
      input.fromActor.handle,
      input.fromActor.publicKeyPem ?? '',
      input.toHandle,
      'visit.end',
      {
        sessionId: input.sessionId,
        summary: input.summary ?? null,
      },
    );
  }
}
