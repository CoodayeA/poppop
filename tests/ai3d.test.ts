import { describe, expect, it } from 'vitest';
import { Ai3dClient } from '../src/server/ai3d';

const GLB_BYTES = Buffer.concat([Buffer.from('glTF', 'utf8'), Buffer.from([2, 0, 0, 0, 0, 0, 0, 0])]);

function scriptedFetch(calls: { url: string; method: string; auth?: string | null }[], handler: (url: string) => Response) {
  return async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method ?? 'GET', auth: new Headers(init?.headers).get('authorization') });
    return handler(u);
  };
}

const instantSleep = async () => undefined;

describe('AI 3D generation providers', () => {
  it('creates, polls, and downloads a Meshy text-to-3D GLB', async () => {
    const calls: { url: string; method: string; auth?: string | null }[] = [];
    let polls = 0;
    const fetchFn = scriptedFetch(calls, (url) => {
      if (url.endsWith('/openapi/v2/text-to-3d')) {
        return new Response(JSON.stringify({ id: 'task-1', status: 'PENDING' }), { status: 202 });
      }
      if (url.endsWith('/openapi/v2/tasks/task-1')) {
        polls += 1;
        if (polls === 1) return new Response(JSON.stringify({ status: 'IN_PROGRESS' }));
        return new Response(
          JSON.stringify({ status: 'SUCCEEDED', output: { model_urls: { glb: 'https://cdn.example.com/dragon.glb' } } }),
        );
      }
      if (url === 'https://cdn.example.com/dragon.glb') return new Response(GLB_BYTES);
      return new Response('unexpected', { status: 404 });
    });

    const client = new Ai3dClient({
      provider: 'meshy',
      apiKey: 'meshy-key',
      fetchFn: fetchFn as typeof fetch,
      sleepFn: instantSleep,
      pollIntervalMs: 0,
      timeoutMs: 5000,
    });
    const glb = await client.generate('a friendly dragon');
    expect(glb.subarray(0, 4).toString()).toBe('glTF');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].auth).toBe('Bearer meshy-key');
    expect(calls.some((c) => c.url.endsWith('/openapi/v2/tasks/task-1'))).toBe(true);
  });

  it('creates, polls, and downloads a Tripo text-to-model GLB', async () => {
    const calls: { url: string; method: string; auth?: string | null }[] = [];
    let polls = 0;
    const fetchFn = scriptedFetch(calls, (url) => {
      if (url.endsWith('/v3/generation/text-to-model')) {
        return new Response(JSON.stringify({ code: 0, data: { task_id: 'tripo-1' } }), { status: 200 });
      }
      if (url.endsWith('/v3/tasks/tripo-1')) {
        polls += 1;
        if (polls === 1) return new Response(JSON.stringify({ code: 0, data: { status: 'running', progress: 40 } }));
        return new Response(
          JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example.com/pc.glb' } } }),
        );
      }
      if (url === 'https://cdn.example.com/pc.glb') return new Response(GLB_BYTES);
      return new Response('unexpected', { status: 404 });
    });

    const client = new Ai3dClient({
      provider: 'tripo',
      apiKey: 'tripo-key',
      fetchFn: fetchFn as typeof fetch,
      sleepFn: instantSleep,
      pollIntervalMs: 0,
      timeoutMs: 5000,
    });
    const glb = await client.generate('a retro computer');
    expect(glb.subarray(0, 4).toString()).toBe('glTF');
    expect(calls[0].auth).toBe('Bearer tripo-key');
  });

  it('surfaces provider task failures', async () => {
    const fetchFn = scriptedFetch([], (url) => {
      if (url.endsWith('/openapi/v2/text-to-3d')) {
        return new Response(JSON.stringify({ id: 'task-9' }), { status: 202 });
      }
      return new Response(
        JSON.stringify({ status: 'FAILED', task_error: { message: 'prompt blocked' } }),
      );
    });
    const client = new Ai3dClient({
      provider: 'meshy',
      apiKey: 'k',
      fetchFn: fetchFn as typeof fetch,
      sleepFn: instantSleep,
      pollIntervalMs: 0,
      timeoutMs: 5000,
    });
    await expect(client.generate('nope')).rejects.toThrow(/prompt blocked|FAILED/i);
  });
});
