import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { PROVIDER_PRESETS, type ProviderId } from '../../shared/catalog';
import type { ProviderTestResult } from '../../shared/types';
import type { Config, ThinkingEffort } from '../config';

export interface ResolvedProviderConfig {
  mode: 'live' | 'mock';
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
  thinkingEffort: ThinkingEffort;
  supportsThinking: boolean;
  supportsVision: boolean;
  supportsDeepSeekTools: boolean;
}

export function providerConfigFromAppConfig(config: Config): ResolvedProviderConfig {
  const preset = PROVIDER_PRESETS.deepseek;
  return {
    mode: config.brainMode,
    provider: 'deepseek',
    baseUrl: config.deepseekBaseUrl.replace(/\/$/, ''),
    model: config.deepseekModel,
    apiKey: config.deepseekApiKey,
    thinkingEffort: config.thinkingEffort,
    supportsThinking: preset.supportsThinking,
    supportsVision: preset.supportsVision,
    supportsDeepSeekTools: preset.supportsDeepSeekTools,
  };
}

export function resolveProviderConfig(input: {
  mode: 'live' | 'mock';
  provider: ProviderId;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  thinkingEffort?: ThinkingEffort;
}): ResolvedProviderConfig {
  const preset = PROVIDER_PRESETS[input.provider] ?? PROVIDER_PRESETS.deepseek;
  const baseUrl = (input.baseUrl?.trim() || preset.defaultBaseUrl).replace(/\/$/, '');
  const model = input.model?.trim() || preset.defaultModel;
  return {
    mode: input.mode,
    provider: preset.id,
    baseUrl,
    model,
    apiKey: input.apiKey?.trim() ?? '',
    thinkingEffort: input.thinkingEffort ?? 'high',
    supportsThinking: preset.supportsThinking,
    supportsVision: preset.supportsVision,
    supportsDeepSeekTools: preset.supportsDeepSeekTools,
  };
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

export function isPrivateIp(rawIp: string): boolean {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  const ipVersion = isIP(cleaned);
  if (ipVersion === 4) return isPrivateIpv4(cleaned);
  if (ipVersion !== 6) return true;

  if (cleaned === '::' || cleaned === '::1') return true;
  if (cleaned.startsWith('::ffff:')) {
    const tail = cleaned.slice('::ffff:'.length);
    if (isIP(tail) === 4) return isPrivateIpv4(tail);
    const hexGroups = tail.split(':');
    if (hexGroups.length === 2) {
      const hi = parseInt(hexGroups[0], 16);
      const lo = parseInt(hexGroups[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateIpv4(ipv4);
      }
    }
  }
  const firstGroup = parseInt(cleaned.split(':')[0] || '0', 16);
  if (Number.isNaN(firstGroup)) return true;
  // fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
  if ((firstGroup & 0xfe00) === 0xfc00) return true;
  if ((firstGroup & 0xffc0) === 0xfe80) return true;
  if ((firstGroup & 0xff00) === 0xff00) return true;
  return false;
}

export type LookupFn = (hostname: string) => Promise<{ address: string }[]>;

const defaultLookup: LookupFn = async (hostname) => {
  const records = await lookup(hostname, { all: true });
  return records.map((r) => ({ address: r.address }));
};

/**
 * Validates that an LLM provider base URL is safe to connect to.
 * Unless allowPrivate is true, enforces HTTPS and rejects private, loopback, or metadata IPs.
 */
export async function assertSafeProviderUrl(
  rawUrl: string,
  allowPrivate: boolean,
  lookupFn: LookupFn = defaultLookup,
): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Provider base URL must be a valid URL.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Provider base URL cannot include credentials.');
  }
  if (allowPrivate) {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Provider base URL must use http:// or https://.');
    }
    return parsed.toString().replace(/\/$/, '');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Hosted provider URLs must use https://.');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Private or local provider hostnames are not allowed.');
  }

  if (isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) {
      throw new Error('Private or loopback provider IP addresses are not allowed.');
    }
    return parsed.toString().replace(/\/$/, '');
  }

  let resolved: { address: string }[];
  try {
    resolved = await lookupFn(hostname);
  } catch {
    throw new Error(`Could not resolve provider hostname "${hostname}".`);
  }
  if (resolved.length === 0 || resolved.some((record) => isPrivateIp(record.address))) {
    throw new Error('Provider hostname resolved to a disallowed private or loopback IP address.');
  }
  return parsed.toString().replace(/\/$/, '');
}

/** Sends a tiny 24-token probe to verify an API key, base URL, and model before saving. */
export async function testProviderConnection(
  input: {
    provider: ProviderId;
    baseUrl?: string;
    model?: string;
    apiKey?: string;
  },
  allowPrivate: boolean,
  lookupFn: LookupFn = defaultLookup,
): Promise<ProviderTestResult> {
  const resolved = resolveProviderConfig({
    mode: 'live',
    provider: input.provider,
    baseUrl: input.baseUrl,
    model: input.model,
    apiKey: input.apiKey,
  });

  if (!resolved.baseUrl) {
    return { ok: false, message: 'A base URL is required.', model: resolved.model, latencyMs: 0 };
  }
  if (!resolved.model) {
    return { ok: false, message: 'A model name is required.', model: '', latencyMs: 0 };
  }
  if (resolved.provider !== 'custom' && !resolved.apiKey) {
    return { ok: false, message: 'An API key is required for this provider.', model: resolved.model, latencyMs: 0 };
  }

  let safeBaseUrl: string;
  try {
    safeBaseUrl = await assertSafeProviderUrl(resolved.baseUrl, allowPrivate, lookupFn);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Invalid provider URL.',
      model: resolved.model,
      latencyMs: 0,
    };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (resolved.apiKey) headers.authorization = `Bearer ${resolved.apiKey}`;
    const response = await fetch(`${safeBaseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: resolved.model,
        messages: [
          { role: 'system', content: 'Reply with a single word: ok' },
          { role: 'user', content: 'ping' },
        ],
        max_tokens: 24,
        stream: false,
      }),
      signal: controller.signal,
      redirect: 'manual',
    });
    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      let detail = `HTTP ${response.status}`;
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        // ignore parse errors
      }
      return { ok: false, message: detail.slice(0, 240), model: resolved.model, latencyMs };
    }
    const payload = (await response.json()) as {
      choices?: { message?: { content?: string | null } }[];
    };
    const content = payload.choices?.[0]?.message?.content?.trim();
    if (!content) {
      return { ok: false, message: 'Provider responded with empty content.', model: resolved.model, latencyMs };
    }
    return { ok: true, message: 'Connection verified.', model: resolved.model, latencyMs };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Connection failed.',
      model: resolved.model,
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timeout);
  }
}
