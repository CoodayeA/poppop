import Fastify, { type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Runtime } from './runtime';
import * as repo from './repo';
import { OFFERING_IDS } from '../shared/catalog';
import { HttpError } from './errors';

const noteSchema = z.object({
  name: z.string().trim().max(24).optional().nullable(),
  body: z.string().trim().min(1).max(280),
});

const offeringSchema = z.object({
  name: z.string().trim().max(24).optional().nullable(),
  item: z.enum(OFFERING_IDS),
  body: z.string().trim().max(140).optional().nullable(),
});

const limitSchema = z.coerce.number().int().min(1).max(300).default(100);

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

export async function buildApp(runtime: Runtime) {
  const config = runtime.config;
  const app = Fastify({
    logger: config.nodeEnv === 'test' ? false : { level: 'warn' },
    trustProxy: config.trustProxy,
    bodyLimit: 16 * 1024,
  });

  await app.register(fastifyWebsocket);

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'SAMEORIGIN');
    return payload;
  });

  app.get('/api/health', async () => ({
    ok: true,
    version: '0.1.0',
    status: runtime.getStatus(),
    brain: runtime.brain.mode,
    model: runtime.brain.model,
  }));

  app.get('/api/world', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return runtime.getSnapshot();
  });

  app.get('/api/journal', async (request) => {
    const parsed = limitSchema.safeParse((request.query as Record<string, unknown>).limit ?? 100);
    const limit = parsed.success ? parsed.data : 100;
    return repo.listJournal(runtime.db, limit);
  });

  app.get('/api/artifacts', async (request) => {
    const parsed = limitSchema.safeParse((request.query as Record<string, unknown>).limit ?? 100);
    const limit = parsed.success ? parsed.data : 100;
    return repo.listArtifacts(runtime.db, limit);
  });

  app.get('/api/projects', async () => repo.listProjects(runtime.db, 100));

  app.get<{ Params: { id: string } }>('/api/proposals/:id/file', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(404).type('text/plain').send('No such proposal.');
    const proposal = repo.getProposalRecord(runtime.db, id);
    if (!proposal || !proposal.proposedContent) return reply.code(404).type('text/plain').send('No proposed file yet.');
    const fileName = path.basename(proposal.filePath || `proposal-${id}.txt`).replace(/["\\\r\n]/g, '_');
    reply.header('content-disposition', `attachment; filename="${fileName}"`);
    reply.header('cache-control', 'no-store');
    return reply.type('text/plain; charset=utf-8').send(proposal.proposedContent);
  });

  app.get<{ Params: { id: string } }>('/api/gaze/:id/image', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(404).send({ error: { code: 'not_found', message: 'No such gaze.' } });
    const record = repo.getGazeRecord(runtime.db, id);
    if (!record) return reply.code(404).send({ error: { code: 'not_found', message: 'No such gaze.' } });
    const root = path.resolve(runtime.config.dataDir);
    const absolute = path.resolve(root, record.filePath);
    if (!absolute.startsWith(root + path.sep)) return reply.code(404).send({ error: { code: 'not_found', message: 'No such gaze.' } });
    try {
      const image = readFileSync(absolute);
      reply.header('cache-control', 'public, max-age=300');
      return reply.type('image/jpeg').send(image);
    } catch {
      return reply.code(404).send({ error: { code: 'not_found', message: 'That gaze image is gone.' } });
    }
  });

  app.get('/api/creations', async () => repo.listPublicCreations(runtime.db, 100));

  app.get<{ Params: { id: string } }>('/api/creations/:id', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'No such creation.' } });
    }
    const record = repo.getCreationRecord(runtime.db, id);
    if (!record || record.status !== 'active') {
      return reply.code(404).send({ error: { code: 'not_found', message: 'No such creation.' } });
    }
    return repo.toPublicCreation(record);
  });

  app.get<{ Params: { id: string } }>('/api/creations/:id/render', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.code(404).type('text/plain').send('No such creation.');
    }
    const record = repo.getCreationRecord(runtime.db, id);
    if (!record || record.status !== 'active' || record.kind !== 'web') {
      return reply.code(404).type('text/plain').send('No such creation.');
    }
    reply.header('content-type', 'text/html; charset=utf-8');
    reply.header('cache-control', 'no-store');
    // The document is untrusted, AI-authored code. It runs in an opaque-origin iframe with
    // scripts allowed but all network access, forms, storage and top navigation denied.
    reply.header(
      'content-security-policy',
      "sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
    );
    return record.data;
  });

  app.get('/api/notes', async (request) => {
    const parsed = limitSchema.safeParse((request.query as Record<string, unknown>).limit ?? 300);
    return repo.listNotes(runtime.db, parsed.success ? parsed.data : 300);
  });

  app.get('/api/offerings', async (request) => {
    const parsed = limitSchema.safeParse((request.query as Record<string, unknown>).limit ?? 300);
    return repo.listOfferings(runtime.db, parsed.success ? parsed.data : 300);
  });

  app.get<{ Params: { id: string } }>('/api/artifacts/:id/image.svg', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'No such painting.' } });
    }
    const svg = runtime.getArtifactSvg(id);
    if (!svg) return reply.code(404).send({ error: { code: 'not_found', message: 'No such painting.' } });
    reply.header('content-type', 'image/svg+xml; charset=utf-8');
    reply.header('cache-control', 'public, max-age=31536000, immutable');
    return svg;
  });

  app.post('/api/notes', async (request, reply) => {
    const parsed = noteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: { code: 'invalid_note', message: zodMessage(parsed.error) } });
    }
    try {
      const note = runtime.createNote(
        { name: parsed.data.name ?? undefined, body: parsed.data.body },
        request.ip,
        new Date(),
      );
      return reply.code(201).send(note);
    } catch (error) {
      return sendRouteError(reply, error);
    }
  });

  app.post('/api/offerings', async (request, reply) => {
    const parsed = offeringSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: { code: 'invalid_offering', message: zodMessage(parsed.error) } });
    }
    try {
      const offering = runtime.createOffering(
        {
          name: parsed.data.name ?? undefined,
          item: parsed.data.item,
          body: parsed.data.body ?? undefined,
        },
        request.ip,
        new Date(),
      );
      return reply.code(201).send(offering);
    } catch (error) {
      return sendRouteError(reply, error);
    }
  });

  app.get('/ws', { websocket: true }, (socket) => {
    runtime.hub.add(socket);
    try {
      socket.send(JSON.stringify({ type: 'snapshot', data: runtime.getSnapshot() }));
    } catch {
      // ignore immediate disconnects
    }
    runtime.broadcastPresence();

    const cleanup = () => {
      runtime.hub.remove(socket);
      runtime.broadcastPresence();
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
    socket.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as { type?: string };
        if (parsed.type === 'ping') socket.send(JSON.stringify({ type: 'pong' }));
      } catch {
        // ignore malformed client messages
      }
    });
  });

  const clientRoot = path.resolve(process.cwd(), config.clientDist);
  if (existsSync(path.join(clientRoot, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: clientRoot,
      prefix: '/',
      index: ['index.html'],
      cacheControl: false,
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api')) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'No such thing here.' } });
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
