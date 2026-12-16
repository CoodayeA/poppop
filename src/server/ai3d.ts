/**
 * Text-to-3D generation clients (Meshy v2 / Tripo v3).
 *
 * Both providers are asynchronous: create a task, poll until terminal, then download the GLB
 * immediately (signed URLs expire). Operator-configured via env (see config.ts AI3D_*); when no
 * provider is configured the creature's atelier falls back to primitive object builds.
 */

export type Ai3dProviderId = 'meshy' | 'tripo';

export interface Ai3dClientOptions {
  provider: Ai3dProviderId;
  apiKey: string;
  baseUrl?: string;
  model?: string;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  pollIntervalMs?: number;
  timeoutMs?: number;
}

const MAX_GLB_BYTES = 12 * 1024 * 1024;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readErrorBody(res: Response): Promise<string> {
  try {
    const text = await res.text();
    return text.slice(0, 300);
  } catch {
    return '';
  }
}

export class Ai3dClient {
  private readonly provider: Ai3dProviderId;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model?: string;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly pollIntervalMs: number;
  private readonly timeoutMs: number;

  constructor(opts: Ai3dClientOptions) {
    this.provider = opts.provider;
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl?.trim() || (opts.provider === 'meshy' ? 'https://api.meshy.ai' : 'https://openapi.tripo3d.ai/v3')).replace(/\/$/, '');
    this.model = opts.model?.trim() || undefined;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.sleepFn = opts.sleepFn ?? defaultSleep;
    this.pollIntervalMs = opts.pollIntervalMs ?? 3000;
    this.timeoutMs = opts.timeoutMs ?? 360_000;
  }

  async generate(prompt: string): Promise<Buffer> {
    const clean = prompt.trim().slice(0, 800);
    if (!clean) throw new Error('AI 3D generation needs a prompt.');
    const url = this.provider === 'meshy' ? await this.generateMeshy(clean) : await this.generateTripo(clean);
    return this.download(url);
  }

  private async api(path: string, init: RequestInit = {}): Promise<unknown> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
        ...(init.headers as Record<string, string> | undefined),
      },
      redirect: 'manual',
    });
    if (!res.ok) {
      throw new Error(`AI 3D provider request failed (${res.status}): ${await readErrorBody(res)}`);
    }
    return res.json() as Promise<unknown>;
  }

  private async download(url: string): Promise<Buffer> {
    const res = await this.fetchFn(url);
    if (!res.ok) throw new Error(`AI 3D model download failed (${res.status}).`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_GLB_BYTES) {
      throw new Error(`Generated model is too large (${bytes.length} bytes).`);
    }
    if (bytes.subarray(0, 4).toString('utf8') !== 'glTF') {
      throw new Error('Generated model was not a GLB file.');
    }
    return bytes;
  }

  private async pollUntil<T>(next: () => Promise<T | null>): Promise<T> {
    const deadline = Date.now() + this.timeoutMs;
    for (;;) {
      const done = await next();
      if (done !== null) return done;
      if (Date.now() >= deadline) throw new Error('AI 3D generation timed out.');
      await this.sleepFn(this.pollIntervalMs);
    }
  }

  private async generateMeshy(prompt: string): Promise<string> {
    const created = (await this.api('/openapi/v2/text-to-3d', {
      method: 'POST',
      body: JSON.stringify({
        prompt,
        ai_model: this.model ?? 'latest',
        should_texture: true,
        texture_model: 'meshy-7',
        target_formats: ['glb'],
        origin_at: 'bottom',
      }),
    })) as { id?: string; result?: { id?: string } };
    const taskId = created.id ?? created.result?.id;
    if (!taskId) throw new Error('Meshy did not return a task id.');

    return this.pollUntil(async () => {
      const task = (await this.api(`/openapi/v2/tasks/${taskId}`)) as {
        status?: string;
        output?: { model_urls?: { glb?: string } };
        task_error?: { message?: string } | null;
      };
      if (task.status === 'SUCCEEDED') {
        const url = task.output?.model_urls?.glb;
        if (!url) throw new Error('Meshy task succeeded without a GLB URL.');
        return url;
      }
      if (task.status === 'FAILED') {
        throw new Error(task.task_error?.message ?? 'Meshy generation failed.');
      }
      return null;
    });
  }

  private async generateTripo(prompt: string): Promise<string> {
    const created = (await this.api('/generation/text-to-model', {
      method: 'POST',
      body: JSON.stringify({
        prompt,
        ...(this.model ? { model: this.model } : {}),
        texture: true,
        pbr: true,
      }),
    })) as { data?: { task_id?: string } };
    const taskId = created.data?.task_id;
    if (!taskId) throw new Error('Tripo did not return a task id.');

    return this.pollUntil(async () => {
      const res = (await this.api(`/tasks/${taskId}`)) as {
        data?: {
          status?: string;
          output?: { model_url?: string; pbr_model_url?: string };
          error_message?: string;
        };
      };
      const task = res.data;
      if (!task) return null;
      if (task.status === 'success') {
        const url = task.output?.model_url ?? task.output?.pbr_model_url;
        if (!url) throw new Error('Tripo task succeeded without a model URL.');
        return url;
      }
      if (task.status === 'failed' || task.status === 'cancelled' || task.status === 'banned' || task.status === 'expired') {
        throw new Error(task.error_message ?? `Tripo generation ${task.status}.`);
      }
      return null;
    });
  }
}
