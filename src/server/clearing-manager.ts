import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import {
  BIOMES,
  PROVIDER_PRESETS,
  RESERVED_SLUGS,
  type BiomeId,
  type ClearingVisibility,
  type ProviderId,
} from '../shared/catalog';
import type {
  ActorCard,
  ClearingExportBundle,
  ClearingSettingsPatch,
  ClearingSettingsPublic,
  ClearingSummary,
  FriendClearingStatus,
  FriendEntry,
  FriendInviteRecord,
  FriendsOverviewResponse,
  HatchInput,
  PublicInvitePreview,
  SketchSpec,
  VisitTurn,
} from '../shared/types';
import {
  assertSafeProviderUrl,
  providerConfigFromAppConfig,
  resolveProviderConfig,
  type ResolvedProviderConfig,
} from './brain/providers';
import type { Config } from './config';
import {
  decryptSecret,
  encryptSecret,
  generateEd25519Keypair,
  resolveOrCreateLocalMasterKey,
} from './crypto';
import { openDb, type Db } from './db';
import { HttpError } from './errors';
import { FederatedSocialTransport } from './federation/http-transport';
import { verifyEnvelope, type FederationEnvelope } from './federation/protocol';
import { RelayClient } from './federation/relay-client';
import { RelayServer } from './federation/relay-server';
import { Hub } from './hub';
import {
  acceptPendingFriendship,
  countAllClearings,
  countClearingsByOwner,
  createClearingRecord,
  createFriendInviteRecord,
  createPendingFriendship,
  deleteClearingRecord,
  deleteFriendInviteRecord,
  deleteFriendship,
  findUserByIdentifier,
  getClearingBySlug,
  getFlagshipClearing,
  getFriendInviteByCode,
  getFriendship,
  getUserById,
  incrementFriendInviteUses,
  listClearingRecords,
  listClearingsByOwner,
  listFriendInvitesByUser,
  listFriendshipsForUser,
  listOnlineDirectoryEntries,
  openHubDb,
  updateClearingRecord,
  upsertAcceptedFriendship,
  type ClearingRecord,
  type FriendInviteDbRecord,
  type HubDb,
  type UserRecord,
} from './hub-db';
import { exportClearingBundle, importClearingBundle, type PortabilityHost } from './portability';
import * as repo from './repo';
import { Runtime } from './runtime';
import { SocialCoordinator, type ClearingHostAdapter } from './social/visit-coordinator';
import { isEligibleForSkyPool, opaquePairRef } from '../shared/other-skies';
import {
  clueFromWonderPage,
  deliverIncomingSkySignals,
  noticeAmbientLight,
  purgeSkySignalsForClearing,
  sendSkySignal,
} from './other-skies';
import { currentLandscape } from './landscape';

export interface ManagedClearing {
  record: ClearingRecord;
  db: Db;
  hub: Hub;
  runtime: Runtime;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;

function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
}

function validateTimezone(tz: string): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format();
  } catch {
    throw new HttpError(400, 'invalid_timezone', `Unknown timezone: ${tz}`);
  }
}

export class ClearingManager {
  readonly hubDb: HubDb;
  readonly social: SocialCoordinator;
  readonly relayServer: RelayServer | null = null;
  readonly relayClient: RelayClient | null = null;
  private readonly federatedTransport: FederatedSocialTransport;
  private readonly masterKey: Buffer;
  private readonly clearings = new Map<string, ManagedClearing>();
  private readonly activeUserSockets = new Map<number, number>();
  private readonly lastUserActivityMs = new Map<number, number>();
  private flagshipSlug: string | null = null;
  private readonly federationHits = new Map<string, number[]>();

  constructor(
    readonly config: Config,
    hubDb?: HubDb,
  ) {
    this.masterKey = resolveOrCreateLocalMasterKey(config);
    this.hubDb = hubDb ?? openHubDb(config.dataDir);
    const hostAdapter: ClearingHostAdapter = {
      getClearingHandle: (slug) => this.getClearingHandle(slug),
      getRuntimeBySlug: (slug) => this.getClearing(slug)?.runtime ?? null,
      getLocalActorCard: (slug) => this.getLocalActorCard(slug),
      getPublicKeyPem: (slug) => this.getClearing(slug)?.record.ed25519PublicKey ?? null,
    };

    if (config.federationEnabled && config.federationRelayServerEnabled) {
      this.relayServer = new RelayServer(this.hubDb, {
        onOutboundEnvelope: (toHandle, envelope) => this.routeOutboundRelayEnvelope(toHandle, envelope),
        onLookupActor: (handle) => this.lookupActorForRelay(handle),
      });
    }

    this.federatedTransport = new FederatedSocialTransport({
      allowLocalhost: config.federationAllowLocalhost,
      federationEnabled: config.federationEnabled,
      hubDb: this.hubDb,
      getLocalHost: () => this.getPublicHost(),
      getPrivateKeyPem: (slug) => this.getClearingPrivateKeyPem(slug),
      getRelayServer: () => this.relayServer,
      getRelayClient: () => this.relayClient,
    });

    this.social = new SocialCoordinator(hostAdapter, [this.federatedTransport]);

    if (config.federationEnabled && config.federationRelayUrl) {
      this.relayClient = new RelayClient(
        config.federationRelayUrl,
        config.federationAllowLocalhost,
        {
          listRelayedClearings: () => this.listRelayedClearings(),
          onIncomingEnvelope: (envelope) => this.handleFederatedEnvelope(envelope),
        },
      );
    }
  }

  getPublicOrigin(): string | null {
    if (!this.config.publicUrl) return null;
    try {
      const parsed = new URL(this.config.publicUrl);
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return null;
    }
  }

  getPublicHost(): string | null {
    if (!this.config.publicUrl) return null;
    try {
      return new URL(this.config.publicUrl).host.toLowerCase();
    } catch {
      return null;
    }
  }

  getClearingHandle(slug: string): string {
    const clean = slug.toLowerCase();
    const host = this.getPublicHost();
    if (host) return `${clean}@${host}`;
    if (this.config.federationRelayUrl) {
      const record = this.getClearing(clean)?.record ?? getClearingBySlug(this.hubDb, clean);
      if (record) {
        const fp = createHash('sha256').update(record.ed25519PublicKey).digest('hex').slice(0, 6);
        return `${clean}@${fp}.relay`;
      }
    }
    return clean;
  }

  getLocalActorCard(slug: string): ActorCard | null {
    const managed = this.getClearing(slug);
    if (!managed) return null;
    return managed.runtime.getActorCard(
      this.getPublicOrigin(),
      managed.record.ed25519PublicKey,
      this.getClearingHandle(slug),
    );
  }

  getClearingPrivateKeyPem(slug: string): string {
    const managed = this.getClearing(slug);
    if (!managed) throw new HttpError(404, 'not_found', `No clearing "${slug}".`);
    return decryptSecret(
      managed.record.ed25519PrivateKeyEnc,
      this.masterKey,
      this.ed25519Aad(managed.record.slug),
    );
  }

  private listRelayedClearings() {
    const list = [];
    for (const managed of this.clearings.values()) {
      if (managed.record.visibility === 'private') continue;
      const actor = this.getLocalActorCard(managed.record.slug);
      if (!actor) continue;
      const owner = managed.record.ownerUserId ? getUserById(this.hubDb, managed.record.ownerUserId) : null;
      list.push({
        actor,
        ownerDisplayName: owner?.displayName ?? (managed.record.isFlagship ? this.config.ownerName : 'self-hosted'),
        privateKeyPem: this.getClearingPrivateKeyPem(managed.record.slug),
      });
    }
    return list;
  }

  private async lookupActorForRelay(handle: string): Promise<ActorCard | null> {
    const clean = handle.trim().replace(/^@+/, '').toLowerCase();
    const slug = clean.split('@')[0];
    const localCard = this.getLocalActorCard(slug);
    if (localCard && (clean === slug || clean === localCard.handle.toLowerCase())) {
      return localCard;
    }
    const relayed = this.relayServer?.getOnlineActor(clean);
    if (relayed) return relayed;
    if (clean.includes('@') && !clean.endsWith('.relay')) {
      return this.federatedTransport.fetchActorCard(clean);
    }
    return null;
  }

  private async routeOutboundRelayEnvelope(toHandle: string, envelope: FederationEnvelope): Promise<unknown> {
    const clean = toHandle.trim().replace(/^@+/, '').toLowerCase();
    const targetSlug = clean.split('@')[0];
    const local = this.getClearing(targetSlug);
    if (local && (clean === targetSlug || clean === this.getClearingHandle(targetSlug).toLowerCase())) {
      return this.handleFederatedEnvelope(envelope);
    }
    if (this.relayServer?.hasOnlineHandle(clean)) {
      return this.relayServer.forwardEnvelope(clean, envelope);
    }
    return this.federatedTransport.sendRawEnvelope(clean, envelope);
  }

  /** Sliding-window quota for federation inbox traffic. Returns false when the bucket is full. */
  private consumeFederationQuota(key: string, max: number, windowMs: number, nowMs = Date.now()): boolean {
    const recent = (this.federationHits.get(key) ?? []).filter((t) => nowMs - t < windowMs);
    if (recent.length >= max) {
      this.federationHits.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    this.federationHits.set(key, recent);
    if (this.federationHits.size > 2000) {
      const cutoff = nowMs - windowMs;
      for (const [k, times] of this.federationHits) {
        if (!times.length || times[times.length - 1] < cutoff) this.federationHits.delete(k);
      }
    }
    return true;
  }

  /**
   * First-contact key verification: a brand-new neighbour's Ed25519 key must match the key its home
   * server publishes at /api/federation/actors/:slug. Same-server senders (authoritative in-process)
   * and .relay handles (verified by the relay at registration) are exempt.
   */
  private async verifyFirstContactKey(env: FederationEnvelope): Promise<void> {
    const at = env.fromHandle.indexOf('@');
    if (at < 0) return;
    const fromSlug = env.fromHandle.slice(0, at).trim().toLowerCase();
    const host = env.fromHandle.slice(at + 1).trim().toLowerCase();
    if (!host || host.endsWith('.relay')) return;
    const local = this.getClearing(fromSlug);
    if (local && this.getClearingHandle(fromSlug).toLowerCase() === env.fromHandle.trim().toLowerCase()) return;
    if (this.getPublicHost() === host) return;

    let card: Awaited<ReturnType<FederatedSocialTransport['fetchActorCard']>>;
    try {
      card = await this.federatedTransport.fetchActorCard(env.fromHandle);
    } catch {
      throw new HttpError(403, 'actor_unverifiable', 'Could not verify the sender key with its home server.');
    }
    if (card.publicKeyPem && card.publicKeyPem !== env.publicKeyPem) {
      throw new HttpError(403, 'key_mismatch_host', 'Sender key does not match the key published by its home server.');
    }
  }

  async handleFederatedEnvelope(rawEnvelope: unknown, sourceKey?: string): Promise<unknown> {
    if (!this.config.federationEnabled) {
      throw new HttpError(403, 'federation_disabled', 'Federation is disabled on this server.');
    }

    const preliminary = rawEnvelope as Partial<FederationEnvelope> | null;
    const rawTo = typeof preliminary?.toHandle === 'string' ? preliminary.toHandle.trim().replace(/^@+/, '').toLowerCase() : '';
    const rawSlug = rawTo.split('@')[0] || '';
    if (rawTo && !this.getClearing(rawSlug) && this.relayServer?.hasOnlineHandle(rawTo)) {
      return this.relayServer.forwardEnvelope(rawTo, preliminary as FederationEnvelope);
    }

    // Quotas: per-source-IP for HTTP deliveries, per-sender for the spend/annoyance-prone types.
    if (sourceKey && !this.consumeFederationQuota(`src:${sourceKey}`, 60, 3_600_000)) {
      throw new HttpError(429, 'federation_rate_limited', 'Too many federation envelopes from this source.');
    }
    const preliminaryType = typeof preliminary?.type === 'string' ? preliminary.type : '';
    const preliminaryFrom =
      typeof preliminary?.fromHandle === 'string' ? preliminary.fromHandle.trim().toLowerCase() : '';
    if (
      preliminaryFrom &&
      (preliminaryType === 'postcard' || preliminaryType === 'visit.request') &&
      !this.consumeFederationQuota(`from:${preliminaryFrom}`, 30, 3_600_000)
    ) {
      throw new HttpError(429, 'federation_rate_limited', 'This neighbor is sending too quickly; quiet for a while.');
    }

    const env = verifyEnvelope(rawEnvelope, this.hubDb);
    const toClean = env.toHandle.trim().replace(/^@+/, '').toLowerCase();
    const toSlug = toClean.split('@')[0];
    const target = this.getClearing(toSlug);
    if (!target || target.record.visibility === 'private') {
      throw new HttpError(404, 'neighbor_not_found', `No federated clearing "@${toSlug}".`);
    }

    const existingNeighbor = repo.getNeighbor(target.db, env.fromHandle);
    if (existingNeighbor?.publicKey && existingNeighbor.publicKey !== env.publicKeyPem) {
      throw new HttpError(403, 'key_mismatch', 'Neighbor Ed25519 key does not match pinned key.');
    }
    if (!existingNeighbor?.publicKey) {
      await this.verifyFirstContactKey(env);
    }

    if (env.type === 'postcard') {
      const p = env.payload as { fromActor?: ActorCard; message?: string; sketch?: SketchSpec | null };
      if (!p?.fromActor || p.fromActor.handle.toLowerCase() !== env.fromHandle.toLowerCase()) {
        throw new HttpError(400, 'invalid_payload', 'Postcard sender handle mismatch.');
      }
      return this.social.receiveIncomingPostcard(toSlug, {
        fromActor: { ...p.fromActor, publicKeyPem: env.publicKeyPem },
        message: String(p.message ?? ''),
        sketch: p.sketch ?? null,
      });
    }

    if (env.type === 'visit.request') {
      const p = env.payload as { sessionId?: string; fromActor?: ActorCard; greetingTurn?: VisitTurn };
      if (!p?.sessionId || !p.fromActor || !p.greetingTurn || p.fromActor.handle.toLowerCase() !== env.fromHandle.toLowerCase()) {
        throw new HttpError(400, 'invalid_payload', 'Malformed visit request payload.');
      }
      return this.social.handleIncomingVisitRequest(toSlug, {
        sessionId: p.sessionId,
        fromActor: { ...p.fromActor, publicKeyPem: env.publicKeyPem },
        greetingTurn: p.greetingTurn,
      });
    }

    if (env.type === 'visit.turn') {
      const p = env.payload as { sessionId?: string; guestTurn?: VisitTurn; turnNumber?: number; maxTurns?: number };
      if (!p?.sessionId || !p.guestTurn || typeof p.turnNumber !== 'number' || typeof p.maxTurns !== 'number') {
        throw new HttpError(400, 'invalid_payload', 'Malformed visit turn payload.');
      }
      const visit = repo.getVisitBySessionId(target.db, p.sessionId);
      if (!visit || visit.peerHandle.toLowerCase() !== env.fromHandle.toLowerCase()) {
        throw new HttpError(403, 'forbidden', 'Visit turn does not belong to sender.');
      }
      return this.social.handleIncomingVisitTurn(toSlug, {
        sessionId: p.sessionId,
        guestTurn: p.guestTurn,
        turnNumber: p.turnNumber,
        maxTurns: p.maxTurns,
      });
    }

    if (env.type === 'visit.end') {
      const p = env.payload as { sessionId?: string; summary?: string | null };
      if (!p?.sessionId) throw new HttpError(400, 'invalid_payload', 'Missing sessionId.');
      const visit = repo.getVisitBySessionId(target.db, p.sessionId);
      if (!visit || visit.peerHandle.toLowerCase() !== env.fromHandle.toLowerCase()) {
        throw new HttpError(403, 'forbidden', 'Visit end does not belong to sender.');
      }
      this.social.handleIncomingVisitEnd(toSlug, p.sessionId, p.summary ?? null);
      return { ok: true };
    }

    throw new HttpError(400, 'unsupported_type', 'Unsupported federation message type.');
  }

  private portabilityHost(): PortabilityHost {
    return {
      listClearingsCountForUser: (userId) => countClearingsByOwner(this.hubDb, userId),
      listAllClearingsCount: () => countAllClearings(this.hubDb),
      maxClearingsPerUser: () => this.config.maxClearingsPerUser,
      maxHostedClearings: () => this.config.maxHostedClearings,
      isDeploymentMulti: () => this.config.deploymentMode === 'multi',
      hasClearingSlug: (slug) => Boolean(getClearingBySlug(this.hubDb, slug)),
      validateSlug: (rawSlug) => {
        const slug = sanitizeSlug(rawSlug);
        if (!SLUG_RE.test(slug) || RESERVED_SLUGS.has(slug)) {
          throw new HttpError(
            400,
            'invalid_slug',
            'Clearing URL must be 3-30 lowercase letters, numbers, or hyphens and not a reserved name.',
          );
        }
        return slug;
      },
      validateTimezone: (tz) => validateTimezone(tz),
      exportClearingData: (slug, user) => {
        const managed = this.getClearing(slug);
        if (!managed) throw new HttpError(404, 'not_found', 'No such clearing.');
        if (!this.isOwner(managed.record, user)) {
          throw new HttpError(403, 'forbidden', 'Only this clearing’s caretaker can export it.');
        }
        return {
          slug: managed.record.slug,
          worldTz: managed.record.worldTz,
          biome: managed.record.biome,
          visibility: managed.record.visibility,
          directoryListed: managed.record.directoryListed,
          ed25519PublicKey: managed.record.ed25519PublicKey,
          ed25519PrivateKeyPem: this.getClearingPrivateKeyPem(managed.record.slug),
          db: managed.db,
        };
      },
      createImportedClearingRecord: (input) => {
        const ed25519PrivateKeyEnc = encryptSecret(
          input.ed25519PrivateKeyPem,
          this.masterKey,
          this.ed25519Aad(input.slug),
        );
        const preset = PROVIDER_PRESETS.deepseek;
        const record = createClearingRecord(this.hubDb, {
          slug: input.slug,
          ownerUserId: input.ownerUserId,
          dbPath: input.dbPath,
          isFlagship: false,
          visibility: input.visibility,
          directoryListed: input.directoryListed,
          worldTz: input.worldTz,
          biome: input.biome,
          brainMode: 'mock',
          provider: 'deepseek',
          providerBaseUrl: preset.defaultBaseUrl,
          providerModel: preset.defaultModel,
          apiKeyEnc: null,
          apiKeyLast4: null,
          thinkingEffort: 'high',
          maxCallsPerHour: 18,
          maxCallsPerDay: 120,
          maxTokensPerDay: 1_000_000,
          benchTalkPolicy: 'everyone',
          paused: false,
          ed25519PublicKey: input.ed25519PublicKey,
          ed25519PrivateKeyEnc,
        });
        const managed = this.mountClearing(record);
        managed.runtime.start();
        this.relayClient?.refreshRegistrations();
        return this.toSummary(managed);
      },
      dataDir: () => this.config.dataDir,
    };
  }

  exportClearing(slug: string, user: UserRecord): ClearingExportBundle {
    return exportClearingBundle(this.portabilityHost(), slug, user);
  }

  importClearing(user: UserRecord, bundle: ClearingExportBundle, slugOverride?: string): ClearingSummary {
    return importClearingBundle(this.portabilityHost(), user, bundle, { slug: slugOverride });
  }

  private apiKeyAad(slug: string): string {
    return `clearing:${slug.toLowerCase()}:api_key`;
  }

  private ed25519Aad(slug: string): string {
    return `clearing:${slug.toLowerCase()}:ed25519`;
  }

  private decryptClearingApiKey(record: ClearingRecord): string {
    if (!record.apiKeyEnc) return '';
    return decryptSecret(record.apiKeyEnc, this.masterKey, this.apiKeyAad(record.slug));
  }

  private buildRuntimeConfig(record: ClearingRecord, resolvedProvider: ResolvedProviderConfig): Config {
    const owner = record.ownerUserId ? getUserById(this.hubDb, record.ownerUserId) : null;
    if (record.isFlagship) {
      return {
        ...this.config,
        dataDir: record.ownerUserId ? path.dirname(record.dbPath) : this.config.dataDir,
        ownerName: owner?.displayName ?? this.config.ownerName,
        worldTz: record.worldTz,
        brainMode: resolvedProvider.mode,
        deepseekBaseUrl: resolvedProvider.baseUrl,
        deepseekModel: resolvedProvider.model,
        deepseekApiKey: resolvedProvider.apiKey,
        thinkingEffort: resolvedProvider.thinkingEffort,
        maxCallsPerHour: record.maxCallsPerHour,
        maxCallsPerDay: record.maxCallsPerDay,
        maxTokensPerDay: record.maxTokensPerDay,
        meshDailyAllowance:
          record.isFlagship && record.meshDailyAllowance === 0
            ? this.config.meshDailyAllowance
            : record.meshDailyAllowance,
      };
    }

    const clearingDataDir = path.join(this.config.dataDir, 'clearings', record.slug);
    mkdirSync(clearingDataDir, { recursive: true });
    return {
      ...this.config,
      dataDir: clearingDataDir,
      ownerName: owner?.displayName ?? 'the caretaker',
      worldTz: record.worldTz,
      brainMode: resolvedProvider.mode,
      deepseekBaseUrl: resolvedProvider.baseUrl,
      deepseekModel: resolvedProvider.model,
      deepseekApiKey: resolvedProvider.apiKey,
      thinkingEffort: resolvedProvider.thinkingEffort,
      maxCallsPerHour: record.maxCallsPerHour,
      maxCallsPerDay: record.maxCallsPerDay,
      maxTokensPerDay: record.maxTokensPerDay,
      meshDailyAllowance: record.meshDailyAllowance,
      // Core proposals are strictly disabled on user-hatched clearings.
      proposalsEnabled: false,
      proposalTestsEnabled: false,
    };
  }

  private resolveClearingProvider(record: ClearingRecord): ResolvedProviderConfig {
    if (record.isFlagship && !record.apiKeyEnc && (record.brainMode === 'mock' || this.config.deepseekApiKey)) {
      return providerConfigFromAppConfig({
        ...this.config,
        brainMode: record.brainMode,
        deepseekBaseUrl: record.providerBaseUrl,
        deepseekModel: record.providerModel,
        thinkingEffort: record.thinkingEffort,
      });
    }
    return resolveProviderConfig({
      mode: record.brainMode,
      provider: record.provider,
      baseUrl: record.providerBaseUrl,
      model: record.providerModel,
      apiKey: this.decryptClearingApiKey(record),
      thinkingEffort: record.thinkingEffort,
    });
  }

  private mountClearing(record: ClearingRecord, genesisWhisper?: string | null): ManagedClearing {
    const dbDir = path.dirname(record.dbPath);
    const dbFile = path.basename(record.dbPath);
    const db = openDb(dbDir, dbFile);
    const hub = new Hub();
    const providerConfig = this.resolveClearingProvider(record);
    const runtimeConfig = this.buildRuntimeConfig(record, providerConfig);
    const apiBase = record.isFlagship ? '/api' : `/api/clearings/${record.slug}`;
    const runtime = new Runtime(runtimeConfig, db, hub, {
      slug: record.slug,
      handle: this.getClearingHandle(record.slug),
      apiBase,
      isFlagship: record.isFlagship,
      deploymentMode: this.config.deploymentMode,
      visibility: record.visibility,
      biome: record.biome,
      benchPolicy: record.benchTalkPolicy,
      paused: record.paused,
      creationEditPolicy: record.creationEditPolicy,
      creationEditors: record.creationEditors,
      lazyTick: !record.isFlagship,
      providerConfig,
      genesisWhisper,
      eyesPathPrefix: record.isFlagship ? '' : `/c/${record.slug}`,
      onSocialAction: (fromSlug, social) => this.social.handleCreatureSocialAction(fromSlug, social),
      onGiftOutfit: async (fromSlug, toHandle, outfit, note) => {
        const clean = toHandle.trim().replace(/^@+/, '').toLowerCase();
        const at = clean.indexOf('@');
        const targetSlug = at === -1 ? clean : clean.slice(0, at);
        const targetHost = at === -1 ? null : clean.slice(at + 1);
        const localHost = this.getClearingHandle(fromSlug).split('@')[1]?.toLowerCase() ?? null;
        if (!targetSlug || targetSlug === fromSlug) return;
        // Send the postcard first: it applies the blocklist and fails for unknown neighbors.
        try {
          await this.social.sendPostcard(
            fromSlug,
            toHandle,
            note?.trim()
              ? `Sent you an outfit I made ("${outfit.name}"): ${note.trim()}`
              : `I tailored an outfit for you called "${outfit.name}"!`,
            null,
            'creature',
          );
        } catch {
          return;
        }
        // The outfit itself only travels between clearings on this server.
        if (targetHost !== null && targetHost !== localHost) return;
        const target = this.getClearing(targetSlug);
        const senderCard = this.getLocalActorCard(fromSlug);
        if (target && senderCard && !repo.getNeighbor(target.runtime.db, senderCard.handle)?.blocked) {
          target.runtime.receiveGiftedOutfit({
            fromHandle: senderCard.handle,
            fromName: senderCard.name,
            outfit,
            note,
          });
        }
      },
      onGenesisComplete: () => {
        this.relayClient?.refreshRegistrations();
        void this.introduceNewClearingToFriends(record.slug);
      },
    });
    const managed: ManagedClearing = { record, db, hub, runtime };
    this.clearings.set(record.slug, managed);
    if (record.isFlagship) this.flagshipSlug = record.slug;
    return managed;
  }

  private ensureFlagshipRegistered(): ClearingRecord {
    const existing = getFlagshipClearing(this.hubDb);
    if (existing) return existing;

    const legacyDbPath = path.join(this.config.dataDir, 'poppop.db');
    let slug = 'home';
    if (existsSync(legacyDbPath)) {
      try {
        const legacyDb = openDb(this.config.dataDir, 'poppop.db');
        const creature = repo.getCreature(legacyDb);
        legacyDb.close();
        if (creature?.name) {
          const candidate = sanitizeSlug(creature.name);
          if (candidate.length >= 3 && !RESERVED_SLUGS.has(candidate)) slug = candidate;
        }
      } catch {
        // Keep 'home' if inspecting legacy creature fails.
      }
    }

    const keypair = generateEd25519Keypair();
    const encPrivate = encryptSecret(keypair.privateKeyPem, this.masterKey, this.ed25519Aad(slug));
    const flagship = createClearingRecord(this.hubDb, {
      slug,
      ownerUserId: null,
      dbPath: legacyDbPath,
      isFlagship: true,
      visibility: 'public',
      directoryListed: true,
      worldTz: this.config.worldTz,
      brainMode: this.config.brainMode,
      provider: 'deepseek',
      providerBaseUrl: this.config.deepseekBaseUrl,
      providerModel: this.config.deepseekModel,
      apiKeyEnc: null,
      apiKeyLast4: this.config.deepseekApiKey ? this.config.deepseekApiKey.slice(-4) : null,
      thinkingEffort: this.config.thinkingEffort,
      maxCallsPerHour: this.config.maxCallsPerHour,
      maxCallsPerDay: this.config.maxCallsPerDay,
      maxTokensPerDay: this.config.maxTokensPerDay,
      benchTalkPolicy: 'everyone',
      paused: false,
      ed25519PublicKey: keypair.publicKeyPem,
      ed25519PrivateKeyEnc: encPrivate,
    });
    return flagship;
  }

  start(): void {
    const existingFlagship = getFlagshipClearing(this.hubDb);
    const hasLegacyDb = existsSync(path.join(this.config.dataDir, 'poppop.db'));
    const skipAutoFlagship =
      this.config.deploymentMode === 'multi' &&
      !existingFlagship &&
      !hasLegacyDb &&
      (this.config.flagshipOnboarding || (this.config.brainMode === 'live' && !this.config.deepseekApiKey));

    if (!skipAutoFlagship) {
      const flagship = this.ensureFlagshipRegistered();
      this.flagshipSlug = flagship.slug;
    } else {
      this.flagshipSlug = null;
    }

    const all = listClearingRecords(this.hubDb);
    for (const record of all) {
      const managed = this.mountClearing(record);
      managed.runtime.start();
    }
    this.relayClient?.start();
  }

  stop(): void {
    this.relayClient?.stop();
    this.relayServer?.closeAll();
    for (const managed of this.clearings.values()) {
      managed.runtime.stop();
      managed.hub.closeAll();
      try {
        managed.db.close();
      } catch {
        // ignore close errors
      }
    }
    this.clearings.clear();
    try {
      this.hubDb.close();
    } catch {
      // ignore
    }
  }

  needsFlagshipOnboarding(): boolean {
    return this.flagshipSlug === null || !this.clearings.has(this.flagshipSlug);
  }

  getFlagshipOrNull(): ManagedClearing | null {
    return this.flagshipSlug ? (this.clearings.get(this.flagshipSlug) ?? null) : null;
  }

  getFlagship(): ManagedClearing {
    const flagship = this.getFlagshipOrNull();
    if (!flagship) throw new Error('Flagship clearing is not mounted');
    return flagship;
  }

  getClearing(slug: string): ManagedClearing | null {
    return this.clearings.get(slug.toLowerCase()) ?? null;
  }

  isOwner(record: ClearingRecord, user: UserRecord | null): boolean {
    if (!user) return false;
    if (record.ownerUserId !== null && record.ownerUserId === user.id) return true;
    if (user.role === 'admin') {
      return record.isFlagship || record.ownerUserId === null;
    }
    return false;
  }

  canViewClearing(managed: ManagedClearing, user: UserRecord | null): boolean {
    if (managed.record.visibility !== 'private') return true;
    return this.isOwner(managed.record, user);
  }

  toSummary(managed: ManagedClearing): ClearingSummary {
    const { record, runtime, hub } = managed;
    const owner = record.ownerUserId ? getUserById(this.hubDb, record.ownerUserId) : null;
    const fields = runtime.getSummaryFields();
    return {
      slug: record.slug,
      isFlagship: record.isFlagship,
      visibility: record.visibility,
      biome: record.biome,
      directoryListed: record.directoryListed,
      paused: record.paused,
      brainMode: record.brainMode,
      provider: record.provider,
      ownerUsername: owner?.username ?? null,
      ownerDisplayName: owner?.displayName ?? (record.isFlagship ? this.config.ownerName : 'caretaker'),
      worldTz: record.worldTz,
      watchers: hub.count(),
      status: runtime.getStatus(),
      mood: fields.mood,
      actLabel: fields.actLabel,
      creatureName: fields.creatureName,
      creatureSpecies: fields.creatureSpecies,
      palette: fields.palette,
      growthStage: fields.growthStage,
      growthLabel: fields.growthLabel,
      createdAt: record.createdAt,
      handle: this.getClearingHandle(record.slug),
      remote: false,
      serverUrl: this.getPublicOrigin(),
      viaRelay: false,
      online: true,
    };
  }

  listPublicClearings(): ClearingSummary[] {
    const out: ClearingSummary[] = [];
    const seenHandles = new Set<string>();
    for (const managed of this.clearings.values()) {
      if (managed.record.visibility === 'public' && managed.record.directoryListed) {
        const summary = this.toSummary(managed);
        if (summary.handle) seenHandles.add(summary.handle.toLowerCase());
        out.push(summary);
      }
    }
    for (const entry of listOnlineDirectoryEntries(this.hubDb, 100)) {
      if (seenHandles.has(entry.handle.toLowerCase())) continue;
      out.push({
        slug: entry.slug,
        isFlagship: false,
        visibility: 'public',
        directoryListed: true,
        paused: false,
        brainMode: 'live',
        provider: 'custom',
        ownerUsername: null,
        ownerDisplayName: entry.ownerDisplayName,
        worldTz: 'UTC',
        watchers: 0,
        status: 'awake',
        mood: entry.mood,
        actLabel: entry.actLabel,
        creatureName: entry.displayName,
        creatureSpecies: entry.species,
        palette: entry.palette,
        growthStage: entry.stage,
        growthLabel: entry.stage.charAt(0).toUpperCase() + entry.stage.slice(1),
        createdAt: entry.lastSeenAt,
        handle: entry.handle,
        remote: true,
        serverUrl: entry.serverUrl,
        viaRelay: entry.viaRelay,
        online: entry.online,
      });
    }
    return out;
  }

  listOwnedClearings(userId: number): ClearingSummary[] {
    return listClearingsByOwner(this.hubDb, userId)
      .map((rec) => this.clearings.get(rec.slug))
      .filter((m): m is ManagedClearing => Boolean(m))
      .map((m) => this.toSummary(m));
  }

  getSettings(slug: string, user: UserRecord): ClearingSettingsPublic {
    const managed = this.getClearing(slug);
    if (!managed) throw new HttpError(404, 'not_found', 'No such clearing.');
    if (!this.isOwner(managed.record, user)) {
      throw new HttpError(403, 'forbidden', 'Only this clearing’s caretaker can view its settings.');
    }
    const r = managed.record;
    return {
      slug: r.slug,
      isFlagship: r.isFlagship,
      visibility: r.visibility,
      biome: r.biome,
      directoryListed: r.directoryListed,
      ambientDiscoverable: r.ambientDiscoverable,
      worldTz: r.worldTz,
      brainMode: r.brainMode,
      provider: r.provider,
      providerBaseUrl: r.providerBaseUrl,
      providerModel: r.providerModel,
      hasApiKey: Boolean(r.apiKeyEnc || (r.isFlagship && this.config.deepseekApiKey)),
      apiKeyLast4: r.apiKeyLast4,
      thinkingEffort: r.thinkingEffort,
      maxCallsPerHour: r.maxCallsPerHour,
      maxCallsPerDay: r.maxCallsPerDay,
      maxTokensPerDay: r.maxTokensPerDay,
      benchTalkPolicy: r.benchTalkPolicy,
      paused: r.paused,
      creationEditPolicy: r.creationEditPolicy,
      creationEditors: r.creationEditors,
      meshDailyAllowance: r.meshDailyAllowance,
      publicKeyPem: r.ed25519PublicKey,
      createdAt: r.createdAt,
    };
  }

  async hatchClearing(user: UserRecord, input: HatchInput): Promise<ClearingSummary> {
    if (this.config.deploymentMode !== 'multi') {
      throw new HttpError(403, 'multi_disabled', 'Hatching additional clearings is disabled on this server.');
    }
    const slug = sanitizeSlug(input.slug);
    if (!SLUG_RE.test(slug) || RESERVED_SLUGS.has(slug)) {
      throw new HttpError(
        400,
        'invalid_slug',
        'Clearing URL must be 3-30 lowercase letters, numbers, or hyphens and not a reserved name.',
      );
    }
    if (getClearingBySlug(this.hubDb, slug)) {
      throw new HttpError(409, 'slug_taken', 'A clearing with that name already exists.');
    }
    if (user.role !== 'admin' && countClearingsByOwner(this.hubDb, user.id) >= this.config.maxClearingsPerUser) {
      throw new HttpError(
        403,
        'clearing_limit',
        `You can host up to ${this.config.maxClearingsPerUser} clearings on this account.`,
      );
    }
    if (countAllClearings(this.hubDb) >= this.config.maxHostedClearings) {
      throw new HttpError(503, 'server_full', 'This meadow is currently at capacity.');
    }

    const worldTz = input.worldTz?.trim() || this.config.worldTz;
    validateTimezone(worldTz);

    const visibility: ClearingVisibility = input.visibility ?? 'public';
    const biome: BiomeId = input.biome && input.biome in BIOMES ? input.biome : 'meadow';
    const directoryListed = input.directoryListed ?? visibility === 'public';
    const provider: ProviderId = input.provider ?? 'deepseek';
    const preset = PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS.deepseek;
    let baseUrl = (input.providerBaseUrl?.trim() || preset.defaultBaseUrl).replace(/\/$/, '');
    const model = input.providerModel?.trim() || preset.defaultModel;
    const apiKey = input.apiKey?.trim() ?? '';

    if (input.brainMode === 'live') {
      if (!baseUrl) throw new HttpError(400, 'invalid_provider', 'A provider base URL is required.');
      if (!model) throw new HttpError(400, 'invalid_provider', 'A model name is required.');
      if (provider !== 'custom' && !apiKey) {
        throw new HttpError(400, 'missing_api_key', 'An API key is required for live mode.');
      }
      try {
        baseUrl = await assertSafeProviderUrl(baseUrl, this.config.allowPrivateLlmUrls);
      } catch (error) {
        throw new HttpError(400, 'unsafe_provider_url', error instanceof Error ? error.message : 'Invalid provider URL.');
      }
    }

    if (input.inviteCode?.trim()) {
      await this.redeemFriendInvite(input.inviteCode.trim(), user, { tolerateMissingOrExhausted: false });
    }

    const clearingDir = path.join(this.config.dataDir, 'clearings', slug);
    mkdirSync(clearingDir, { recursive: true });
    const dbPath = path.join(clearingDir, 'poppop.db');

    const keypair = generateEd25519Keypair();
    const ed25519PrivateKeyEnc = encryptSecret(keypair.privateKeyPem, this.masterKey, this.ed25519Aad(slug));
    const apiKeyEnc = apiKey ? encryptSecret(apiKey, this.masterKey, this.apiKeyAad(slug)) : null;
    const apiKeyLast4 = apiKey ? apiKey.slice(-4) : null;

    const maxCallsPerHour = Math.min(60, Math.max(1, input.maxCallsPerHour ?? 18));
    const maxCallsPerDay = Math.min(500, Math.max(1, input.maxCallsPerDay ?? 120));
    const maxTokensPerDay = Math.min(10_000_000, Math.max(10_000, input.maxTokensPerDay ?? 1_000_000));

    const asFlagship = this.needsFlagshipOnboarding() && user.role === 'admin';
    const record = createClearingRecord(this.hubDb, {
      slug,
      ownerUserId: user.id,
      dbPath,
      isFlagship: asFlagship,
      visibility: asFlagship ? (input.visibility ?? 'public') : visibility,
      biome,
      directoryListed: asFlagship ? (input.directoryListed ?? true) : directoryListed,
      worldTz,
      brainMode: input.brainMode,
      provider,
      providerBaseUrl: baseUrl,
      providerModel: model,
      apiKeyEnc,
      apiKeyLast4,
      thinkingEffort: input.thinkingEffort ?? 'high',
      maxCallsPerHour,
      maxCallsPerDay,
      maxTokensPerDay,
      benchTalkPolicy: 'everyone',
      paused: false,
      ed25519PublicKey: keypair.publicKeyPem,
      ed25519PrivateKeyEnc,
    });

    if (asFlagship) this.flagshipSlug = record.slug;
    const managed = this.mountClearing(record, input.whisper?.trim() || null);
    managed.runtime.start();
    this.relayClient?.refreshRegistrations();
    void this.introduceNewClearingToFriends(record.slug);
    return this.toSummary(managed);
  }

  async updateClearingSettings(
    slug: string,
    user: UserRecord,
    patch: ClearingSettingsPatch,
  ): Promise<ClearingSettingsPublic> {
    const managed = this.getClearing(slug);
    if (!managed) throw new HttpError(404, 'not_found', 'No such clearing.');
    if (!this.isOwner(managed.record, user)) {
      throw new HttpError(403, 'forbidden', 'Only this clearing’s caretaker can change its settings.');
    }

    const current = managed.record;
    const nextTz = patch.worldTz?.trim() || current.worldTz;
    validateTimezone(nextTz);

    const nextMode = patch.brainMode ?? current.brainMode;
    const nextProvider = patch.provider ?? current.provider;
    const preset = PROVIDER_PRESETS[nextProvider] ?? PROVIDER_PRESETS.deepseek;
    let nextBaseUrl = (
      patch.providerBaseUrl !== undefined
        ? patch.providerBaseUrl.trim() || preset.defaultBaseUrl
        : patch.provider && patch.provider !== current.provider
          ? preset.defaultBaseUrl
          : current.providerBaseUrl
    ).replace(/\/$/, '');
    const nextModel =
      patch.providerModel !== undefined
        ? patch.providerModel.trim() || preset.defaultModel
        : patch.provider && patch.provider !== current.provider
          ? preset.defaultModel
          : current.providerModel;

    let apiKeyEnc = current.apiKeyEnc;
    let apiKeyLast4 = current.apiKeyLast4;
    if (patch.apiKey === null) {
      apiKeyEnc = null;
      apiKeyLast4 = null;
    } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
      const cleanKey = patch.apiKey.trim();
      apiKeyEnc = encryptSecret(cleanKey, this.masterKey, this.apiKeyAad(current.slug));
      apiKeyLast4 = cleanKey.slice(-4);
    }

    if (nextMode === 'live') {
      if (!nextBaseUrl) throw new HttpError(400, 'invalid_provider', 'A provider base URL is required.');
      if (!nextModel) throw new HttpError(400, 'invalid_provider', 'A model name is required.');
      const hasServerFallbackKey = current.isFlagship && Boolean(this.config.deepseekApiKey);
      if (nextProvider !== 'custom' && !apiKeyEnc && !hasServerFallbackKey) {
        throw new HttpError(400, 'missing_api_key', 'Attach an API key before switching to live mode.');
      }
      try {
        nextBaseUrl = await assertSafeProviderUrl(nextBaseUrl, this.config.allowPrivateLlmUrls);
      } catch (error) {
        throw new HttpError(400, 'unsafe_provider_url', error instanceof Error ? error.message : 'Invalid provider URL.');
      }
    }

    const updated = updateClearingRecord(this.hubDb, current.slug, {
      visibility: patch.visibility,
      biome: patch.biome,
      directoryListed: patch.directoryListed,
      ambientDiscoverable: patch.ambientDiscoverable,
      worldTz: nextTz,
      brainMode: nextMode,
      provider: nextProvider,
      providerBaseUrl: nextBaseUrl,
      providerModel: nextModel,
      apiKeyEnc,
      apiKeyLast4,
      thinkingEffort: patch.thinkingEffort,
      maxCallsPerHour: patch.maxCallsPerHour,
      maxCallsPerDay: patch.maxCallsPerDay,
      maxTokensPerDay: patch.maxTokensPerDay,
      benchTalkPolicy: patch.benchTalkPolicy,
      paused: patch.paused,
      creationEditPolicy: patch.creationEditPolicy,
      creationEditors: patch.creationEditors,
      meshDailyAllowance: patch.meshDailyAllowance,
    })!;
    managed.record = updated;

    const providerConfig = this.resolveClearingProvider(updated);
    const runtimeConfig = this.buildRuntimeConfig(updated, providerConfig);
    managed.runtime.reconfigure({
      configPatch: runtimeConfig,
      providerConfig,
      visibility: updated.visibility,
      biome: updated.biome,
      benchPolicy: updated.benchTalkPolicy,
      paused: updated.paused,
      ambientDiscoverable: updated.ambientDiscoverable,
      creationEditPolicy: updated.creationEditPolicy,
      creationEditors: updated.creationEditors,
    });
    if (!updated.ambientDiscoverable || updated.visibility !== 'public') {
      purgeSkySignalsForClearing(this.hubDb, updated.slug);
    }

    return this.getSettings(updated.slug, user);
  }

  /**
   * Sends an opt-in ambient sky signal (optionally carrying one Wonder Book clue)
   * between two mutually eligible same-host clearings.
   */
  sendAmbientSkySignal(
    fromSlug: string,
    toSlug: string,
    rhythm: string,
    clueWonderId?: number | null,
    nowMs = Date.now(),
  ): { ok: boolean; pairRef?: string; reason?: string } {
    const from = this.getClearing(fromSlug);
    if (!from) return { ok: false, reason: 'Clearing not found.' };
    const ls = currentLandscape(from.db, from.record.slug, from.record.biome, from.record.worldTz, nowMs);
    const pairRef = opaquePairRef(fromSlug, toSlug);
    const clue = clueWonderId
      ? clueFromWonderPage(from.db, clueWonderId, from.runtime.getSummaryFields().creatureName ?? 'a distant star')
      : null;
    const res = sendSkySignal(this.hubDb, from.db, {
      fromSlug: from.record.slug,
      toSlug: toSlug.toLowerCase(),
      seed: ls.context.seed,
      rhythm,
      clue,
      nowMs,
    });
    if (res.ok) from.runtime.broadcastSnapshot();
    return res;
  }

  /**
   * Runs one same-host ambient sky pass: pairs mutually opted-in public clearings,
   * delivers pending peer signals, and upgrades mutual replies into Waystone neighbors
   * without any caretaker prompt. Private or non-opted-in clearings exchange nothing.
   */
  runAmbientSkyPass(nowMs = Date.now()): { eligible: number; delivered: number } {
    const eligible = [...this.clearings.values()].filter((m) =>
      isEligibleForSkyPool({
        visibility: m.record.visibility,
        ambientDiscoverable: m.record.ambientDiscoverable,
        paused: m.record.paused,
      }),
    );

    // Pair eligible clearings so each can notice a distant light without revealing slugs
    for (let i = 0; i < eligible.length; i += 1) {
      for (let j = i + 1; j < eligible.length; j += 1) {
        const a = eligible[i];
        const b = eligible[j];
        const pairRef = opaquePairRef(a.record.slug, b.record.slug);
        const lsA = currentLandscape(a.db, a.record.slug, a.record.biome, a.record.worldTz, nowMs);
        const lsB = currentLandscape(b.db, b.record.slug, b.record.biome, b.record.worldTz, nowMs);
        noticeAmbientLight(a.db, {
          seed: lsA.context.seed,
          pairRef,
          motif: 'a faint light that drifts against the stars',
          observation: 'Noticed an unfamiliar pinpoint glowing steadily above the Waystone.',
          nowMs,
        });
        noticeAmbientLight(b.db, {
          seed: lsB.context.seed,
          pairRef,
          motif: 'a faint light that drifts against the stars',
          observation: 'Noticed an unfamiliar pinpoint glowing steadily above the Waystone.',
          nowMs,
        });
      }
    }

    let delivered = 0;
    for (const m of eligible) {
      const ls = currentLandscape(m.db, m.record.slug, m.record.biome, m.record.worldTz, nowMs);
      const count = deliverIncomingSkySignals(this.hubDb, m.db, {
        toSlug: m.record.slug,
        seed: ls.context.seed,
        nowMs,
        resolvePeerIdentity: (peerSlug) => {
          const peer = this.getClearing(peerSlug);
          if (!peer) return null;
          return {
            handle: this.getClearingHandle(peer.record.slug),
            displayName: peer.runtime.getSummaryFields().creatureName ?? peer.record.slug,
          };
        },
        onMutualIntroduction: (fromSlug, toSlug) => {
          const peerA = this.getClearing(fromSlug);
          const peerB = this.getClearing(toSlug);
          if (!peerA || !peerB) return;
          const cardA = this.getLocalActorCard(peerA.record.slug);
          const cardB = this.getLocalActorCard(peerB.record.slug);
          if (cardA && cardB) {
            repo.upsertNeighbor(peerA.db, {
              handle: cardB.handle,
              slug: cardB.slug,
              serverUrl: cardB.serverUrl,
              displayName: cardB.name,
              species: cardB.species,
              accent: cardB.appearance.palette[0] ?? '#8ad2dc',
              stage: cardB.stage,
              publicKey: cardB.publicKeyPem,
              introducedBy: 'sky_signal',
            });
            repo.upsertNeighbor(peerB.db, {
              handle: cardA.handle,
              slug: cardA.slug,
              serverUrl: cardA.serverUrl,
              displayName: cardA.name,
              species: cardA.species,
              accent: cardA.appearance.palette[0] ?? '#8ad2dc',
              stage: cardA.stage,
              publicKey: cardA.publicKeyPem,
              introducedBy: 'sky_signal',
            });
          }
        },
      });
      if (count > 0) {
        delivered += count;
        m.runtime.broadcastSnapshot();
      }
    }
    return { eligible: eligible.length, delivered };
  }

  deleteClearing(slug: string, user: UserRecord): void {
    const managed = this.getClearing(slug);
    if (!managed) throw new HttpError(404, 'not_found', 'No such clearing.');
    if (!this.isOwner(managed.record, user)) {
      throw new HttpError(403, 'forbidden', 'Only this clearing’s caretaker can remove it.');
    }
    if (managed.record.isFlagship) {
      throw new HttpError(400, 'cannot_delete_flagship', 'The flagship clearing cannot be deleted from the web UI.');
    }
    managed.runtime.stop();
    managed.hub.closeAll();
    try {
      managed.db.close();
    } catch {
      // ignore
    }
    this.clearings.delete(managed.record.slug);
    deleteClearingRecord(this.hubDb, managed.record.slug);
    const clearingDir = path.join(this.config.dataDir, 'clearings', managed.record.slug);
    rmSync(clearingDir, { recursive: true, force: true });
  }

  // ---------------------------------------------------------------------------
  // User online presence, friend invites & mutual neighborhoods

  markUserActive(userId: number, nowMs = Date.now()): void {
    this.lastUserActivityMs.set(userId, nowMs);
  }

  attachUserSocket(userId: number): void {
    this.activeUserSockets.set(userId, (this.activeUserSockets.get(userId) ?? 0) + 1);
    this.markUserActive(userId);
  }

  detachUserSocket(userId: number): void {
    const next = (this.activeUserSockets.get(userId) ?? 1) - 1;
    if (next <= 0) this.activeUserSockets.delete(userId);
    else this.activeUserSockets.set(userId, next);
    this.markUserActive(userId);
  }

  getUserPresence(userId: number, nowMs = Date.now()): { online: boolean; lastSeenAt: string | null } {
    const sockets = this.activeUserSockets.get(userId) ?? 0;
    const lastMs = this.lastUserActivityMs.get(userId) ?? null;
    const online = sockets > 0 || (lastMs !== null && nowMs - lastMs < 120_000);
    return {
      online,
      lastSeenAt: lastMs !== null ? new Date(lastMs).toISOString() : null,
    };
  }

  private getUserMountedClearings(userId: number, includePrivate = false): ManagedClearing[] {
    const owner = getUserById(this.hubDb, userId);
    const out: ManagedClearing[] = [];
    for (const managed of this.clearings.values()) {
      const owns =
        managed.record.ownerUserId === userId ||
        (owner?.role === 'admin' && managed.record.isFlagship && managed.record.ownerUserId === null);
      if (!owns) continue;
      if (!includePrivate && managed.record.visibility === 'private') continue;
      out.push(managed);
    }
    return out;
  }

  private toFriendClearingStatus(managed: ManagedClearing): FriendClearingStatus {
    const summary = this.toSummary(managed);
    const activeVisit = repo.getActiveVisit(managed.db);
    return {
      slug: summary.slug,
      handle: summary.handle ?? summary.slug,
      isFlagship: summary.isFlagship,
      visibility: summary.visibility,
      biome: summary.biome ?? 'meadow',
      paused: summary.paused,
      status: summary.status,
      mood: summary.mood,
      actLabel: summary.actLabel,
      watchers: summary.watchers,
      inVisit: Boolean(activeVisit && activeVisit.status === 'active'),
      visitPeerName: activeVisit && activeVisit.status === 'active' ? activeVisit.peerName : null,
      creatureName: summary.creatureName,
      creatureSpecies: summary.creatureSpecies,
      palette: summary.palette,
      growthLabel: summary.growthLabel,
    };
  }

  private buildFriendEntry(
    otherUserId: number,
    friendshipStatus: FriendEntry['friendshipStatus'],
    since: string,
  ): FriendEntry | null {
    const other = getUserById(this.hubDb, otherUserId);
    if (!other) return null;
    const presence = this.getUserPresence(other.id);
    const clearings =
      friendshipStatus === 'accepted'
        ? this.getUserMountedClearings(other.id, false).map((m) => this.toFriendClearingStatus(m))
        : [];
    return {
      userId: other.id,
      username: other.username,
      displayName: other.displayName,
      online: presence.online,
      lastSeenAt: presence.lastSeenAt,
      friendshipStatus,
      since,
      clearings,
    };
  }

  private toPublicInvite(record: FriendInviteDbRecord, requestOrigin?: string): FriendInviteRecord {
    const nowMs = Date.now();
    const expired = Date.parse(record.expiresAt) <= nowMs;
    const exhausted = record.usesCount >= record.maxUses;
    const origin = (this.getPublicOrigin() ?? requestOrigin ?? '').replace(/\/$/, '');
    return {
      ...record,
      inviteUrl: `${origin}/invite/${record.code}`,
      expired,
      exhausted,
    };
  }

  private async linkFriendsClearings(
    userAId: number,
    userBId: number,
    preferredSlugA?: string | null,
    preferredSlugB?: string | null,
  ): Promise<void> {
    const listA = this.getUserMountedClearings(userAId, false).filter((m) =>
      this.getLocalActorCard(m.record.slug),
    );
    const listB = this.getUserMountedClearings(userBId, false).filter((m) =>
      this.getLocalActorCard(m.record.slug),
    );
    if (!listA.length || !listB.length) return;

    const orderedA = preferredSlugA
      ? [...listA].sort((x, y) => (x.record.slug === preferredSlugA ? -1 : y.record.slug === preferredSlugA ? 1 : 0))
      : listA;
    const orderedB = preferredSlugB
      ? [...listB].sort((x, y) => (x.record.slug === preferredSlugB ? -1 : y.record.slug === preferredSlugB ? 1 : 0))
      : listB;

    const ownerA = getUserById(this.hubDb, userAId)?.displayName ?? 'friend';
    const ownerB = getUserById(this.hubDb, userBId)?.displayName ?? 'friend';

    for (const a of orderedA) {
      for (const b of orderedB) {
        if (a.record.slug === b.record.slug) continue;
        try {
          await this.social.introduceNeighbor(a.record.slug, this.getClearingHandle(b.record.slug), `friend:${ownerB}`);
        } catch {
          // Ignore individual intro failures if busy or unhatched.
        }
        try {
          await this.social.introduceNeighbor(b.record.slug, this.getClearingHandle(a.record.slug), `friend:${ownerA}`);
        } catch {
          // Ignore individual intro failures.
        }
      }
    }
  }

  private async introduceNewClearingToFriends(slug: string): Promise<void> {
    const managed = this.getClearing(slug);
    if (!managed || managed.record.visibility === 'private') return;
    if (!this.getLocalActorCard(managed.record.slug)) return;
    const ownerId = managed.record.ownerUserId;
    if (!ownerId) return;

    const friendships = listFriendshipsForUser(this.hubDb, ownerId).filter((f) => f.status === 'accepted');
    for (const f of friendships) {
      const friendId = f.userAId === ownerId ? f.userBId : f.userAId;
      await this.linkFriendsClearings(ownerId, friendId, managed.record.slug, null);
    }
  }

  createFriendInvite(
    user: UserRecord,
    input: { clearingSlug?: string | null; message?: string; maxUses?: number; expiresInDays?: number },
    requestOrigin?: string,
  ): FriendInviteRecord {
    this.markUserActive(user.id);
    let clearingSlug: string | null = null;
    if (input.clearingSlug?.trim()) {
      const target = this.getClearing(input.clearingSlug.trim().toLowerCase());
      if (!target || !this.isOwner(target.record, user)) {
        throw new HttpError(403, 'forbidden', 'You can only attach a clearing you care for to an invite.');
      }
      clearingSlug = target.record.slug;
    } else {
      const owned = this.getUserMountedClearings(user.id, true);
      clearingSlug = owned[0]?.record.slug ?? null;
    }

    const code = randomBytes(9).toString('base64url');
    const maxUses = Math.min(25, Math.max(1, input.maxUses ?? 1));
    const expiresDays = Math.min(30, Math.max(1, input.expiresInDays ?? 14));
    const expiresAt = new Date(Date.now() + expiresDays * 86_400_000).toISOString();
    const message = (input.message ?? '').trim().slice(0, 240);

    const record = createFriendInviteRecord(this.hubDb, {
      code,
      inviterUserId: user.id,
      inviterClearingSlug: clearingSlug,
      message,
      maxUses,
      expiresAt,
    });
    return this.toPublicInvite(record, requestOrigin);
  }

  revokeFriendInvite(user: UserRecord, inviteId: number): void {
    const deleted = deleteFriendInviteRecord(this.hubDb, inviteId, user.id);
    if (!deleted) {
      throw new HttpError(404, 'invite_not_found', 'No such invite link on your account.');
    }
  }

  getInvitePreview(code: string): PublicInvitePreview {
    const clean = code.trim();
    const invite = getFriendInviteByCode(this.hubDb, clean);
    if (!invite) {
      throw new HttpError(404, 'invite_not_found', 'This invite link does not exist or has been revoked.');
    }
    const inviter = getUserById(this.hubDb, invite.inviterUserId);
    if (!inviter) {
      throw new HttpError(404, 'invite_not_found', 'The caretaker who sent this invite no longer exists.');
    }
    const expired = Date.parse(invite.expiresAt) <= Date.now();
    const exhausted = invite.usesCount >= invite.maxUses;
    const valid = !expired && !exhausted;

    const inviterClearings = this.getUserMountedClearings(inviter.id, false);
    const featured =
      (invite.inviterClearingSlug
        ? inviterClearings.find((m) => m.record.slug === invite.inviterClearingSlug)
        : null) ?? inviterClearings[0] ?? null;

    let clearingPreview: PublicInvitePreview['clearing'] = null;
    if (featured) {
      const summary = this.toSummary(featured);
      clearingPreview = {
        slug: summary.slug,
        handle: summary.handle ?? summary.slug,
        isFlagship: summary.isFlagship,
        biome: summary.biome ?? 'meadow',
        creatureName: summary.creatureName,
        creatureSpecies: summary.creatureSpecies,
        palette: summary.palette,
        mood: summary.mood,
        actLabel: summary.actLabel,
        status: summary.status,
      };
    }

    return {
      code: invite.code,
      valid,
      reason: expired ? 'expired' : exhausted ? 'exhausted' : undefined,
      inviterUsername: inviter.username,
      inviterDisplayName: inviter.displayName,
      message: invite.message,
      expiresAt: invite.expiresAt,
      remainingUses: Math.max(0, invite.maxUses - invite.usesCount),
      clearing: clearingPreview,
    };
  }

  async redeemFriendInvite(
    code: string,
    user: UserRecord,
    _opts?: { tolerateMissingOrExhausted?: boolean },
  ): Promise<{ friend: FriendEntry; inviterClearingSlug: string | null; alreadyFriends: boolean }> {
    this.markUserActive(user.id);
    const invite = getFriendInviteByCode(this.hubDb, code.trim());
    if (!invite) {
      throw new HttpError(404, 'invite_not_found', 'This invite link does not exist or has been revoked.');
    }
    if (invite.inviterUserId === user.id) {
      throw new HttpError(400, 'self_invite', 'You cannot accept your own friend invite link.');
    }

    const existing = getFriendship(this.hubDb, invite.inviterUserId, user.id);
    if (existing && existing.status === 'accepted') {
      await this.linkFriendsClearings(invite.inviterUserId, user.id, invite.inviterClearingSlug, null);
      const friend = this.buildFriendEntry(invite.inviterUserId, 'accepted', existing.acceptedAt ?? existing.createdAt);
      if (!friend) throw new HttpError(404, 'invite_not_found', 'Inviter account not found.');
      return { friend, inviterClearingSlug: invite.inviterClearingSlug, alreadyFriends: true };
    }

    if (Date.parse(invite.expiresAt) <= Date.now()) {
      throw new HttpError(410, 'invite_expired', 'This invite link has expired.');
    }
    if (!incrementFriendInviteUses(this.hubDb, invite.id)) {
      throw new HttpError(410, 'invite_exhausted', 'This invite link has already been used.');
    }

    const friendship = upsertAcceptedFriendship(this.hubDb, invite.inviterUserId, user.id, invite.inviterUserId);
    await this.linkFriendsClearings(invite.inviterUserId, user.id, invite.inviterClearingSlug, null);
    const friend = this.buildFriendEntry(invite.inviterUserId, 'accepted', friendship.acceptedAt ?? friendship.createdAt);
    if (!friend) throw new HttpError(404, 'invite_not_found', 'Inviter account not found.');
    return { friend, inviterClearingSlug: invite.inviterClearingSlug, alreadyFriends: false };
  }

  listFriendsOverview(user: UserRecord, requestOrigin?: string): FriendsOverviewResponse {
    this.markUserActive(user.id);
    const rows = listFriendshipsForUser(this.hubDb, user.id);
    const friends: FriendEntry[] = [];
    const incomingRequests: FriendEntry[] = [];
    const outgoingRequests: FriendEntry[] = [];

    for (const row of rows) {
      const otherId = row.userAId === user.id ? row.userBId : row.userAId;
      if (row.status === 'accepted') {
        const entry = this.buildFriendEntry(otherId, 'accepted', row.acceptedAt ?? row.createdAt);
        if (entry) friends.push(entry);
      } else if (row.requestedByUserId === user.id) {
        const entry = this.buildFriendEntry(otherId, 'pending_outgoing', row.createdAt);
        if (entry) outgoingRequests.push(entry);
      } else {
        const entry = this.buildFriendEntry(otherId, 'pending_incoming', row.createdAt);
        if (entry) incomingRequests.push(entry);
      }
    }

    friends.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    });

    const invites = listFriendInvitesByUser(this.hubDb, user.id).map((inv) =>
      this.toPublicInvite(inv, requestOrigin),
    );

    return { friends, incomingRequests, outgoingRequests, invites };
  }

  async sendFriendRequest(user: UserRecord, rawIdentifier: string): Promise<FriendEntry> {
    this.markUserActive(user.id);
    const clean = rawIdentifier.trim().replace(/^@+/, '');
    if (!clean) {
      throw new HttpError(400, 'invalid_username', 'Enter a caretaker username or email.');
    }
    const target = findUserByIdentifier(this.hubDb, clean);
    if (!target) {
      throw new HttpError(404, 'user_not_found', `No caretaker "${clean}" was found.`);
    }
    if (target.id === user.id) {
      throw new HttpError(400, 'self_friend', 'You cannot add yourself as a friend.');
    }

    const existing = getFriendship(this.hubDb, user.id, target.id);
    if (existing) {
      if (existing.status === 'accepted') {
        return this.buildFriendEntry(target.id, 'accepted', existing.acceptedAt ?? existing.createdAt)!;
      }
      if (existing.requestedByUserId !== user.id) {
        const accepted = acceptPendingFriendship(this.hubDb, user.id, target.id)!;
        await this.linkFriendsClearings(user.id, target.id);
        return this.buildFriendEntry(target.id, 'accepted', accepted.acceptedAt ?? accepted.createdAt)!;
      }
      return this.buildFriendEntry(target.id, 'pending_outgoing', existing.createdAt)!;
    }

    const pending = createPendingFriendship(this.hubDb, user.id, target.id);
    return this.buildFriendEntry(target.id, 'pending_outgoing', pending.createdAt)!;
  }

  async respondFriendRequest(
    user: UserRecord,
    otherUserId: number,
    accept: boolean,
  ): Promise<{ ok: boolean; status: 'accepted' | 'declined' }> {
    this.markUserActive(user.id);
    const existing = getFriendship(this.hubDb, user.id, otherUserId);
    if (!existing) {
      throw new HttpError(404, 'request_not_found', 'No friend request found.');
    }
    if (existing.status === 'accepted') {
      return { ok: true, status: 'accepted' };
    }
    if (existing.requestedByUserId === user.id && accept) {
      throw new HttpError(403, 'forbidden', 'Waiting for the other caretaker to accept.');
    }
    if (!accept) {
      deleteFriendship(this.hubDb, user.id, otherUserId);
      return { ok: true, status: 'declined' };
    }
    acceptPendingFriendship(this.hubDb, user.id, otherUserId);
    await this.linkFriendsClearings(user.id, otherUserId);
    return { ok: true, status: 'accepted' };
  }

  removeFriend(user: UserRecord, otherUserId: number): void {
    this.markUserActive(user.id);
    const removed = deleteFriendship(this.hubDb, user.id, otherUserId);
    if (!removed) {
      throw new HttpError(404, 'friendship_not_found', 'Not connected with that caretaker.');
    }
  }
}
