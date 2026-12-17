import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  BENCH_POLICIES,
  BIOME_IDS,
  CLEARING_VISIBILITIES,
  NUDGE_KINDS,
  NUDGE_REQUEST_ID_PATTERN,
  OFFERING_IDS,
  PROVIDER_IDS,
  REACTION_KINDS,
  MAX_CREATION_OFFSET,
  MAX_WORLD_COORD,
  MAX_WORLD_Y,
  MIN_WORLD_Y,
  PLACE_IDS,
  MAX_WISH_MESSAGE,
  VISITOR_WISH_KINDS,
} from '../shared/catalog';
import { assertSameOrigin, registerAuthRoutes, resolveSessionUser } from './auth';
import { testProviderConnection } from './brain/providers';
import { injectCreationHeartbeat, objectCreationSpecSchema } from './atelier';
import { sketchSpecSchema, wakeResponseSchema } from './brain/schema';
import { ClearingManager } from './clearing-manager';
import { HttpError } from './errors';
import { collectHubsToSweep, sweepOnce } from './liveness';
import { FEDERATION_PROTOCOL } from './federation/protocol';
import type { UserRecord } from './hub-db';
import * as repo from './repo';
import type { Runtime } from './runtime';
import { clampWispCoord, spawnWisp } from './wisps';
import type { CreatureRecord } from '../shared/types';
import { APP_VERSION, CHANGELOG } from '../shared/changelog';

const noteSchema = z.object({
  name: z.string().trim().max(24).optional().nullable(),
  body: z.string().trim().min(1).max(280),
  sketch: sketchSpecSchema.nullable().optional(),
});

const offeringSchema = z.object({
  name: z.string().trim().max(24).optional().nullable(),
  item: z.enum(OFFERING_IDS),
  body: z.string().trim().max(140).optional().nullable(),
  dropX: z.number().min(-18).max(18).optional().nullable(),
  dropZ: z.number().min(-18).max(18).optional().nullable(),
  imageData: z
    .string()
    .max(240_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Must be a PNG, JPEG, or WebP image')
    .optional()
    .nullable(),
});

const wishSchema = z.object({
  kind: z.enum(VISITOR_WISH_KINDS),
  message: z.string().trim().max(MAX_WISH_MESSAGE).optional().nullable(),
  name: z.string().trim().max(32).optional().nullable(),
});

const nudgeSchema = z.object({
  kind: z.enum(NUDGE_KINDS),
  name: z.string().trim().max(24).optional().nullable(),
  requestId: z.string().regex(NUDGE_REQUEST_ID_PATTERN).optional().catch(undefined),
});

const reactionSchema = z.object({
  targetKind: z.enum(['artifact', 'journal', 'creation']),
  targetId: z.coerce.number().int().positive(),
  kind: z.enum(REACTION_KINDS),
});

const benchStartSchema = z.object({
  name: z.string().trim().max(24).optional().nullable(),
});

const benchMessageSchema = z.object({
  body: z.string().trim().min(1).max(240),
});

const introduceNeighborSchema = z.object({
  handle: z.string().trim().min(1).max(160),
});

const blockNeighborSchema = z.object({
  handle: z.string().trim().min(1).max(160),
  blocked: z.boolean(),
});

const socialPostcardSchema = z.object({
  handle: z.string().trim().min(1).max(160),
  message: z.string().trim().min(1).max(400),
  sketch: sketchSpecSchema.nullable().optional(),
});

const socialVisitSchema = z.object({
  handle: z.string().trim().min(1).max(160),
  greeting: z.string().trim().max(260).optional(),
});

const hatchSchema = z.object({
  slug: z.string().trim().min(3).max(30),
  biome: z.enum(BIOME_IDS).optional(),
  worldTz: z.string().trim().min(1).max(60).optional(),
  visibility: z.enum(CLEARING_VISIBILITIES).optional(),
  directoryListed: z.boolean().optional(),
  whisper: z.string().trim().max(180).optional(),
  inviteCode: z.string().trim().max(40).optional(),
  brainMode: z.enum(['live', 'mock']),
  provider: z.enum(PROVIDER_IDS).optional(),
  providerBaseUrl: z.string().trim().max(240).optional(),
  providerModel: z.string().trim().max(120).optional(),
  apiKey: z.string().trim().max(240).optional(),
  thinkingEffort: z.enum(['low', 'high', 'max']).optional(),
  maxCallsPerHour: z.coerce.number().int().min(1).max(60).optional(),
  maxCallsPerDay: z.coerce.number().int().min(1).max(500).optional(),
  maxTokensPerDay: z.coerce.number().int().min(10_000).max(10_000_000).optional(),
});

const settingsPatchSchema = z.object({
  visibility: z.enum(CLEARING_VISIBILITIES).optional(),
  biome: z.enum(BIOME_IDS).optional(),
  directoryListed: z.boolean().optional(),
  worldTz: z.string().trim().min(1).max(60).optional(),
  brainMode: z.enum(['live', 'mock']).optional(),
  provider: z.enum(PROVIDER_IDS).optional(),
  providerBaseUrl: z.string().trim().max(240).optional(),
  providerModel: z.string().trim().max(120).optional(),
  apiKey: z.string().trim().max(240).nullable().optional(),
  thinkingEffort: z.enum(['low', 'high', 'max']).optional(),
  maxCallsPerHour: z.coerce.number().int().min(1).max(60).optional(),
  maxCallsPerDay: z.coerce.number().int().min(1).max(500).optional(),
  maxTokensPerDay: z.coerce.number().int().min(10_000).max(10_000_000).optional(),
  benchTalkPolicy: z.enum(BENCH_POLICIES).optional(),
  paused: z.boolean().optional(),
  creationEditPolicy: z.enum(['default', 'everyone', 'owner_only']).optional(),
  creationEditors: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  meshDailyAllowance: z.coerce.number().int().min(0).max(200).optional(),
});

const providerTestSchema = z.object({
  provider: z.enum(PROVIDER_IDS),
  baseUrl: z.string().trim().max(240).optional(),
  model: z.string().trim().max(120).optional(),
  apiKey: z.string().trim().max(240).optional(),
});

const limitSchema = z.coerce.number().int().min(1).max(300).default(100);

const creationCreateSchema = z
  .object({
    prompt: z.string().trim().max(160).optional(),
    title: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).optional(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    name: z.string().trim().max(32).optional(),
    place: z.enum(PLACE_IDS).optional(),
    offsetX: z.number().min(-MAX_CREATION_OFFSET).max(MAX_CREATION_OFFSET).optional(),
    offsetY: z.number().min(MIN_WORLD_Y).max(MAX_WORLD_Y).optional(),
    offsetZ: z.number().min(-MAX_CREATION_OFFSET).max(MAX_CREATION_OFFSET).optional(),
    worldX: z.number().min(-MAX_WORLD_COORD).max(MAX_WORLD_COORD).optional(),
    worldY: z.number().min(MIN_WORLD_Y).max(MAX_WORLD_Y).optional(),
    worldZ: z.number().min(-MAX_WORLD_COORD).max(MAX_WORLD_COORD).optional(),
    spec: objectCreationSpecSchema.optional(),
    traits: z.unknown().optional(),
    parts: z.unknown().optional(),
    collider: z.unknown().optional(),
  })
  .refine((value) => (value.prompt?.length ?? 0) >= 2 || value.spec !== undefined, {
    message: 'prompt (at least 2 characters) or spec is required',
  });

const creationEditSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  anchor: z
    .object({
      place: z.enum(PLACE_IDS).optional(),
      offsetX: z.number().min(-MAX_WORLD_COORD).max(MAX_WORLD_COORD).optional(),
      offsetY: z.number().min(MIN_WORLD_Y).max(MAX_WORLD_Y).optional(),
      offsetZ: z.number().min(-MAX_WORLD_COORD).max(MAX_WORLD_COORD).optional(),
      freeCoords: z.boolean().optional(),
      yaw: z.number().finite().optional(),
    })
    .optional(),
  /** Facing in radians (normalized to (-PI, PI] on save). */
  yaw: z.number().finite().optional(),
  worldX: z.number().min(-MAX_WORLD_COORD).max(MAX_WORLD_COORD).optional(),
  worldY: z.number().min(MIN_WORLD_Y).max(MAX_WORLD_Y).optional(),
  worldZ: z.number().min(-MAX_WORLD_COORD).max(MAX_WORLD_COORD).optional(),
  spec: objectCreationSpecSchema.optional(),
  traits: z.unknown().optional(),
  parts: z.unknown().optional(),
  collider: z.unknown().optional(),
});

const creationInteractSchema = z.object({
  verb: z.string().trim().min(1).max(32),
  params: z.record(z.string(), z.unknown()).optional(),
  name: z.string().trim().max(32).optional(),
});

const createInviteSchema = z.object({
  clearingSlug: z.string().trim().max(30).optional().nullable(),
  message: z.string().trim().max(240).optional(),
  maxUses: z.coerce.number().int().min(1).max(25).optional(),
  expiresInDays: z.coerce.number().int().min(1).max(30).optional(),
});

const friendRequestSchema = z.object({
  identifier: z.string().trim().min(1).max(120),
});

const friendRespondSchema = z.object({
  accept: z.boolean(),
});

function sendRouteError(reply: FastifyReply, error: unknown): void {
  if (error instanceof HttpError) {
    if (error.retryAfterSeconds) reply.header('retry-after', String(error.retryAfterSeconds));
    reply.code(error.status).send({ error: { code: error.code, message: error.message } });
    return;
  }
  throw error;
}

function zodMessage(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length ? issue.path.join('.') : 'request'}: ${issue.message}`)
    .join('; ');
}

export async function buildApp(target: Runtime | ClearingManager) {
  const manager = target instanceof ClearingManager ? target : null;
  const config = target.config;
  const app = Fastify({
    logger: config.nodeEnv === 'test' ? false : { level: 'warn' },
    trustProxy: config.trustProxy,
    bodyLimit: 32 * 1024,
  });

  await app.register(fastifyWebsocket);

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'SAMEORIGIN');
    return payload;
  });

  const currentUser = (request: FastifyRequest): UserRecord | null => {
    if (!manager) return null;
    const user = resolveSessionUser(request, manager.hubDb);
    if (user) manager.markUserActive(user.id);
    return user;
  };

  const requireUser = (request: FastifyRequest): UserRecord => {
    const user = currentUser(request);
    if (!user) throw new HttpError(401, 'unauthorized', 'Please sign in first.');
    return user;
  };

  const resolveClearing = (
    slug: string | undefined,
    user: UserRecord | null,
  ): { runtime: Runtime; isOwner: boolean } => {
    if (!manager) {
      if (slug) throw new HttpError(404, 'not_found', 'No such clearing.');
      return { runtime: target as Runtime, isOwner: false };
    }
    const managed = slug ? manager.getClearing(slug) : manager.getFlagshipOrNull();
    if (!managed) {
      if (!slug && manager.needsFlagshipOnboarding()) {
        throw new HttpError(404, 'needs_onboarding', 'No flagship clearing has been hatched yet.');
      }
      throw new HttpError(404, 'not_found', 'No such clearing.');
    }
    if (!manager.canViewClearing(managed, user)) {
      throw new HttpError(403, 'private_clearing', 'This clearing is private.');
    }
    return {
      runtime: managed.runtime,
      isOwner: manager.isOwner(managed.record, user),
    };
  };

  const flagshipRuntime = (): Runtime | null =>
    manager ? (manager.getFlagshipOrNull()?.runtime ?? null) : (target as Runtime);

  app.get('/api/health', async () => {
    const rt = flagshipRuntime();
    if (!rt) {
      return {
        ok: true,
        version: APP_VERSION,
        deploymentMode: config.deploymentMode,
        status: 'onboarding',
        needsOnboarding: true,
        brain: config.brainMode,
        model: config.deepseekModel,
        eyes: { enabled: config.eyesEnabled, sidecar: Boolean(config.eyesServiceUrl) },
      };
    }
    return {
      ok: true,
      version: APP_VERSION,
      deploymentMode: config.deploymentMode,
      status: rt.getStatus(),
      needsOnboarding: false,
      brain: rt.brain.mode,
      model: rt.brain.model,
      eyes: { enabled: config.eyesEnabled, sidecar: Boolean(config.eyesServiceUrl) },
    };
  });

  // Public release notes; the client bundles the same data, this is for other readers.
  app.get('/api/whats-new', async () => ({ version: APP_VERSION, entries: CHANGELOG }));

  // Operator/agent control surface. Off unless DEV_API_ENABLED=1. Acts on the flagship clearing.
  if (config.devApiEnabled) {
    const devRuntime = (): Runtime => {
      const rt = flagshipRuntime();
      if (!rt) throw new HttpError(404, 'not_found', 'No flagship clearing yet.');
      return rt;
    };

    app.get('/api/dev/state', async () => devRuntime().devState());

    app.post('/api/dev/wake', async () => {
      const triggered = devRuntime().devTriggerWake();
      return { ok: true, triggered };
    });

    app.post('/api/dev/pause', async (request) => {
      const parsed = z.object({ paused: z.boolean() }).safeParse(request.body);
      if (!parsed.success) {
        return { ok: false, error: 'paused boolean required' };
      }
      devRuntime().setPaused(parsed.data.paused);
      return { ok: true, paused: parsed.data.paused };
    });

    app.post('/api/dev/gaze', async () => {
      await devRuntime().devCaptureGaze();
      return { ok: true };
    });

    app.post('/api/dev/inject-wake', { bodyLimit: 64 * 1024 }, async (request, reply) => {
      const parsed = wakeResponseSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'invalid_wake', message: zodMessage(parsed.error) },
        });
      }
      try {
        const result = devRuntime().devInjectWake(
          parsed.data as unknown as Parameters<Runtime['devInjectWake']>[0],
        );
        return reply.code(201).send({ ok: true, ...result });
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });
  }

  if (manager) {
    const requestOrigin = (request: FastifyRequest): string => {
      const configured = manager.getPublicOrigin();
      if (configured) return configured;
      const host = request.headers.host;
      return host ? `${request.protocol}://${host}` : '';
    };

    registerAuthRoutes(app, {
      hubDb: manager.hubDb,
      config,
      listOwnedClearings: (userId) => manager.listOwnedClearings(userId),
      onUserSeen: (userId) => manager.markUserActive(userId),
    });

    app.get('/api/meadow', async (_request, reply) => {
      reply.header('cache-control', 'no-store');
      return {
        deploymentMode: config.deploymentMode,
        needsOnboarding: manager.needsFlagshipOnboarding(),
        clearings: manager.listPublicClearings(),
      };
    });

    app.post('/api/providers/test', async (request, reply) => {
      assertSameOrigin(request, config);
      requireUser(request);
      const parsed = providerTestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_provider', message: zodMessage(parsed.error) } });
      }
      return testProviderConnection(parsed.data, config.allowPrivateLlmUrls);
    });

    app.post('/api/clearings', async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      const parsed = hatchSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_hatch', message: zodMessage(parsed.error) } });
      }
      try {
        const summary = await manager.hatchClearing(user, parsed.data);
        return reply.code(201).send(summary);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get<{ Params: { slug: string } }>('/api/clearings/:slug/settings', async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const user = requireUser(request);
      try {
        return manager.getSettings(request.params.slug, user);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.patch<{ Params: { slug: string } }>('/api/clearings/:slug/settings', async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      const parsed = settingsPatchSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_settings', message: zodMessage(parsed.error) } });
      }
      try {
        return await manager.updateClearingSettings(request.params.slug, user, parsed.data);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.delete<{ Params: { slug: string } }>('/api/clearings/:slug', async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      try {
        manager.deleteClearing(request.params.slug, user);
        return { ok: true };
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get<{ Params: { code: string } }>('/api/invites/:code', async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        return manager.getInvitePreview(request.params.code);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post('/api/invites', async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      const parsed = createInviteSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_invite', message: zodMessage(parsed.error) } });
      }
      try {
        const invite = manager.createFriendInvite(user, parsed.data, requestOrigin(request));
        return reply.code(201).send(invite);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.delete<{ Params: { id: string } }>('/api/invites/:id', async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      const id = Number(request.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(404).send({ error: { code: 'invite_not_found', message: 'No such invite.' } });
      }
      try {
        manager.revokeFriendInvite(user, id);
        return { ok: true };
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post<{ Params: { code: string } }>('/api/invites/:code/accept', async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      try {
        return await manager.redeemFriendInvite(request.params.code, user);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get('/api/friends', async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const user = requireUser(request);
      return manager.listFriendsOverview(user, requestOrigin(request));
    });

    app.post('/api/friends/request', async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      const parsed = friendRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_friend_request', message: zodMessage(parsed.error) } });
      }
      try {
        const entry = await manager.sendFriendRequest(user, parsed.data.identifier);
        return reply.code(201).send(entry);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post<{ Params: { userId: string } }>('/api/friends/:userId/respond', async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      const otherId = Number(request.params.userId);
      if (!Number.isInteger(otherId) || otherId <= 0) {
        return reply.code(404).send({ error: { code: 'request_not_found', message: 'Invalid user ID.' } });
      }
      const parsed = friendRespondSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_friend_response', message: zodMessage(parsed.error) } });
      }
      try {
        return await manager.respondFriendRequest(user, otherId, parsed.data.accept);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.delete<{ Params: { userId: string } }>('/api/friends/:userId', async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      const otherId = Number(request.params.userId);
      if (!Number.isInteger(otherId) || otherId <= 0) {
        return reply.code(404).send({ error: { code: 'friendship_not_found', message: 'Invalid user ID.' } });
      }
      try {
        manager.removeFriend(user, otherId);
        return { ok: true };
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });
  } else {
    app.get('/api/auth/me', async () => ({ user: null, clearings: [] }));
    app.get('/api/meadow', async () => ({ deploymentMode: config.deploymentMode, clearings: [] }));
  }

  const clientRoot = path.resolve(process.cwd(), config.clientDist);
  const indexHtmlPath = path.join(clientRoot, 'index.html');

  // Shared clearing-scoped world routes (mounted at /api/* for flagship and /api/clearings/:slug/* for hosted clearings).
  const registerWorldRoutes = (prefix: string) => {
    const slugOf = (request: FastifyRequest): string | undefined =>
      (request.params as { slug?: string } | undefined)?.slug;

    // The picture shown when someone shares this clearing's link (iMessage, Slack, etc.):
    // the newest wide screenshot from the creature's eyes, or a stock view of the clearing.
    app.get(`${prefix}/preview.jpg`, async (request, reply) => {
      let image: Buffer | null = null;
      try {
        const { runtime } = resolveClearing(slugOf(request), null);
        const frame = repo.listGazeRecords(runtime.db, 12).find((record) => record.angle === 'wide');
        if (frame) {
          const root = path.resolve(runtime.config.dataDir);
          const absolute = path.resolve(root, frame.filePath);
          if (absolute.startsWith(root + path.sep) && existsSync(absolute)) image = readFileSync(absolute);
        }
      } catch {
        // Private or unknown clearings share the stock picture.
      }
      const fallback = path.join(clientRoot, 'og-default.jpg');
      if (!image && existsSync(fallback)) image = readFileSync(fallback);
      if (!image) return reply.code(404).send({ error: { code: 'not_found', message: 'No preview yet.' } });
      reply.header('cache-control', 'public, max-age=600');
      return reply.type('image/jpeg').send(image);
    });

    app.get(`${prefix}/world`, async (request, reply) => {
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        reply.header('cache-control', 'no-store');
        return runtime.getSnapshot({ isOwner, actorKey, actorName: user?.username });
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/library`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        reply.header('cache-control', 'no-store');
        return runtime.getLibrary();
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/journal`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const parsed = limitSchema.safeParse((request.query as Record<string, unknown>).limit ?? 100);
        return repo.listJournal(runtime.db, parsed.success ? parsed.data : 100);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/artifacts`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const parsed = limitSchema.safeParse((request.query as Record<string, unknown>).limit ?? 100);
        return repo.listArtifacts(runtime.db, parsed.success ? parsed.data : 100);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/projects`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        return repo.listProjects(runtime.db, 100);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/proposals/:id/file`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const id = Number((request.params as { id: string }).id);
        if (!Number.isInteger(id) || id <= 0) return reply.code(404).type('text/plain').send('No such proposal.');
        const proposal = repo.getProposalRecord(runtime.db, id);
        if (!proposal || !proposal.proposedContent) return reply.code(404).type('text/plain').send('No proposed file yet.');
        const fileName = path.basename(proposal.filePath || `proposal-${id}.txt`).replace(/["\\\r\n]/g, '_');
        reply.header('content-disposition', `attachment; filename="${fileName}"`);
        reply.header('cache-control', 'no-store');
        return reply.type('text/plain; charset=utf-8').send(proposal.proposedContent);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/gaze/:id/image`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const id = Number((request.params as { id: string }).id);
        if (!Number.isInteger(id) || id <= 0) {
          return reply.code(404).send({ error: { code: 'not_found', message: 'No such gaze.' } });
        }
        const record = repo.getGazeRecord(runtime.db, id);
        if (!record) return reply.code(404).send({ error: { code: 'not_found', message: 'No such gaze.' } });
        const root = path.resolve(runtime.config.dataDir);
        const absolute = path.resolve(root, record.filePath);
        if (!absolute.startsWith(root + path.sep)) {
          return reply.code(404).send({ error: { code: 'not_found', message: 'No such gaze.' } });
        }
        try {
          const image = readFileSync(absolute);
          reply.header('cache-control', 'public, max-age=300');
          return reply.type('image/jpeg').send(image);
        } catch {
          return reply.code(404).send({ error: { code: 'not_found', message: 'That gaze image is gone.' } });
        }
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/creations`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        return repo.listPublicCreations(runtime.db, 100).map((c) => ({
          ...c,
          renderUrl: c.renderUrl && runtime.apiBase !== '/api' ? `${runtime.apiBase}${c.renderUrl.slice(4)}` : c.renderUrl,
          meshUrl: c.meshUrl && runtime.apiBase !== '/api' ? `${runtime.apiBase}${c.meshUrl.slice(4)}` : c.meshUrl,
        }));
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/creations/:id`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const id = Number((request.params as { id: string }).id);
        if (!Number.isInteger(id) || id <= 0) {
          return reply.code(404).send({ error: { code: 'not_found', message: 'No such creation.' } });
        }
        const record = repo.getCreationRecord(runtime.db, id);
        if (!record || record.status !== 'active') {
          return reply.code(404).send({ error: { code: 'not_found', message: 'No such creation.' } });
        }
        const pub = repo.toPublicCreation(record);
        if (pub.renderUrl && runtime.apiBase !== '/api') {
          pub.renderUrl = `${runtime.apiBase}${pub.renderUrl.slice(4)}`;
        }
        if (pub.meshUrl && runtime.apiBase !== '/api') {
          pub.meshUrl = `${runtime.apiBase}${pub.meshUrl.slice(4)}`;
        }
        return pub;
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/creations`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = creationCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_creation', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const actorName = parsed.data.name ?? user?.displayName ?? 'a visitor';
        const result = runtime.createCreation(
          {
            prompt: parsed.data.prompt ?? '',
            title: parsed.data.title,
            description: parsed.data.description,
            accent: parsed.data.accent,
            place: parsed.data.place,
            offsetX: parsed.data.offsetX,
            offsetY: parsed.data.offsetY,
            offsetZ: parsed.data.offsetZ,
            worldX: parsed.data.worldX,
            worldY: parsed.data.worldY,
            worldZ: parsed.data.worldZ,
            spec: parsed.data.spec,
            traits: parsed.data.traits,
            parts: parsed.data.parts,
            collider: parsed.data.collider,
            source: 'visitor',
          },
          { actorKey, actorName, source: 'visitor', isOwner },
        );
        return reply.code(201).send({ ...result.creation, x: result.x, z: result.z });
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/creations/:id/remix`, async (request, reply) => {
      assertSameOrigin(request, config);
      const id = Number((request.params as { id: string }).id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'No such creation.' } });
      }
      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as { title?: unknown; prompt?: unknown };
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const actorName = user?.displayName ?? 'a visitor';
        const result = runtime.remixCreation(
          id,
          { actorKey, actorName, source: 'visitor', isOwner },
          {
            title: typeof body.title === 'string' ? body.title : undefined,
            prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
          },
        );
        return reply.code(201).send({ ...result.creation, x: result.x, z: result.z });
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.patch(`${prefix}/creations/:id`, async (request, reply) => {
      assertSameOrigin(request, config);
      const id = Number((request.params as { id: string }).id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'No such creation.' } });
      }
      const parsed = creationEditSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_edit', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const actorName = user?.displayName ?? 'a visitor';
        const updated = runtime.editCreation(
          id,
          {
            title: parsed.data.title,
            description: parsed.data.description,
            accent: parsed.data.accent,
            anchor: parsed.data.anchor,
            worldX: parsed.data.worldX,
            worldY: parsed.data.worldY,
            worldZ: parsed.data.worldZ,
            yaw: parsed.data.yaw,
            spec: parsed.data.spec,
            traits: parsed.data.traits,
            parts: parsed.data.parts,
            collider: parsed.data.collider,
          },
          { actorKey, actorName, source: 'visitor', isOwner },
        );
        return { ...updated, canEdit: true };
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.delete(`${prefix}/creations/:id`, async (request, reply) => {
      assertSameOrigin(request, config);
      const id = Number((request.params as { id: string }).id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'No such creation.' } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const actorName = user?.displayName ?? 'a visitor';
        return runtime.deleteCreation(id, { actorKey, actorName, source: 'visitor', isOwner });
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/creations/:id/interact`, async (request, reply) => {
      assertSameOrigin(request, config);
      const id = Number((request.params as { id: string }).id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'No such creation.' } });
      }
      const parsed = creationInteractSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_interaction', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const actorName = parsed.data.name ?? user?.displayName ?? 'a visitor';
        return runtime.interactCreation(id, {
          verb: parsed.data.verb,
          params: parsed.data.params,
          actorKey,
          actorName,
          nowMs: Date.now(),
        });
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/creations/:id/render`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const id = Number((request.params as { id: string }).id);
        if (!Number.isInteger(id) || id <= 0) {
          return reply.code(404).type('text/plain').send('No such creation.');
        }
        const record = repo.getCreationRecord(runtime.db, id);
        if (!record || record.status !== 'active' || record.kind !== 'web') {
          return reply.code(404).type('text/plain').send('No such creation.');
        }
        reply.header('content-type', 'text/html; charset=utf-8');
        reply.header('cache-control', 'no-store');
        reply.header(
          'content-security-policy',
          "sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
        );
        return injectCreationHeartbeat(record.data);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/creations/:id/mesh`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const id = Number((request.params as { id: string }).id);
        if (!Number.isInteger(id) || id <= 0) {
          return reply.code(404).type('text/plain').send('No such creation.');
        }
        const record = repo.getCreationRecord(runtime.db, id);
        if (!record || record.status !== 'active' || record.kind !== 'mesh') {
          return reply.code(404).type('text/plain').send('No such creation.');
        }
        const bytes = Buffer.from(record.data.replace(/\s/g, ''), 'base64');
        reply.header('content-type', 'model/gltf-binary');
        reply.header('content-length', String(bytes.length));
        reply.header('etag', `"${record.id}-v${record.version}"`);
        reply.header('cache-control', 'private, max-age=3600');
        return bytes;
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/creations/:id/report`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const id = Number((request.params as { id: string }).id);
        if (!Number.isInteger(id) || id <= 0) {
          return reply.code(404).send({ error: { code: 'not_found', message: 'No such creation.' } });
        }
        const body = (request.body && typeof request.body === 'object' ? request.body : {}) as { message?: unknown };
        const message = typeof body.message === 'string' ? body.message : 'script error';
        return runtime.reportCreationProblem(id, message, request.ip);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/notes`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const parsed = limitSchema.safeParse((request.query as Record<string, unknown>).limit ?? 300);
        return repo.listNotes(runtime.db, parsed.success ? parsed.data : 300);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/offerings`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const parsed = limitSchema.safeParse((request.query as Record<string, unknown>).limit ?? 300);
        return repo.listOfferings(runtime.db, parsed.success ? parsed.data : 300);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/artifacts/:id/image.svg`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const id = Number((request.params as { id: string }).id);
        if (!Number.isInteger(id) || id <= 0) {
          return reply.code(404).send({ error: { code: 'not_found', message: 'No such painting.' } });
        }
        const svg = runtime.getArtifactSvg(id);
        if (!svg) return reply.code(404).send({ error: { code: 'not_found', message: 'No such painting.' } });
        reply.header('content-type', 'image/svg+xml; charset=utf-8');
        reply.header('cache-control', 'public, max-age=31536000, immutable');
        return svg;
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/notes`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = noteSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_note', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const note = runtime.createNote(
          {
            name: parsed.data.name ?? user?.displayName ?? undefined,
            body: parsed.data.body,
            sketch: parsed.data.sketch ?? undefined,
          },
          request.ip,
          new Date(),
          { key: actorKey, isCaretaker: isOwner },
        );
        return reply.code(201).send(note);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/requests`, async (request, reply) => {
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        return repo.listVisitorRequests(runtime.db);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/requests`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = wishSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_wish', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const wish = runtime.createWish(
          {
            kind: parsed.data.kind,
            message: parsed.data.message ?? undefined,
            name: parsed.data.name || user?.displayName || undefined,
          },
          request.ip,
          new Date(),
          { key: actorKey, isCaretaker: isOwner },
        );
        return reply.code(201).send(wish);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.get(`${prefix}/offerings/:id/image`, async (request, reply) => {
      const id = Number((request.params as { id?: string }).id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(400).send({ error: { code: 'invalid_id', message: 'Invalid offering id.' } });
      }
      try {
        const { runtime } = resolveClearing(slugOf(request), currentUser(request));
        const dataUrl = repo.getOfferingImage(runtime.db, id);
        if (!dataUrl) return reply.code(404).send({ error: { code: 'not_found', message: 'Photo not found.' } });
        const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
        if (!match) return reply.code(404).send({ error: { code: 'not_found', message: 'Photo not found.' } });
        const buf = Buffer.from(match[2], 'base64');
        return reply
          .header('content-type', match[1])
          .header('cache-control', 'public, max-age=31536000, immutable')
          .send(buf);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/offerings`, { bodyLimit: 320 * 1024 }, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = offeringSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_offering', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const offering = runtime.createOffering(
          {
            name: parsed.data.name ?? user?.displayName ?? undefined,
            item: parsed.data.item,
            body: parsed.data.body ?? undefined,
            dropX: parsed.data.dropX ?? undefined,
            dropZ: parsed.data.dropZ ?? undefined,
            imageData: parsed.data.imageData ?? undefined,
          },
          request.ip,
          new Date(),
          { key: actorKey, isCaretaker: isOwner },
        );
        return reply.code(201).send(offering);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/spawn-object`, async (request, reply) => {
      assertSameOrigin(request, config);
      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as {
        prompt?: string;
        name?: string;
        place?: string;
        offsetX?: unknown;
        offsetZ?: unknown;
      };
      try {
        const user = currentUser(request);
        const { runtime } = resolveClearing(slugOf(request), user);
        const created = runtime.spawnPromptObject(
          {
            prompt: typeof body.prompt === 'string' ? body.prompt : '',
            name: typeof body.name === 'string' ? body.name : user?.displayName,
            place: typeof body.place === 'string' ? (body.place as import('../shared/catalog').PlaceId) : undefined,
            offsetX: typeof body.offsetX === 'number' ? body.offsetX : undefined,
            offsetZ: typeof body.offsetZ === 'number' ? body.offsetZ : undefined,
          },
          request.ip,
        );
        return reply.code(201).send(created);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/pond-lanterns`, async (request, reply) => {
      assertSameOrigin(request, config);
      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as {
        name?: string;
        color?: string;
        message?: string;
      };
      try {
        const user = currentUser(request);
        const { runtime } = resolveClearing(slugOf(request), user);
        const lantern = runtime.launchPondLantern(
          {
            name: typeof body.name === 'string' ? body.name : user?.displayName,
            color: typeof body.color === 'string' ? body.color : undefined,
            message: typeof body.message === 'string' ? body.message : undefined,
          },
          request.ip,
        );
        return reply.code(201).send(lantern);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/nudges`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = nudgeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_nudge', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const nudge = runtime.sendNudge({
          kind: parsed.data.kind,
          visitorName: parsed.data.name ?? user?.displayName ?? null,
          actorKey,
          requestId: parsed.data.requestId,
        });
        return reply.code(201).send(nudge);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/reactions`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = reactionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_reaction', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        return runtime.toggleReaction({
          targetKind: parsed.data.targetKind,
          targetId: parsed.data.targetId,
          kind: parsed.data.kind,
          actorKey,
        });
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/bench/start`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = benchStartSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_bench', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        const session = runtime.startBenchSession({
          actorKey,
          visitorName: parsed.data.name ?? user?.displayName ?? null,
          isCaretaker: isOwner,
        });
        return reply.code(201).send(session);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/bench/:id/message`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = benchMessageSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_bench_message', message: zodMessage(parsed.error) } });
      }
      const id = Number((request.params as { id: string }).id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'No such bench visit.' } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        return await runtime.sendBenchMessage({
          sessionId: id,
          actorKey,
          isCaretaker: isOwner,
          body: parsed.data.body,
        });
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/bench/:id/end`, async (request, reply) => {
      assertSameOrigin(request, config);
      const id = Number((request.params as { id: string }).id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'No such bench visit.' } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        const actorKey = user ? `user:${user.id}` : `ip:${runtime.hashActorIp(request.ip)}`;
        return runtime.endBenchSession(id, actorKey, isOwner);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    const requireSocialManager = () => {
      if (!manager) {
        throw new HttpError(501, 'social_unavailable', 'Neighbor features require multi-clearing mode.');
      }
      return manager;
    };

    app.post(`${prefix}/neighbors/introduce`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = introduceNeighborSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_neighbor', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        if (!isOwner) throw new HttpError(403, 'forbidden', 'Only this clearing’s caretaker can introduce neighbors.');
        return await requireSocialManager().social.introduceNeighbor(runtime.slug, parsed.data.handle, user?.displayName ?? 'caretaker');
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/neighbors/block`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = blockNeighborSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_neighbor', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        if (!isOwner) throw new HttpError(403, 'forbidden', 'Only this clearing’s caretaker can manage neighbor privacy.');
        return requireSocialManager().social.setBlocked(runtime.slug, parsed.data.handle, parsed.data.blocked);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/social/postcard`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = socialPostcardSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_postcard', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        if (!isOwner) throw new HttpError(403, 'forbidden', 'Only this clearing’s caretaker can send neighbor postcards.');
        const card = await requireSocialManager().social.sendPostcard(
          runtime.slug,
          parsed.data.handle,
          parsed.data.message,
          parsed.data.sketch ?? null,
          'caretaker',
        );
        return reply.code(201).send(card);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post(`${prefix}/social/visit`, async (request, reply) => {
      assertSameOrigin(request, config);
      const parsed = socialVisitSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'invalid_visit', message: zodMessage(parsed.error) } });
      }
      try {
        const user = currentUser(request);
        const { runtime, isOwner } = resolveClearing(slugOf(request), user);
        if (!isOwner) throw new HttpError(403, 'forbidden', 'Only this clearing’s caretaker can send their creature visiting.');
        return await requireSocialManager().social.initiateVisit(
          runtime.slug,
          parsed.data.handle,
          parsed.data.greeting,
        );
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });
  };

  registerWorldRoutes('/api');
  registerWorldRoutes('/api/clearings/:slug');

  const wsConnectionsByIp = new Map<string, number>();
  const MAX_WS_PER_IP = 8;
  const wsPingTimer = setInterval(() => {
    if (manager) {
      sweepOnce(collectHubsToSweep(manager));
    } else {
      const rt = flagshipRuntime();
      if (rt) sweepOnce([rt]);
    }
  }, 30_000);
  app.addHook('onClose', async () => {
    clearInterval(wsPingTimer);
    manager?.relayServer?.closeAll();
  });

  if (manager && config.federationEnabled) {
    app.get('/.well-known/poppop.json', async () => {
      const clearings = manager
        .listPublicClearings()
        .filter((c) => !c.remote)
        .map((c) => manager.getLocalActorCard(c.slug))
        .filter(Boolean);
      return {
        protocol: FEDERATION_PROTOCOL,
        siteName: config.siteName,
        publicUrl: manager.getPublicOrigin(),
        relaySupported: Boolean(manager.relayServer),
        actors: clearings,
      };
    });

    app.get<{ Params: { slug: string } }>('/api/federation/actors/:slug', async (request, reply) => {
      const slug = request.params.slug.toLowerCase();
      const managed = manager.getClearing(slug);
      if (!managed || managed.record.visibility === 'private') {
        return reply.code(404).send({ error: { code: 'not_found', message: 'No such public clearing.' } });
      }
      const card = manager.getLocalActorCard(slug);
      if (!card) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'Creature has not hatched yet.' } });
      }
      return card;
    });

    app.post('/api/federation/inbox', { config: { rawBody: false }, bodyLimit: 128 * 1024 }, async (request, reply) => {
      try {
        return await manager.handleFederatedEnvelope(request.body, request.ip);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    if (manager.relayServer) {
      app.get('/api/federation/relay', { websocket: true }, (socket) => {
        manager.relayServer!.handleConnection(socket);
      });
    }
  }

  if (manager) {
    app.get<{ Params: { slug: string } }>('/api/clearings/:slug/export', async (request, reply) => {
      const user = requireUser(request);
      try {
        const bundle = manager.exportClearing(request.params.slug, user);
        reply.header('cache-control', 'no-store');
        reply.header('content-disposition', `attachment; filename="${bundle.slug}.poppop.json"`);
        return bundle;
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    app.post('/api/clearings/import', { bodyLimit: 16 * 1024 * 1024 }, async (request, reply) => {
      assertSameOrigin(request, config);
      const user = requireUser(request);
      const body = (request.body ?? {}) as {
        bundle?: import('../shared/types').ClearingExportBundle;
        slug?: string;
      };
      const bundle = body.bundle ?? (body as unknown as import('../shared/types').ClearingExportBundle);
      try {
        const summary = manager.importClearing(user, bundle, body.slug);
        return reply.code(201).send(summary);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });
  }

  const handleWs = (socket: import('ws').WebSocket, request: FastifyRequest, slug?: string) => {
    const wsUser = currentUser(request);
    let resolved: { runtime: Runtime; isOwner: boolean };
    try {
      resolved = resolveClearing(slug, wsUser);
    } catch {
      try {
        socket.close(1008, 'Clearing unavailable');
      } catch {
        // ignore
      }
      return;
    }

    const { runtime, isOwner } = resolved;
    const query = (request.query ?? {}) as Record<string, unknown>;
    const silent = query.gaze === '1' || query.gaze === 'true';
    const ip = request.ip || 'unknown';
    const activeForIp = wsConnectionsByIp.get(ip) ?? 0;
    if (activeForIp >= MAX_WS_PER_IP) {
      try {
        socket.close(1008, 'Too many connections');
      } catch {
        // ignore
      }
      return;
    }
    wsConnectionsByIp.set(ip, activeForIp + 1);
    if (manager && wsUser && !silent) manager.attachUserSocket(wsUser.id);
    runtime.hub.add(socket, { silent });
    const wispId = Math.random().toString(36).slice(2, 10);
    // Fixed for the socket's lifetime; anonymous visitors get a friendly name derived from the id.
    const selfWisp = spawnWisp({ id: wispId, displayName: wsUser?.displayName });
    const { name: wispName, color: wispColor } = selfWisp;
    let lastWispBroadcast = 0;
    try {
      const actorKey = wsUser ? `user:${wsUser.id}` : `ip:${runtime.hashActorIp(ip)}`;
      socket.send(JSON.stringify({ type: 'snapshot', data: runtime.getSnapshot({ isOwner, actorKey, actorName: wsUser?.username }) }));
      if (silent) {
        const existingWisps = runtime.hub.getWisps();
        if (existingWisps.length > 0) {
          socket.send(JSON.stringify({ type: 'visitors', data: existingWisps }));
        }
      } else {
        socket.send(JSON.stringify({ type: 'wisp_self', data: selfWisp }));
      }
    } catch {
      // ignore immediate disconnects
    }
    if (!silent) {
      // Present from the first moment, not just after the first wisp_move.
      runtime.hub.setWisp(socket, selfWisp);
      lastWispBroadcast = Date.now();
      runtime.hub.broadcast({ type: 'visitors', data: runtime.hub.getWisps() });
    }
    if (!silent) runtime.broadcastPresence();

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      const nextCount = (wsConnectionsByIp.get(ip) ?? 1) - 1;
      if (nextCount <= 0) wsConnectionsByIp.delete(ip);
      else wsConnectionsByIp.set(ip, nextCount);
      if (manager && wsUser && !silent) manager.detachUserSocket(wsUser.id);
      runtime.hub.remove(socket);
      if (!silent) runtime.broadcastPresence();
    };
    socket.on('pong', () => {
      runtime.hub.markAlive(socket);
      if (manager && wsUser && !silent) manager.markUserActive(wsUser.id);
    });
    socket.on('close', cleanup);
    socket.on('error', cleanup);
    socket.on('message', (raw) => {
      runtime.hub.markAlive(socket);
      if (manager && wsUser && !silent) manager.markUserActive(wsUser.id);
      try {
        const parsed = JSON.parse(raw.toString()) as { type?: string; x?: number; z?: number; yaw?: number };
        if (parsed.type === 'ping') socket.send(JSON.stringify({ type: 'pong' }));
        else if (parsed.type === 'wisp_move' && !silent && typeof parsed.x === 'number' && typeof parsed.z === 'number') {
          if (!Number.isFinite(parsed.x) || !Number.isFinite(parsed.z)) return;
          const x = clampWispCoord(parsed.x);
          const z = clampWispCoord(parsed.z);
          const yaw = typeof parsed.yaw === 'number' && Number.isFinite(parsed.yaw) ? parsed.yaw : 0;
          runtime.hub.setWisp(socket, { id: wispId, name: wispName, color: wispColor, x, z, yaw });
          const nowMs = Date.now();
          if (nowMs - lastWispBroadcast >= 120) {
            lastWispBroadcast = nowMs;
            runtime.hub.broadcast({ type: 'visitors', data: runtime.hub.getWisps() });
          }
        } else if (parsed.type === 'wisp_wave' && !silent) {
          const cur = runtime.hub.getWisps().find((w) => w.id === wispId);
          runtime.hub.broadcast({
            type: 'visitor_wave',
            data: { id: wispId, name: wispName, x: cur?.x ?? selfWisp.x, z: cur?.z ?? selfWisp.z },
          });
        }
      } catch {
        // ignore malformed client messages
      }
    });
  };

  app.get('/ws', { websocket: true }, (socket, request) => handleWs(socket, request));
  app.get<{ Params: { slug: string } }>('/ws/:slug', { websocket: true }, (socket, request) =>
    handleWs(socket, request, request.params.slug),
  );

  if (existsSync(indexHtmlPath)) {
    await app.register(fastifyStatic, {
      root: clientRoot,
      prefix: '/',
      // Pages go through the not-found handler so they get link-preview tags.
      index: false,
      cacheControl: false,
      setHeaders: (reply, filePath) => {
        // HTML must revalidate; Vite fingerprints everything under /assets/, so those never change; other root files are only renamed rarely.
        const rel = path.relative(clientRoot, filePath).split(path.sep);
        const cacheControl = rel[rel.length - 1].endsWith('.html')
          ? 'no-cache'
          : rel[0] === 'assets'
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=86400';
        reply.header('cache-control', cacheControl);
      },
    });
  }

  /** The app's HTML with title and Open Graph tags for the clearing in the URL, so shared links show a card. */
  const pageHtml = (request: FastifyRequest): string => {
    const html = readFileSync(indexHtmlPath, 'utf8');
    const slug = /^\/c\/([a-z0-9-]+)/i.exec(request.url)?.[1]?.toLowerCase();
    const origin = (config.publicUrl || `${request.protocol}://${request.host}`).replace(/\/$/, '');
    let creature: CreatureRecord | null = null;
    let thought: string | null = null;
    try {
      const { runtime } = resolveClearing(slug, null);
      creature = repo.getCreature(runtime.db);
      const snapshotThought = creature ? repo.listThoughts(runtime.db, 1)[0] : undefined;
      thought = snapshotThought?.body ?? null;
    } catch {
      // Private, unknown, or not yet hatched: share the generic card.
    }
    const siteName = config.siteName;
    const title = creature ? `${creature.name} the ${creature.species} · ${siteName}` : siteName;
    const description = creature
      ? `${thought ? `“${thought.slice(0, 140)}” ` : ''}${creature.name} lives in a tiny world of its own. Come watch it think, leave a note, or set a gift on the stone.`
      : 'A small, always-on world where an AI creature lives a life of its own. Watch it think, leave a note, set an offering on the stone.';
    const pageUrl = `${origin}${slug ? `/c/${slug}` : '/'}`;
    const imageUrl = `${origin}${slug && creature ? `/api/clearings/${slug}` : '/api'}/preview.jpg`;
    const esc = (value: string) =>
      value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const tags = [
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="${esc(siteName)}" />`,
      `<meta property="og:title" content="${esc(title)}" />`,
      `<meta property="og:description" content="${esc(description)}" />`,
      `<meta property="og:url" content="${esc(pageUrl)}" />`,
      `<meta property="og:image" content="${esc(imageUrl)}" />`,
      `<meta property="og:image:alt" content="${esc(creature ? `${creature.name}'s clearing` : 'A small low-poly clearing')}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:image" content="${esc(imageUrl)}" />`,
      `<link rel="apple-touch-icon" href="/apple-touch-icon.png" />`,
    ].join('\n    ');
    return html
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
      .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${esc(description)}$2`)
      .replace('</head>', `    ${tags}\n  </head>`);
  };

  if (existsSync(indexHtmlPath)) {
    // The static plugin answers directory requests itself, so the home page needs its own route.
    app.get('/', async (request, reply) => {
      reply.header('cache-control', 'no-cache');
      return reply.type('text/html; charset=utf-8').send(pageHtml(request));
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api') || request.url.startsWith('/ws')) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'No such thing here.' } });
    }
    if (request.method === 'GET' && existsSync(indexHtmlPath)) {
      reply.header('cache-control', 'no-cache');
      return reply.type('text/html; charset=utf-8').send(pageHtml(request));
    }
    return reply.code(404).type('text/plain').send('Not found');
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      if (error.retryAfterSeconds) reply.header('retry-after', String(error.retryAfterSeconds));
      return reply.code(error.status).send({ error: { code: error.code, message: error.message } });
    }
    const statusCode = typeof (error as { statusCode?: unknown }).statusCode === 'number'
      ? ((error as { statusCode: number }).statusCode)
      : 500;
    if (statusCode >= 500) request.log.error(error);
    return reply.code(statusCode).send({
      error: {
        code: statusCode >= 500 ? 'server_error' : 'bad_request',
        message: statusCode >= 500 ? 'Something went wrong in the clearing.' : 'That request could not be understood.',
      },
    });
  });

  return app;
}
