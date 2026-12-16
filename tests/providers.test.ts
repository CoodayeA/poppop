import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { LlmClient } from '../src/server/brain/llm';
import {
  assertSafeProviderUrl,
  isPrivateIp,
  resolveProviderConfig,
  testProviderConnection,
} from '../src/server/brain/providers';

const servers: { close: () => Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s.close()));
});

describe('multi-provider brain & SSRF guard', () => {
  it('identifies private, loopback, link-local, and ULA IP addresses', () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('10.1.2.3')).toBe(true);
    expect(isPrivateIp('172.16.0.1')).toBe(true);
    expect(isPrivateIp('192.168.1.5')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true);
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateIp('fe80::1')).toBe(true);
    expect(isPrivateIp('fc00::1')).toBe(true);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(isPrivateIp('2606:4700:4700::1111')).toBe(false);
  });

  it('blocks non-HTTPS and private/internal provider URLs when allowPrivate is false', async () => {
    await expect(assertSafeProviderUrl('http://api.openai.com/v1', false)).rejects.toThrow();
    await expect(assertSafeProviderUrl('https://localhost:8080/v1', false)).rejects.toThrow();
    await expect(assertSafeProviderUrl('https://127.0.0.1/v1', false)).rejects.toThrow();
    await expect(assertSafeProviderUrl('https://169.254.169.254/latest', false)).rejects.toThrow();
    await expect(
      assertSafeProviderUrl('https://evil.example.com/v1', false, async () => [{ address: '10.0.0.5' }]),
    ).rejects.toThrow();

    const ok = await assertSafeProviderUrl('https://api.openai.com/v1/', false, async () => [
      { address: '104.18.7.192' },
    ]);
    expect(ok).toBe('https://api.openai.com/v1');

    const localOk = await assertSafeProviderUrl('http://127.0.0.1:11434/v1/', true);
    expect(localOk).toBe('http://127.0.0.1:11434/v1');
  });

  it('omits DeepSeek-only thinking fields when calling OpenAI/OpenRouter providers', async () => {
    const bodies: Record<string, unknown>[] = [];
    const server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        bodies.push(JSON.parse(raw) as Record<string, unknown>);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push({ close: () => new Promise<void>((r) => server.close(() => r())) });
    const port = (server.address() as AddressInfo).port;

    const openaiProvider = resolveProviderConfig({
      mode: 'live',
      provider: 'openai',
      baseUrl: `http://127.0.0.1:${port}`,
      model: 'gpt-4.1-mini',
      apiKey: 'sk-test',
    });
    const client = new LlmClient(openaiProvider);
    await client.chat([{ role: 'user', content: 'hi' }], { maxTokens: 64, thinking: true });
    expect(bodies[0].model).toBe('gpt-4.1-mini');
    expect(bodies[0]).not.toHaveProperty('thinking');
    expect(bodies[0]).not.toHaveProperty('reasoning_effort');

    const testRes = await testProviderConnection(
      { provider: 'openai', baseUrl: `http://127.0.0.1:${port}`, model: 'gpt-4.1-mini', apiKey: 'sk-test' },
      true,
    );
    expect(testRes.ok).toBe(true);
    expect(testRes.model).toBe('gpt-4.1-mini');
  });

  it('does not follow redirects from a provider base URL (SSRF hardening)', async () => {
    let redirectedHits = 0;
    const server = createServer((req, res) => {
      if (req.url === '/ok') {
        redirectedHits += 1;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
        return;
      }
      res.writeHead(302, { location: '/ok' });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push({ close: () => new Promise<void>((r) => server.close(() => r())) });
    const port = (server.address() as AddressInfo).port;

    const testRes = await testProviderConnection(
      { provider: 'openai', baseUrl: `http://127.0.0.1:${port}`, model: 'gpt-4.1-mini', apiKey: 'sk-test' },
      true,
    );
    expect(testRes.ok).toBe(false);
    expect(redirectedHits).toBe(0);
  });
});
