import { randomUUID } from 'node:crypto';
import { VISIT_MAX_TURNS, type SkillId } from '../../shared/catalog';
import type {
  ActorCard,
  NeighborRecord,
  PostcardRecord,
  SketchSpec,
  SocialRequest,
  VisitSession,
  VisitTurn,
  VisitTurnResult,
} from '../../shared/types';
import { HttpError } from '../errors';
import * as repo from '../repo';
import type { Runtime } from '../runtime';
import { transactional } from '../db';

export interface ClearingHostAdapter {
  getClearingHandle(slug: string): string;
  getRuntimeBySlug(slug: string): Runtime | null;
  getLocalActorCard(slug: string): ActorCard | null;
  getPublicKeyPem?(slug: string): string | null;
}

export interface VisitStartAck {
  accepted: boolean;
  reason?: string;
  session: VisitSession;
  hostReply?: VisitTurn;
  goodbye?: boolean;
}

export interface VisitTurnAck {
  reply: VisitTurn;
  goodbye: boolean;
  summary?: string | null;
}

export interface SocialTransport {
  canHandle(handle: string): boolean;
  fetchActorCard(handle: string): Promise<ActorCard>;
  sendPostcard(input: {
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    message: string;
    sketch?: SketchSpec | null;
  }): Promise<void>;
  startVisitSession(input: {
    sessionId: string;
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    greetingTurn: VisitTurn;
  }): Promise<VisitStartAck>;
  exchangeVisitTurn(input: {
    sessionId: string;
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    guestTurn: VisitTurn;
    turnNumber: number;
    maxTurns: number;
  }): Promise<VisitTurnAck>;
  endVisitSession(input: {
    sessionId: string;
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    summary?: string | null;
  }): Promise<void>;
}

function splitHandle(handle: string): { slug: string; host: string | null } {
  const clean = handle.trim().replace(/^@+/, '').toLowerCase();
  const at = clean.indexOf('@');
  if (at === -1) return { slug: clean, host: null };
  return { slug: clean.slice(0, at), host: clean.slice(at + 1) || null };
}

export class LocalSocialTransport implements SocialTransport {
  constructor(
    private readonly host: ClearingHostAdapter,
    private readonly getCoordinator: () => SocialCoordinator,
  ) {}

  canHandle(handle: string): boolean {
    const { slug, host } = splitHandle(handle);
    if (!slug) return false;
    if (this.host.getRuntimeBySlug(slug) === null) return false;
    if (host === null) return true;
    const localHost = splitHandle(this.host.getClearingHandle(slug)).host;
    return localHost !== null && host === localHost;
  }

  async fetchActorCard(handle: string): Promise<ActorCard> {
    const { slug } = splitHandle(handle);
    const card = this.host.getLocalActorCard(slug);
    if (!card) throw new HttpError(404, 'neighbor_not_found', `No local clearing "@${slug}" exists.`);
    return card;
  }

  async sendPostcard(input: {
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    message: string;
    sketch?: SketchSpec | null;
  }): Promise<void> {
    const { slug } = splitHandle(input.toHandle);
    const targetRuntime = this.host.getRuntimeBySlug(slug);
    if (!targetRuntime) {
      throw new HttpError(404, 'neighbor_not_found', `Neighbor "@${slug}" was not found.`);
    }
    this.getCoordinator().receiveIncomingPostcard(slug, {
      fromActor: input.fromActor,
      message: input.message,
      sketch: input.sketch ?? null,
    });
  }

  async startVisitSession(input: {
    sessionId: string;
    fromSlug: string;
    fromActor: ActorCard;
    toHandle: string;
    greetingTurn: VisitTurn;
  }): Promise<VisitStartAck> {
    const { slug } = splitHandle(input.toHandle);
    return this.getCoordinator().handleIncomingVisitRequest(slug, {
      sessionId: input.sessionId,
      fromActor: input.fromActor,
      greetingTurn: input.greetingTurn,
    });
  }

  async exchangeVisitTurn(input: {
    sessionId: string;
    fromSlug: string;
    toHandle: string;
    guestTurn: VisitTurn;
    turnNumber: number;
    maxTurns: number;
  }): Promise<VisitTurnAck> {
    const { slug } = splitHandle(input.toHandle);
    return this.getCoordinator().handleIncomingVisitTurn(slug, {
      sessionId: input.sessionId,
      guestTurn: input.guestTurn,
      turnNumber: input.turnNumber,
      maxTurns: input.maxTurns,
    });
  }

  async endVisitSession(input: {
    sessionId: string;
    fromSlug: string;
    toHandle: string;
    summary?: string | null;
  }): Promise<void> {
    const { slug } = splitHandle(input.toHandle);
    this.getCoordinator().handleIncomingVisitEnd(slug, input.sessionId, input.summary ?? null);
  }
}

export class SocialCoordinator {
  private readonly transports: SocialTransport[] = [];
  private readonly inFlightSlugs = new Set<string>();

  constructor(
    private readonly host: ClearingHostAdapter,
    extraTransports: SocialTransport[] = [],
  ) {
    this.transports.push(new LocalSocialTransport(host, () => this));
    for (const transport of extraTransports) {
      this.transports.push(transport);
    }
  }

  registerTransport(transport: SocialTransport): void {
    this.transports.push(transport);
  }

  private transportFor(handle: string): SocialTransport {
    for (const t of this.transports) {
      if (t.canHandle(handle)) return t;
    }
    throw new HttpError(400, 'unsupported_neighbor', `Cannot reach neighbor "${handle}".`);
  }

  private requireRuntime(slug: string): Runtime {
    const rt = this.host.getRuntimeBySlug(slug);
    if (!rt) throw new HttpError(404, 'not_found', `No clearing "${slug}".`);
    return rt;
  }

  private actorAccent(card: ActorCard): string {
    return card.appearance.palette[1] ?? card.appearance.palette[0] ?? '#8fae6b';
  }

  async introduceNeighbor(
    slug: string,
    targetHandle: string,
    introducedBy: string | null = 'caretaker',
  ): Promise<NeighborRecord> {
    const rt = this.requireRuntime(slug);
    const clean = targetHandle.trim().replace(/^@+/, '');
    if (!clean) throw new HttpError(400, 'invalid_handle', 'Enter a clearing handle or address.');
    const selfHandle = this.host.getClearingHandle(slug);
    if (clean.toLowerCase() === selfHandle.toLowerCase() || clean.toLowerCase() === slug.toLowerCase()) {
      throw new HttpError(400, 'self_neighbor', 'A clearing cannot introduce itself as a neighbor.');
    }

    const transport = this.transportFor(clean);
    const card = await transport.fetchActorCard(clean);

    const record = transactional(rt.db, () => {
      const saved = repo.upsertNeighbor(rt.db, {
        handle: card.handle,
        slug: card.slug,
        serverUrl: card.serverUrl,
        displayName: card.name,
        species: card.species,
        accent: this.actorAccent(card),
        stage: card.stage,
        publicKey: card.publicKeyPem,
        introducedBy,
      });
      repo.addEvent(rt.db, {
        kind: 'social',
        summary: `${introducedBy ? 'Your caretaker introduced' : 'Met'} a neighbor: ${card.name} (@${card.handle}, ${card.species}).`,
        data: { handle: card.handle, neighborId: saved.id },
        source: introducedBy ? 'visitor' : 'system',
      });
      return saved;
    });

    rt.broadcastSnapshot();
    return record;
  }

  setBlocked(slug: string, handle: string, blocked: boolean): NeighborRecord {
    const rt = this.requireRuntime(slug);
    const updated = repo.setNeighborBlocked(rt.db, handle.trim().replace(/^@+/, ''), blocked);
    if (!updated) throw new HttpError(404, 'neighbor_not_found', 'No such neighbor.');
    rt.broadcastSnapshot();
    return updated;
  }

  async handleCreatureSocialAction(slug: string, action: SocialRequest): Promise<void> {
    try {
      if (action.action === 'send_postcard') {
        await this.sendPostcard(slug, action.to_handle, action.message, action.sketch ?? null, 'creature');
      } else if (action.action === 'visit') {
        await this.initiateVisit(slug, action.to_handle, action.greeting);
      }
    } catch (error) {
      const rt = this.host.getRuntimeBySlug(slug);
      rt?.warn?.(`social action failed (${action.action}):`, error instanceof Error ? error.message : String(error));
    }
  }

  async sendPostcard(
    slug: string,
    targetHandle: string,
    message: string,
    sketch: SketchSpec | null = null,
    origin: 'creature' | 'caretaker' = 'caretaker',
  ): Promise<PostcardRecord> {
    const rt = this.requireRuntime(slug);
    const cleanTarget = targetHandle.trim().replace(/^@+/, '');
    const cleanMessage = message.trim().slice(0, 400);
    if (!cleanMessage) throw new HttpError(400, 'empty_postcard', 'Write a short message for the postcard.');

    const existing = repo.getNeighbor(rt.db, cleanTarget);
    if (existing?.blocked) {
      throw new HttpError(403, 'neighbor_blocked', 'That neighbor is blocked.');
    }

    const fromActor = this.host.getLocalActorCard(slug);
    if (!fromActor) throw new HttpError(409, 'no_creature', 'Wait until this creature has hatched.');

    const transport = this.transportFor(cleanTarget);
    const peerCard = existing
      ? {
          handle: existing.handle,
          name: existing.displayName,
        }
      : await transport.fetchActorCard(cleanTarget).then((c) => {
          repo.upsertNeighbor(rt.db, {
            handle: c.handle,
            slug: c.slug,
            serverUrl: c.serverUrl,
            displayName: c.name,
            species: c.species,
            accent: this.actorAccent(c),
            stage: c.stage,
            publicKey: c.publicKeyPem,
            introducedBy: origin,
          });
          return { handle: c.handle, name: c.name };
        });

    await transport.sendPostcard({
      fromSlug: slug,
      fromActor,
      toHandle: peerCard.handle,
      message: cleanMessage,
      sketch,
    });

    const card = transactional(rt.db, () => {
      const saved = repo.addPostcard(rt.db, {
        direction: 'outbound',
        peerHandle: peerCard.handle,
        peerName: peerCard.name,
        message: cleanMessage,
        sketch,
      });
      repo.addEvent(rt.db, {
        kind: 'social',
        summary: `Sent a postcard to ${peerCard.name} (@${peerCard.handle}): "${cleanMessage.slice(0, 120)}"`,
        data: { postcardId: saved.id, direction: 'outbound', handle: peerCard.handle },
        source: origin === 'creature' ? 'brain' : 'visitor',
      });
      return saved;
    });

    rt.recordSocialSkills({ expression: 2 });
    rt.hub.broadcast({ type: 'postcard', data: card });
    rt.broadcastSnapshot();
    return card;
  }

  receiveIncomingPostcard(
    targetSlug: string,
    input: { fromActor: ActorCard; message: string; sketch?: SketchSpec | null },
  ): PostcardRecord {
    const rt = this.requireRuntime(targetSlug);
    const existing = repo.getNeighbor(rt.db, input.fromActor.handle);
    if (existing?.blocked) {
      throw new HttpError(403, 'neighbor_blocked', 'Neighbor is blocked.');
    }

    const cleanMessage = input.message.trim().slice(0, 400);
    if (!cleanMessage) throw new HttpError(400, 'empty_postcard', 'Postcard message cannot be empty.');

    const saved = transactional(rt.db, () => {
      repo.upsertNeighbor(rt.db, {
        handle: input.fromActor.handle,
        slug: input.fromActor.slug,
        serverUrl: input.fromActor.serverUrl,
        displayName: input.fromActor.name,
        species: input.fromActor.species,
        accent: this.actorAccent(input.fromActor),
        stage: input.fromActor.stage,
        publicKey: input.fromActor.publicKeyPem,
        introducedBy: existing?.introducedBy ?? 'postcard',
      });
      const card = repo.addPostcard(rt.db, {
        direction: 'inbound',
        peerHandle: input.fromActor.handle,
        peerName: input.fromActor.name,
        message: cleanMessage,
        sketch: input.sketch ?? null,
        seenAt: null,
      });
      repo.addEvent(rt.db, {
        kind: 'social',
        summary: `A postcard arrived at The Waystone from ${input.fromActor.name} (@${input.fromActor.handle}).`,
        data: { postcardId: card.id, direction: 'inbound', handle: input.fromActor.handle },
        source: 'visitor',
      });
      return card;
    });

    rt.hub.broadcast({ type: 'postcard', data: saved });
    rt.broadcastSnapshot();
    return saved;
  }

  async handleIncomingVisitRequest(
    targetSlug: string,
    input: {
      sessionId: string;
      fromActor: ActorCard;
      greetingTurn: VisitTurn;
    },
  ): Promise<VisitStartAck> {
    const rt = this.requireRuntime(targetSlug);
    const existing = repo.getNeighbor(rt.db, input.fromActor.handle);
    if (existing?.blocked) {
      throw new HttpError(403, 'neighbor_blocked', 'Neighbor is blocked.');
    }
    const availability = rt.isAvailableForVisit();
    if (!availability.ok) {
      throw new HttpError(409, 'busy_clearing', availability.reason ?? 'Clearing is busy right now.');
    }

    const neighbor = repo.upsertNeighbor(rt.db, {
      handle: input.fromActor.handle,
      slug: input.fromActor.slug,
      serverUrl: input.fromActor.serverUrl,
      displayName: input.fromActor.name,
      species: input.fromActor.species,
      accent: this.actorAccent(input.fromActor),
      stage: input.fromActor.stage,
      publicKey: input.fromActor.publicKeyPem,
      introducedBy: existing?.introducedBy ?? 'visit',
    });

    const initialTurns: VisitTurn[] = [input.greetingTurn];
    const session = repo.createVisitRecord(rt.db, {
      sessionId: input.sessionId,
      direction: 'inbound',
      peerHandle: input.fromActor.handle,
      peerName: input.fromActor.name,
      peerAppearance: input.fromActor.appearance,
      peerStage: input.fromActor.stage,
      turns: initialTurns,
    });

    rt.moveToPlace('waystone');
    rt.hub.broadcast({ type: 'visit', data: session });
    rt.broadcastSnapshot();

    const turnResult: VisitTurnResult = await rt.generateVisitTurn({
      role: 'host',
      peerName: input.fromActor.name,
      peerHandle: input.fromActor.handle,
      peerSpecies: input.fromActor.species,
      relationship: neighbor.relationship,
      history: initialTurns,
      turnNumber: 1,
      maxTurns: VISIT_MAX_TURNS,
    });

    const hostCreature = repo.getCreature(rt.db)!;
    const hostTurn: VisitTurn = {
      speaker: 'host',
      name: hostCreature.name,
      text: turnResult.reply,
      mood: turnResult.mood,
      ts: new Date().toISOString(),
    };
    const updatedTurns = [...initialTurns, hostTurn];
    const updatedSession = repo.saveVisitTurns(rt.db, session.sessionId, updatedTurns)!;

    if (turnResult.memory) {
      repo.addMemories(rt.db, [{ text: turnResult.memory, importance: 0.72 }]);
    }

    if (turnResult.goodbye) {
      const summary = `${hostCreature.name} and ${input.fromActor.name} met briefly beside The Waystone.`;
      const ended = this.finalizeVisitOnRuntime(rt, updatedSession, summary);
      return { accepted: true, session: ended, hostReply: hostTurn, goodbye: true };
    }

    rt.hub.broadcast({ type: 'visit', data: updatedSession });
    return { accepted: true, session: updatedSession, hostReply: hostTurn, goodbye: false };
  }

  async handleIncomingVisitTurn(
    targetSlug: string,
    input: {
      sessionId: string;
      guestTurn: VisitTurn;
      turnNumber: number;
      maxTurns: number;
    },
  ): Promise<VisitTurnAck> {
    const rt = this.requireRuntime(targetSlug);
    const session = repo.getVisitBySessionId(rt.db, input.sessionId);
    if (!session || session.status !== 'active') {
      throw new HttpError(404, 'visit_closed', 'That Waystone visit has already ended.');
    }

    if (rt.isPaused()) {
      throw new HttpError(409, 'clearing_resting', 'This clearing is resting right now.');
    }

    const neighbor = repo.getNeighbor(rt.db, session.peerHandle);
    const withGuest = [...session.turns, input.guestTurn];
    repo.saveVisitTurns(rt.db, session.sessionId, withGuest);

    const turnResult = await rt.generateVisitTurn({
      role: 'host',
      peerName: session.peerName,
      peerHandle: session.peerHandle,
      peerSpecies: neighbor?.species ?? 'neighbor creature',
      relationship: neighbor?.relationship ?? 'acquaintance',
      history: withGuest,
      turnNumber: input.turnNumber,
      maxTurns: Math.min(VISIT_MAX_TURNS, input.maxTurns),
    });

    const hostCreature = repo.getCreature(rt.db)!;
    const hostTurn: VisitTurn = {
      speaker: 'host',
      name: hostCreature.name,
      text: turnResult.reply,
      mood: turnResult.mood,
      ts: new Date().toISOString(),
    };
    const nextTurns = [...withGuest, hostTurn];
    const updated = repo.saveVisitTurns(rt.db, session.sessionId, nextTurns)!;
    if (turnResult.memory) {
      repo.addMemories(rt.db, [{ text: turnResult.memory, importance: 0.72 }]);
    }

    const shouldEnd = turnResult.goodbye || input.turnNumber >= Math.min(VISIT_MAX_TURNS, input.maxTurns);
    if (shouldEnd) {
      const summary = `${hostCreature.name} and ${session.peerName} talked by The Waystone for ${Math.ceil(nextTurns.length / 2)} exchanges.`;
      this.finalizeVisitOnRuntime(rt, updated, summary);
      return { reply: hostTurn, goodbye: true, summary };
    }

    rt.hub.broadcast({ type: 'visit', data: updated });
    return { reply: hostTurn, goodbye: false };
  }

  handleIncomingVisitEnd(targetSlug: string, sessionId: string, summary: string | null): void {
    const rt = this.host.getRuntimeBySlug(targetSlug);
    if (!rt) return;
    const session = repo.getVisitBySessionId(rt.db, sessionId);
    if (!session || session.status === 'ended') return;
    const hostCreature = repo.getCreature(rt.db);
    const finalSummary =
      summary ??
      `${hostCreature?.name ?? 'The host'} waved goodbye to ${session.peerName} at The Waystone.`;
    this.finalizeVisitOnRuntime(rt, session, finalSummary);
  }

  async initiateVisit(
    slug: string,
    targetHandle: string,
    openingGreeting?: string,
  ): Promise<VisitSession> {
    const rt = this.requireRuntime(slug);
    const cleanTarget = targetHandle.trim().replace(/^@+/, '');
    if (!cleanTarget) throw new HttpError(400, 'invalid_handle', 'Choose a neighbor to visit.');
    if (this.inFlightSlugs.has(slug)) {
      throw new HttpError(409, 'visit_in_progress', 'Already stepping through The Waystone.');
    }

    const availability = rt.isAvailableForVisit();
    if (!availability.ok) {
      throw new HttpError(409, 'busy_clearing', availability.reason ?? 'This clearing is busy right now.');
    }

    const existing = repo.getNeighbor(rt.db, cleanTarget);
    if (existing?.blocked) {
      throw new HttpError(403, 'neighbor_blocked', 'That neighbor is blocked.');
    }

    const fromActor = this.host.getLocalActorCard(slug);
    if (!fromActor) throw new HttpError(409, 'no_creature', 'Wait until this creature has hatched.');

    this.inFlightSlugs.add(slug);
    let sessionId = randomUUID();
    let localSession: VisitSession | null = null;
    let transport: SocialTransport | null = null;
    let peerCard: ActorCard | null = null;

    try {
      transport = this.transportFor(cleanTarget);
      peerCard = await transport.fetchActorCard(cleanTarget);

      if (peerCard.handle.toLowerCase() === fromActor.handle.toLowerCase()) {
        throw new HttpError(400, 'self_neighbor', 'Cannot visit yourself across The Waystone.');
      }

      const neighbor = repo.upsertNeighbor(rt.db, {
        handle: peerCard.handle,
        slug: peerCard.slug,
        serverUrl: peerCard.serverUrl,
        displayName: peerCard.name,
        species: peerCard.species,
        accent: this.actorAccent(peerCard),
        stage: peerCard.stage,
        publicKey: peerCard.publicKeyPem,
        introducedBy: existing?.introducedBy ?? 'visit',
      });

      const greetingText =
        openingGreeting?.trim().slice(0, 260) ||
        `Hello ${peerCard.name}, I stepped through The Waystone to see your clearing.`;
      const greetingTurn: VisitTurn = {
        speaker: 'guest',
        name: fromActor.name,
        text: greetingText,
        mood: fromActor.mood ?? 'curious',
        ts: new Date().toISOString(),
      };

      localSession = repo.createVisitRecord(rt.db, {
        sessionId,
        direction: 'outbound',
        peerHandle: peerCard.handle,
        peerName: peerCard.name,
        peerAppearance: peerCard.appearance,
        peerStage: peerCard.stage,
        turns: [greetingTurn],
      });

      rt.moveToPlace('waystone');
      rt.hub.broadcast({ type: 'visit', data: localSession });
      rt.broadcastSnapshot();

      const ack = await transport.startVisitSession({
        sessionId,
        fromSlug: slug,
        fromActor,
        toHandle: peerCard.handle,
        greetingTurn,
      });

      let turns: VisitTurn[] = [greetingTurn];
      if (ack.hostReply) {
        turns = [...turns, ack.hostReply];
        localSession = repo.saveVisitTurns(rt.db, sessionId, turns)!;
        rt.hub.broadcast({ type: 'visit', data: localSession });
      }

      let endedByHost = Boolean(ack.goodbye);
      let summary = endedByHost
        ? `${fromActor.name} crossed The Waystone to visit ${peerCard.name}.`
        : null;

      let turnPair = 2;
      while (!endedByHost && turnPair <= VISIT_MAX_TURNS) {
        const guestResult = await rt.generateVisitTurn({
          role: 'guest',
          peerName: peerCard.name,
          peerHandle: peerCard.handle,
          peerSpecies: peerCard.species,
          relationship: neighbor.relationship,
          history: turns,
          turnNumber: turnPair,
          maxTurns: VISIT_MAX_TURNS,
        });

        const guestTurn: VisitTurn = {
          speaker: 'guest',
          name: fromActor.name,
          text: guestResult.reply,
          mood: guestResult.mood,
          ts: new Date().toISOString(),
        };
        turns = [...turns, guestTurn];
        localSession = repo.saveVisitTurns(rt.db, sessionId, turns)!;
        if (guestResult.memory) {
          repo.addMemories(rt.db, [{ text: guestResult.memory, importance: 0.72 }]);
        }

        const exchange = await transport.exchangeVisitTurn({
          sessionId,
          fromSlug: slug,
          fromActor,
          toHandle: peerCard.handle,
          guestTurn,
          turnNumber: turnPair,
          maxTurns: VISIT_MAX_TURNS,
        });

        turns = [...turns, exchange.reply];
        localSession = repo.saveVisitTurns(rt.db, sessionId, turns)!;
        rt.hub.broadcast({ type: 'visit', data: localSession });

        if (exchange.goodbye || guestResult.goodbye || turnPair >= VISIT_MAX_TURNS) {
          endedByHost = true;
          summary =
            exchange.summary ??
            `${fromActor.name} visited ${peerCard.name} across The Waystone (${Math.ceil(turns.length / 2)} exchanges).`;
          if (!exchange.goodbye) {
            await transport.endVisitSession({
              sessionId,
              fromSlug: slug,
              fromActor,
              toHandle: peerCard.handle,
              summary,
            });
          }
          break;
        }
        turnPair += 1;
      }

      const finalSession = this.finalizeVisitOnRuntime(
        rt,
        localSession,
        summary ?? `${fromActor.name} returned through The Waystone after visiting ${peerCard.name}.`,
      );
      return finalSession;
    } catch (error) {
      if (localSession && localSession.status === 'active') {
        const fallbackSummary = `${fromActor.name} returned through The Waystone early.`;
        this.finalizeVisitOnRuntime(rt, localSession, fallbackSummary);
        if (transport && peerCard) {
          try {
            await transport.endVisitSession({
              sessionId,
              fromSlug: slug,
              fromActor,
              toHandle: peerCard.handle,
              summary: fallbackSummary,
            });
          } catch {
            // ignore remote cleanup error
          }
        }
      }
      throw error;
    } finally {
      this.inFlightSlugs.delete(slug);
    }
  }

  private finalizeVisitOnRuntime(
    rt: Runtime,
    session: VisitSession,
    summary: string,
  ): VisitSession {
    const nowIso = new Date().toISOString();
    const ended = transactional(rt.db, () => {
      const closed = repo.endVisitRecord(rt.db, session.sessionId, summary, nowIso) ?? session;
      repo.recordNeighborVisit(rt.db, session.peerHandle, nowIso);
      repo.addMemories(rt.db, [{ text: summary, importance: 0.78 }], nowIso);
      repo.addEvent(rt.db, {
        kind: 'social',
        summary,
        data: {
          sessionId: closed.sessionId,
          direction: closed.direction,
          peerHandle: closed.peerHandle,
        },
        source: 'system',
        ts: nowIso,
      });
      return closed;
    });

    const awards: Partial<Record<SkillId, number>> = { noticing: 3, expression: 2 };
    rt.recordSocialSkills(awards);
    rt.hub.broadcast({ type: 'visit', data: null });
    rt.broadcastSnapshot();
    return ended;
  }
}
