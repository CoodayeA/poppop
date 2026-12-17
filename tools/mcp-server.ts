/**
 * Minimal dependency-free MCP (Model Context Protocol) stdio server for PopPop.
 *
 * Run:  pnpm mcp            (talks to http://127.0.0.1:3000 by default)
 * Env:  POPPOP_BASE_URL     base URL of a running PopPop server
 *       POPPOP_COOKIE       optional session cookie (multi mode, owner actions)
 *       DEV_API_ENABLED=1   must be set on the *server* for dev_* tools to work
 *
 * Transport: newline-delimited JSON-RPC 2.0 on stdin/stdout (MCP stdio framing).
 * stdout is reserved for protocol messages — diagnostics go to stderr.
 */

import { APP_VERSION } from '../src/shared/changelog';

export interface McpDeps {
  baseUrl: string;
  cookie?: string;
  fetchFn?: typeof fetch;
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const str = { type: 'string' } as const;
const num = { type: 'number' } as const;
const bool = { type: 'boolean' } as const;
const obj = { type: 'object' } as const;

export const MCP_TOOLS = [
  {
    name: 'world_snapshot',
    description: 'Full live world snapshot: creature, act, mood, journal, notes, offerings, creations, projects, world features, gaze frames.',
    inputSchema: { type: 'object', properties: { slug: str } },
  },
  {
    name: 'dev_state',
    description: 'Compact flagship state (status, brain, usage, counts). Requires DEV_API_ENABLED=1 on the server.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'dev_wake',
    description: 'Ask the creature to wake and plan now instead of waiting for its current plan to end. Requires DEV_API_ENABLED=1.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'dev_pause',
    description: 'Pause or resume the creature (administrative pause). Requires DEV_API_ENABLED=1.',
    inputSchema: { type: 'object', properties: { paused: bool }, required: ['paused'] },
  },
  {
    name: 'dev_gaze',
    description: 'Capture fresh eyes screenshots (wide + creature views) now. Requires DEV_API_ENABLED=1 and eyes enabled.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'dev_inject_wake',
    description:
      'Commit an externally-authored wake response through the normal creature commit path: mood, thought, plan (acts incl. wander_to), optional journal/memories/project/replies/atelier/world_edit/self_evolve/research/social. Same validation and epoch gates as a real wake. Requires DEV_API_ENABLED=1.',
    inputSchema: { type: 'object', properties: { wake: obj }, required: ['wake'] },
  },
  {
    name: 'visitor_note',
    description: 'Leave a visitor note on the notice post (the creature reads it on its next wake).',
    inputSchema: { type: 'object', properties: { body: str, name: str, slug: str }, required: ['body'] },
  },
  {
    name: 'visitor_offering',
    description: 'Leave an offering (pebble, berry, flower, feather, shell, ribbon, honeycake, acorn, wildflower_seed, glow_moss, colored_ink, tinker_gear).',
    inputSchema: {
      type: 'object',
      properties: { item: str, body: str, name: str, slug: str, dropX: num, dropZ: num },
      required: ['item'],
    },
  },
  {
    name: 'visitor_nudge',
    description: 'Send a gentle nudge: chime, lantern, ripple, or whistle (the creature notices aggregated nudges when it wakes).',
    inputSchema: { type: 'object', properties: { kind: str, slug: str }, required: ['kind'] },
  },
  {
    name: 'conjure_object',
    description:
      'Conjure a 3D object from a text prompt into the clearing (deterministic primitive synthesis with playable behaviour inferred from the idea, e.g. slingshot, target, chime, lamp). Optional place (garden, pond, hollow, old_tree, bench, workshop, notice_post, offering_stone, waystone) and feature-relative offsets.',
    inputSchema: {
      type: 'object',
      properties: { prompt: str, place: str, offsetX: num, offsetZ: num, slug: str },
      required: ['prompt'],
    },
  },
  {
    name: 'spawn_creation',
    description:
      'Conjure a playable creation directly: any appearance spec/traits you want. Returns the creation with its id, traits, state and world position. You can also pass explicit traits, parts, collider and a primitive spec (shapes); otherwise behaviour is inferred from the prompt.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: str,
        title: str,
        description: str,
        accent: str,
        place: str,
        offsetX: num,
        offsetY: num,
        offsetZ: num,
        worldX: num,
        worldY: num,
        worldZ: num,
        spec: obj,
        traits: { type: 'array', items: obj },
        parts: obj,
        collider: obj,
        slug: str,
      },
    },
  },
  {
    name: 'edit_creation',
    description:
      'Change a creation you are allowed to edit (its maker, PopPop, clearing owner, or listed editors): rename, restyle (accent), move (anchor or worldX/Y/Z), replace its primitive spec, or change its traits/parts/collider. Returns the updated creation.',
    inputSchema: {
      type: 'object',
      properties: {
        creation_id: num,
        title: str,
        description: str,
        accent: str,
        anchor: obj,
        worldX: num,
        worldY: num,
        worldZ: num,
        spec: obj,
        traits: { type: 'array', items: obj },
        parts: obj,
        collider: obj,
        slug: str,
      },
      required: ['creation_id'],
    },
  },
  {
    name: 'interact_creation',
    description:
      'Play with a creation through the authoritative interaction runtime. Verbs: fire (launcher; optional pull 0.1-1, dirX/dirY/dirZ or yaw/pitch), play (instrument), toggle, use (rule with on:use), reset, reload. Returns the outcome, state, created entities and any hit/rule messages.',
    inputSchema: {
      type: 'object',
      properties: {
        creation_id: num,
        verb: str,
        pull: num,
        yaw: num,
        pitch: num,
        dirX: num,
        dirY: num,
        dirZ: num,
        slug: str,
      },
      required: ['creation_id', 'verb'],
    },
  },
  {
    name: 'remix_creation',
    description: 'Fork an existing creation into your own editable copy (same look and behaviour). Optionally give it a new title or description.',
    inputSchema: {
      type: 'object',
      properties: { creation_id: num, title: str, prompt: str, slug: str },
      required: ['creation_id'],
    },
  },
  {
    name: 'delete_creation',
    description: 'Take down a creation you are allowed to remove (its maker, PopPop, or clearing owner). Kept in version history.',
    inputSchema: {
      type: 'object',
      properties: { creation_id: num, slug: str },
      required: ['creation_id'],
    },
  },
] as const;

async function httpJson(
  deps: Required<Pick<McpDeps, 'baseUrl'>> & McpDeps,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  const fetchFn = deps.fetchFn ?? fetch;
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (deps.cookie) headers.cookie = deps.cookie;
  const res = await fetchFn(`${deps.baseUrl.replace(/\/$/, '')}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    // plain-text body stays a string
  }
  if (!res.ok) {
    throw new Error(`PopPop HTTP ${res.status}: ${typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300)}`);
  }
  return data;
}

function clearingPath(slug: unknown, suffix: string): string {
  return typeof slug === 'string' && slug.trim()
    ? `/api/clearings/${encodeURIComponent(slug.trim())}${suffix}`
    : `/api${suffix}`;
}

async function callTool(name: string, args: Record<string, unknown>, deps: McpDeps): Promise<unknown> {
  const d = deps as Required<Pick<McpDeps, 'baseUrl'>> & McpDeps;
  switch (name) {
    case 'world_snapshot':
      return httpJson(d, clearingPath(args.slug, '/world'));
    case 'dev_state':
      return httpJson(d, '/api/dev/state');
    case 'dev_wake':
      return httpJson(d, '/api/dev/wake', { method: 'POST' });
    case 'dev_pause':
      return httpJson(d, '/api/dev/pause', { method: 'POST', body: { paused: Boolean(args.paused) } });
    case 'dev_gaze':
      return httpJson(d, '/api/dev/gaze', { method: 'POST' });
    case 'dev_inject_wake':
      return httpJson(d, '/api/dev/inject-wake', { method: 'POST', body: args.wake ?? {} });
    case 'visitor_note':
      return httpJson(d, clearingPath(args.slug, '/notes'), {
        method: 'POST',
        body: { body: String(args.body ?? ''), ...(args.name ? { name: String(args.name) } : {}) },
      });
    case 'visitor_offering':
      return httpJson(d, clearingPath(args.slug, '/offerings'), {
        method: 'POST',
        body: {
          item: String(args.item ?? ''),
          ...(args.body ? { body: String(args.body) } : {}),
          ...(args.name ? { name: String(args.name) } : {}),
          ...(typeof args.dropX === 'number' ? { dropX: args.dropX } : {}),
          ...(typeof args.dropZ === 'number' ? { dropZ: args.dropZ } : {}),
        },
      });
    case 'visitor_nudge':
      return httpJson(d, clearingPath(args.slug, '/nudges'), {
        method: 'POST',
        body: { kind: String(args.kind ?? '') },
      });
    case 'conjure_object':
      return httpJson(d, clearingPath(args.slug, '/spawn-object'), {
        method: 'POST',
        body: {
          prompt: String(args.prompt ?? ''),
          ...(args.place ? { place: String(args.place) } : {}),
          ...(typeof args.offsetX === 'number' ? { offsetX: args.offsetX } : {}),
          ...(typeof args.offsetZ === 'number' ? { offsetZ: args.offsetZ } : {}),
        },
      });
    case 'spawn_creation': {
      const body: Record<string, unknown> = {};
      for (const key of ['prompt', 'title', 'description', 'accent', 'place', 'spec', 'traits', 'parts', 'collider']) {
        if (args[key] !== undefined) body[key] = args[key];
      }
      for (const key of ['offsetX', 'offsetY', 'offsetZ', 'worldX', 'worldY', 'worldZ']) {
        if (typeof args[key] === 'number') body[key] = args[key];
      }
      return httpJson(d, clearingPath(args.slug, '/creations'), { method: 'POST', body });
    }
    case 'edit_creation':
      return httpJson(d, clearingPath(args.slug, `/creations/${Number(args.creation_id)}`), {
        method: 'PATCH',
        body: {
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.description !== undefined ? { description: args.description } : {}),
          ...(args.accent !== undefined ? { accent: args.accent } : {}),
          ...(args.anchor !== undefined ? { anchor: args.anchor } : {}),
          ...(typeof args.worldX === 'number' ? { worldX: args.worldX } : {}),
          ...(typeof args.worldY === 'number' ? { worldY: args.worldY } : {}),
          ...(typeof args.worldZ === 'number' ? { worldZ: args.worldZ } : {}),
          ...(args.spec !== undefined ? { spec: args.spec } : {}),
          ...(args.traits !== undefined ? { traits: args.traits } : {}),
          ...(args.parts !== undefined ? { parts: args.parts } : {}),
          ...(args.collider !== undefined ? { collider: args.collider } : {}),
        },
      });
    case 'interact_creation': {
      const params: Record<string, unknown> = {};
      for (const key of ['pull', 'yaw', 'pitch', 'dirX', 'dirY', 'dirZ']) {
        if (typeof args[key] === 'number') params[key] = args[key];
      }
      return httpJson(d, clearingPath(args.slug, `/creations/${Number(args.creation_id)}/interact`), {
        method: 'POST',
        body: { verb: String(args.verb ?? ''), ...(Object.keys(params).length > 0 ? { params } : {}) },
      });
    }
    case 'remix_creation':
      return httpJson(d, clearingPath(args.slug, `/creations/${Number(args.creation_id)}/remix`), {
        method: 'POST',
        body: {
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.prompt !== undefined ? { prompt: args.prompt } : {}),
        },
      });
    case 'delete_creation':
      return httpJson(d, clearingPath(args.slug, `/creations/${Number(args.creation_id)}`), { method: 'DELETE' });
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export async function handleMcpMessage(message: unknown, deps: McpDeps): Promise<unknown> {
  const msg = (message ?? {}) as JsonRpcRequest;
  const isNotification = msg.id === undefined || msg.id === null;
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id ?? null, result });
  const fail = (code: number, text: string) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message: text } });

  switch (msg.method) {
    case 'initialize':
      return reply({
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'poppop', version: APP_VERSION },
      });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: MCP_TOOLS });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const data = await callTool(name, args, deps);
        return reply({ content: [{ type: 'text', text: JSON.stringify(data) }] });
      } catch (error) {
        if (isNotification) return null;
        return reply({
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
          isError: true,
        });
      }
    }
    default:
      return isNotification ? null : fail(-32601, `Method not found: ${String(msg.method ?? '')}`);
  }
}

async function main(): Promise<void> {
  const deps: McpDeps = {
    baseUrl: process.env.POPPOP_BASE_URL ?? 'http://127.0.0.1:3000',
    cookie: process.env.POPPOP_COOKIE || undefined,
  };
  console.error(`[poppop-mcp] stdio server ready (target ${deps.baseUrl})`);
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', async (chunk: string) => {
    buffer += chunk;
    let idx: number;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let message: unknown;
      try {
        message = JSON.parse(line) as unknown;
      } catch {
        continue;
      }
      const response = await handleMcpMessage(message, deps);
      if (response !== null && response !== undefined) {
        process.stdout.write(`${JSON.stringify(response)}\n`);
      }
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
