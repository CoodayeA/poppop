import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { LiveBrain } from '../src/server/brain/live';
import { testConfig } from './helpers';
import { validIdentity, validWake } from './helpers';
import type { AtelierBuildInput, WakeInput } from '../src/server/brain/types';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

interface Captured {
  url: string;
  auth: string | undefined;
  body: Record<string, unknown>;
}

async function startFakeApi(
  responder: (callIndex: number, body: Record<string, unknown>) => string,
  opts: { omitUsage?: boolean } = {},
) {
  const requests: Captured[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}') as Record<string, unknown>;
      requests.push({ url: req.url ?? '', auth: req.headers.authorization, body });
      const content = responder(requests.length, body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content }, finish_reason: 'stop' }],
          ...(opts.omitUsage ? {} : { usage: { prompt_tokens: 123, completion_tokens: 45 } }),
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    requests,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const servers: { close: () => Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe('live brain', () => {
  it('calls the OpenAI-compatible endpoint with thinking, JSON mode, and parses genesis', async () => {
    const api = await startFakeApi(() => JSON.stringify(validIdentity()));
    servers.push(api);
    const config = testConfig({
      brainMode: 'live',
      deepseekApiKey: 'test-key',
      deepseekBaseUrl: api.baseUrl,
      deepseekModel: 'deepseek-flash',
      thinkingEffort: 'high',
    });
    const brain = new LiveBrain(config);
    const result = await brain.genesis();
    expect(result.data.name).toBe('Juniper');
    expect(result.usage).toEqual({ inputTokens: 123, outputTokens: 45 });
    expect(api.requests).toHaveLength(1);
    const request = api.requests[0];
    expect(request.url).toBe('/chat/completions');
    expect(request.auth).toBe('Bearer test-key');
    expect(request.body.model).toBe('deepseek-flash');
    expect(request.body.response_format).toEqual({ type: 'json_object' });
    expect(request.body.thinking).toEqual({ type: 'enabled' });
    expect(request.body.reasoning_effort).toBe('high');
    const messages = request.body.messages as { role: string; content: string }[];
    expect(messages[0].role).toBe('system');
    expect(messages[0].content.toLowerCase()).toContain('json');
  });

  it('attaches gaze screenshots as vision image blocks', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'poppop-vision-'));
    const file = path.join(dir, 'wide.jpg');
    writeFileSync(file, Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    const api = await startFakeApi(() => JSON.stringify(validWake()));
    servers.push(api);
    try {
      const config = testConfig({
        brainMode: 'live',
        deepseekApiKey: 'test-key',
        deepseekBaseUrl: api.baseUrl,
      });
      const brain = new LiveBrain(config);
      const input = {
        gazeFrames: [{ angle: 'wide', caption: 'A wide look.', createdAt: new Date().toISOString(), filePath: file }],
      } as unknown as WakeInput;
      const result = await brain.wake(input, { system: 'system', user: 'user' });
      expect(result.data.mood).toBe(validWake().mood);
      const messages = api.requests[0].body.messages as { role: string; content: unknown }[];
      expect(messages[0]).toEqual({ role: 'system', content: 'system' });
      expect(Array.isArray(messages[1].content)).toBe(true);
      const parts = messages[1].content as { type: string; text?: string; image_url?: { url: string } }[];
      expect(parts[0]).toMatchObject({ type: 'text', text: 'user' });
      expect(parts.some((part) => part.type === 'image_url' && part.image_url?.url.startsWith('data:image/jpeg;base64,'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('repairs one invalid response and sums usage across attempts', async () => {
    const api = await startFakeApi((callIndex) =>
      callIndex === 1 ? '{"name": "only a name"}' : JSON.stringify(validIdentity()),
    );
    servers.push(api);
    const config = testConfig({
      brainMode: 'live',
      deepseekApiKey: 'test-key',
      deepseekBaseUrl: api.baseUrl,
    });
    const brain = new LiveBrain(config);
    const result = await brain.genesis();
    expect(result.data.name).toBe('Juniper');
    expect(api.requests).toHaveLength(2);
    expect(result.usage).toEqual({ inputTokens: 246, outputTokens: 90 });
    const messages = api.requests[1].body.messages as { role: string; content: string }[];
    expect(messages[messages.length - 1].role).toBe('user');
    expect(messages[messages.length - 1].content).toContain('not valid');
  });

  it('parses wake responses from the supplied prompts', async () => {
    const api = await startFakeApi(() => JSON.stringify(validWake()));
    servers.push(api);
    const config = testConfig({
      brainMode: 'live',
      deepseekApiKey: 'test-key',
      deepseekBaseUrl: api.baseUrl,
    });
    const brain = new LiveBrain(config);
    const result = await brain.wake({} as never, { system: 'json system', user: 'json user' });
    expect(result.data.plan).toHaveLength(2);
    expect(result.data.mood).toBe('warm');
    const body = api.requests[0].body;
    expect(body.max_tokens).toBe(8192);
    expect((body.messages as { content: string }[])[0].content).toBe('json system');
  });
});


async function startFakeStreamApi(content: string) {
  const requests: Captured[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}') as Record<string, unknown>;
      requests.push({ url: req.url ?? '', auth: req.headers.authorization, body });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      for (let i = 0; i < content.length; i += 5) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: content.slice(i, i + 5) }, finish_reason: null }] })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 77, completion_tokens: 33 } })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { requests, baseUrl: `http://127.0.0.1:${port}`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

describe('live brain streaming builder', () => {
  it('streams content deltas and parses usage', async () => {
    const content = '<!doctype html><html><body>Hi</body></html>';
    const api = await startFakeStreamApi(content);
    servers.push(api);
    const config = testConfig({
      brainMode: 'live',
      deepseekApiKey: 'test-key',
      deepseekBaseUrl: api.baseUrl,
    });
    const brain = new LiveBrain(config);
    const input: AtelierBuildInput = {
      creatureName: 'Mallow',
      species: 'meadow pip',
      palette: ['#b7c98b', '#f1c46b', '#3f4a3a'],
      action: 'create',
      kind: 'web',
      title: 'A little window',
      idea: 'A small interactive thing.',
      accent: '#f1c46b',
      placeName: 'The Workshop',
      existing: null,
    };
    const deltas: string[] = [];
    const result = await brain.streamBuild!(input, (delta) => deltas.push(delta));
    expect(deltas.join('')).toBe(content);
    expect(result.data).toBe(content);
    expect(result.usage).toEqual({ inputTokens: 77, outputTokens: 33 });
    expect(api.requests[0].body.stream).toBe(true);
    expect(api.requests[0].body.thinking).toEqual({ type: 'disabled' });
    expect(api.requests[0].body.stream_options).toEqual({ include_usage: true });
    expect(api.requests[0].body.response_format).toBeUndefined();
  });

  it('uses JSON mode for object builders', async () => {
    const spec = JSON.stringify({ shapes: [{ type: 'box', position: [0, 0.5, 0], scale: [1, 1, 1], color: '#ffffff' }] });
    const api = await startFakeStreamApi(spec);
    servers.push(api);
    const config = testConfig({ brainMode: 'live', deepseekApiKey: 'test-key', deepseekBaseUrl: api.baseUrl });
    const brain = new LiveBrain(config);
    const input: AtelierBuildInput = {
      creatureName: 'Mallow',
      species: 'meadow pip',
      palette: ['#b7c98b', '#f1c46b', '#3f4a3a'],
      action: 'create',
      kind: 'object',
      title: 'A box',
      idea: 'A small box.',
      accent: '#f1c46b',
      placeName: 'The Garden Patch',
      existing: null,
    };
    const result = await brain.streamBuild!(input, () => undefined);
    expect(result.data).toBe(spec);
    expect(api.requests[0].body.response_format).toEqual({ type: 'json_object' });
  });

  it('estimates token usage when a provider omits usage counts', async () => {
    const api = await startFakeApi(() => JSON.stringify(validIdentity()), { omitUsage: true });
    servers.push(api);
    const config = testConfig({
      brainMode: 'live',
      deepseekApiKey: 'test-key',
      deepseekBaseUrl: api.baseUrl,
      deepseekModel: 'deepseek-flash',
      thinkingEffort: 'high',
    });
    const brain = new LiveBrain(config);
    const result = await brain.genesis();
    expect(result.data.name).toBe('Juniper');
    expect(result.usage.inputTokens).toBeGreaterThan(0);
    expect(result.usage.outputTokens).toBeGreaterThan(0);
  });
});
