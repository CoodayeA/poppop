import { describe, expect, it } from 'vitest';
import { handleMcpMessage, type McpDeps } from '../tools/mcp-server';

function fakeDeps(calls: { url: string; init?: RequestInit }[]): McpDeps {
  return {
    baseUrl: 'http://127.0.0.1:3000',
    fetchFn: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ ok: true, url: String(url) }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  };
}

describe('PopPop MCP server', () => {
  it('answers initialize and lists agent tools', async () => {
    const deps = fakeDeps([]);
    const init = (await handleMcpMessage(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      deps,
    )) as { result: { serverInfo: { name: string } } };
    expect(init.result.serverInfo.name).toBe('poppop');

    const listed = (await handleMcpMessage(
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      deps,
    )) as { result: { tools: { name: string }[] } };
    const names = listed.result.tools.map((t) => t.name);
    expect(names).toContain('world_snapshot');
    expect(names).toContain('dev_inject_wake');
    expect(names).toContain('conjure_object');
    expect(names).toContain('visitor_nudge');
  });

  it('forwards tool calls to the PopPop HTTP API', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const deps = fakeDeps(calls);

    const wake = {
      mood: 'curious',
      thought: 'via mcp',
      plan: [{ type: 'idle', duration: 30 }],
    };
    const res = (await handleMcpMessage(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'dev_inject_wake', arguments: { wake } } },
      deps,
    )) as { result: { content: { text: string }[] } };
    expect(calls[0].url).toBe('http://127.0.0.1:3000/api/dev/inject-wake');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual(wake);
    expect(JSON.parse(res.result.content[0].text).ok).toBe(true);

    await handleMcpMessage(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'conjure_object', arguments: { prompt: 'tiny boat', place: 'pond', offsetX: 1, offsetZ: 2 } },
      },
      deps,
    );
    expect(calls[1].url).toBe('http://127.0.0.1:3000/api/spawn-object');
    expect(JSON.parse(String(calls[1].init?.body))).toMatchObject({ prompt: 'tiny boat', offsetX: 1 });
  });

  it('returns isError results for unknown tools and stays silent on notifications', async () => {
    const deps = fakeDeps([]);
    const res = (await handleMcpMessage(
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'nope', arguments: {} } },
      deps,
    )) as { result: { isError?: boolean } };
    expect(res.result.isError).toBe(true);

    const silent = await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, deps);
    expect(silent).toBeNull();
  });
});
