import type { Config } from '../config';
import type { BrainUsage } from '../../shared/types';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  content: string;
  usage: BrainUsage;
  finishReason: string | null;
}

export class LlmError extends Error {
  status: number | null;
  retryable: boolean;
  constructor(message: string, opts: { status?: number | null; retryable?: boolean } = {}) {
    super(message);
    this.name = 'LlmError';
    this.status = opts.status ?? null;
    this.retryable = opts.retryable ?? false;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export class LlmClient {
  constructor(private readonly config: Config) {}

  async chat(messages: ChatMessage[], opts: { maxTokens: number }): Promise<ChatResult> {
    const { config } = this;
    const url = `${config.deepseekBaseUrl}/chat/completions`;
    const body = {
      model: config.deepseekModel,
      messages,
      response_format: { type: 'json_object' },
      thinking: { type: 'enabled' },
      reasoning_effort: config.thinkingEffort,
      max_tokens: opts.maxTokens,
      stream: false,
    };

    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 90_000);
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${config.deepseekApiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!response.ok) {
          const text = await response.text().catch(() => '');
          const retryable = RETRYABLE_STATUS.has(response.status);
          let detail = text.slice(0, 500);
          try {
            const parsed = JSON.parse(text) as { error?: { message?: string } };
            if (parsed.error?.message) detail = parsed.error.message;
          } catch {
            // keep raw detail
          }
          lastError = new LlmError(`DeepSeek request failed with ${response.status}: ${detail}`, {
            status: response.status,
            retryable,
          });
          if (!retryable || attempt === 3) throw lastError;
        } else {
          const payload = (await response.json()) as {
            choices?: { message?: { content?: string | null }; finish_reason?: string | null }[];
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const content = payload.choices?.[0]?.message?.content ?? '';
          const finishReason = payload.choices?.[0]?.finish_reason ?? null;
          if (!content || !content.trim()) {
            throw new LlmError('DeepSeek returned empty content', { retryable: true });
          }
          return {
            content,
            finishReason,
            usage: {
              inputTokens: Math.max(0, payload.usage?.prompt_tokens ?? 0),
              outputTokens: Math.max(0, payload.usage?.completion_tokens ?? 0),
            },
          };
        }
      } catch (error) {
        if (error instanceof LlmError && !error.retryable) throw error;
        if (error instanceof LlmError && attempt === 3) throw error;
        lastError = error;
        if (attempt === 3) break;
      } finally {
        clearTimeout(timeout);
      }
      const jitter = Math.floor(Math.random() * 250);
      await wait(800 * 2 ** (attempt - 1) + jitter);
    }
    if (lastError instanceof Error) {
      throw new LlmError(`DeepSeek request failed after retries: ${lastError.message}`, {
        retryable: true,
      });
    }
    throw new LlmError('DeepSeek request failed after retries', { retryable: true });
  }
}
