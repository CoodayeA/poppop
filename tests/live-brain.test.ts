import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { LiveBrain } from '../src/server/brain/live';
import { testConfig } from './helpers';
import { validIdentity, validWake } from './helpers';

interface Captured {
  url: string;
  auth: string | undefined;
  body: Record<string, unknown>;
}

async function startFakeApi(responder: (callIndex: number, body: Record<string, unknown>) => string) {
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
          usage: { prompt_tokens: 123, completion_tokens: 45 },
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
