import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Config } from './config';
import type { ResearchRequest } from '../shared/types';

export interface ResearchEntry {
  kind: 'search' | 'page' | 'source';
  title: string;
  url: string | null;
  summary: string;
  content: string;
  query: string | null;
  sourcePath: string | null;
}

const MAX_FETCH_BYTES = 60_000;
const ALLOWED_SOURCE_PREFIXES = ['src/', 'docs/', 'README.md'];

function collapse(text: string, max: number): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Ensures stored and rendered external URLs only ever use http: or https:. */
export function sanitizeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function callTool(config: Config, endpoint: 'search' | 'fetch', body: unknown): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(`${config.deepseekBaseUrl}/v1/tools/${endpoint}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.deepseekApiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      const message =
        parsed && typeof parsed === 'object' && 'error' in parsed
          ? ((parsed as { error?: { message?: string } }).error?.message ?? `HTTP ${response.status}`)
          : `HTTP ${response.status}`;
      throw new Error(`DeepSeek ${endpoint} failed: ${message}`);
    }
    return parsed;
  } finally {
    clearTimeout(timeout);
  }
}

function readSourceFile(source: string): ResearchEntry {
  const normalized = source.replace(/^\.\//, '').trim();
  if (!normalized || normalized.startsWith('/') || normalized.includes('\0')) {
    throw new Error('That source path is not allowed.');
  }
  if (normalized.split('/').includes('..')) {
    throw new Error('That source path is not allowed.');
  }
  if (!ALLOWED_SOURCE_PREFIXES.some((prefix) => normalized === prefix || normalized.startsWith(prefix))) {
    throw new Error('Only files under src/, docs/, or README.md can be read.');
  }
  const root = process.cwd();
  const absolute = path.resolve(root, normalized);
  if (!absolute.startsWith(root + path.sep)) throw new Error('That source path is not allowed.');
  const content = readFileSync(absolute, 'utf8').slice(0, MAX_FETCH_BYTES);
  return {
    kind: 'source',
    title: normalized,
    url: null,
    summary: collapse(content, 900),
    content,
    query: null,
    sourcePath: normalized,
  };
}

function mockResearch(request: ResearchRequest): ResearchEntry[] {
  if (request.source) {
    return [
      {
        kind: 'source',
        title: request.source,
        url: null,
        summary: 'A page from the world\'s own source, read quietly in the workshop.',
        content: 'The source files are available in each self-hosted copy of PopPop.',
        query: request.question ?? request.query ?? null,
        sourcePath: request.source,
      },
    ];
  }
  if (request.url) {
    const safeUrl = sanitizeHttpUrl(request.url);
    return [
      {
        kind: 'page',
        title: 'A page from elsewhere',
        url: safeUrl,
        summary: 'In live mode this page would be fetched and summarised for reading.',
        content: '',
        query: request.question ?? request.query ?? null,
        sourcePath: null,
      },
    ];
  }
  const query = request.query ?? request.question ?? 'something curious';
  return [
    {
      kind: 'search',
      title: `Notes on ${query}`,
      url: null,
      summary: `A mock search result about ${query}. The live world uses DeepSeek Search.`,
      content: '',
      query,
      sourcePath: null,
    },
  ];
}

/**
 * Runs a research request: web search, page fetch, and/or reading a source file.
 * Results are returned for the runtime to store in the library.
 */
export async function runResearch(config: Config, request: ResearchRequest): Promise<ResearchEntry[]> {
  if (config.brainMode === 'mock') return mockResearch(request);
  const entries: ResearchEntry[] = [];

  if (request.source) {
    entries.push(readSourceFile(request.source));
  }

  const query = (request.query ?? request.question ?? '').trim();
  if (query) {
    const body: Record<string, unknown> = { query, count: 4 };
    if (request.question) body.ori_question = request.question.slice(0, 128);
    const result = (await callTool(config, 'search', body)) as {
      results?: {
        title?: string;
        url?: string;
        summary?: string;
        snippet?: string;
        content?: string;
      }[];
    };
    for (const item of (result.results ?? []).slice(0, 4)) {
      const title = item.title?.trim() || 'untitled result';
      const url = sanitizeHttpUrl(item.url);
      const summary = item.summary?.trim() || item.snippet?.trim() || '';
      entries.push({
        kind: 'search',
        title,
        url,
        summary: collapse(summary || title, 1600),
        content: (item.content ?? '').slice(0, MAX_FETCH_BYTES),
        query,
        sourcePath: null,
      });
    }
  }

  if (request.url) {
    const safeUrl = sanitizeHttpUrl(request.url);
    if (!safeUrl) {
      throw new Error('Only valid http and https pages can be read.');
    }
    const parsed = new URL(safeUrl);
    const result = (await callTool(config, 'fetch', { url: safeUrl })) as {
      title?: string;
      content?: string;
    };
    const content = result.content ?? '';
    entries.push({
      kind: 'page',
      title: result.title?.trim() || parsed.hostname,
      url: safeUrl,
      summary: collapse(content || `(page at ${parsed.hostname})`, 1600),
      content: content.slice(0, MAX_FETCH_BYTES),
      query: request.question ?? request.query ?? null,
      sourcePath: null,
    });
  }

  if (entries.length === 0) {
    throw new Error('The research request contained nothing to read.');
  }
  return entries;
}
