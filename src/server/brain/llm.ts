import type { Config } from '../config';
import type { BrainUsage } from '../../shared/types';
import { providerConfigFromAppConfig, type ResolvedProviderConfig } from './providers';

export type ChatMessagePart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'auto' } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ChatMessagePart[];
}

export interface ChatResult {
  content: string;
  usage: BrainUsage;
  finishReason: string | null;
}

export class LlmError extends Error {
  status: number | null;
  retryable: boolean;
  usage?: BrainUsage;
  constructor(message: string, opts: { status?: number | null; retryable?: boolean; usage?: BrainUsage } = {}) {
    super(message);
    this.name = 'LlmError';
    this.status = opts.status ?? null;
    this.retryable = opts.retryable ?? false;
    this.usage = opts.usage;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export class LlmClient {
  private readonly provider: ResolvedProviderConfig;

  constructor(configOrProvider: Config | ResolvedProviderConfig) {
    this.provider = 'baseUrl' in configOrProvider ? configOrProvider : providerConfigFromAppConfig(configOrProvider);
  }

  async chat(
    messages: ChatMessage[],
    opts: { maxTokens: number; jsonMode?: boolean; thinking?: boolean },
  ): Promise<ChatResult> {
    const { provider } = this;
    const url = `${provider.baseUrl}/chat/completions`;
    const body: Record<string, unknown> = {
      model: provider.model,
      messages,
      max_tokens: opts.maxTokens,
      stream: false,
    };
    if (provider.supportsThinking) {
      body.thinking = { type: opts.thinking === false ? 'disabled' : 'enabled' };
      if (opts.thinking !== false) body.reasoning_effort = provider.thinkingEffort;
    }
    if (opts.jsonMode !== false) body.response_format = { type: 'json_object' };

    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`;

    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 90_000);
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
          redirect: 'manual',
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
          const reportedInput = Math.max(0, payload.usage?.prompt_tokens ?? 0);
          const reportedOutput = Math.max(0, payload.usage?.completion_tokens ?? 0);
          // Some OpenAI-compatible providers omit usage; estimate so token budgets stay meaningful.
          const estimatedInput = Math.ceil(
            messages.reduce(
              (sum, m) =>
                sum +
                (typeof m.content === 'string'
                  ? m.content.length
                  : m.content.reduce((parts, part) => parts + (part.type === 'text' ? part.text.length : 500), 0)),
              0,
            ) / 4,
          );
          return {
            content,
            finishReason,
            usage: {
              inputTokens: reportedInput > 0 ? reportedInput : estimatedInput,
              outputTokens: reportedOutput > 0 ? reportedOutput : Math.ceil(content.length / 4),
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

  /**
   * Streaming completion for the Atelier builder. Only assistant content deltas are forwarded;
   * chain-of-thought/reasoning deltas are intentionally ignored.
   */
  async streamChat(
    messages: ChatMessage[],
    opts: { maxTokens: number; jsonMode?: boolean; thinking?: boolean },
    onDelta: (delta: string) => void,
  ): Promise<ChatResult> {
    const { provider } = this;
    const url = `${provider.baseUrl}/chat/completions`;
    const body: Record<string, unknown> = {
      model: provider.model,
      messages,
      max_tokens: opts.maxTokens,
      stream: true,
      stream_options: { include_usage: true },
    };
    if (provider.supportsThinking) {
      body.thinking = { type: opts.thinking ? 'enabled' : 'disabled' };
      if (opts.thinking) body.reasoning_effort = provider.thinkingEffort;
    }
    if (opts.jsonMode) body.response_format = { type: 'json_object' };

    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 180_000);
    let content = '';
    const usage: BrainUsage = { inputTokens: 0, outputTokens: 0 };
    const estimatedInputTokens = Math.ceil(
      messages.reduce((sum, m) => sum + (typeof m.content === 'string' ? m.content.length : 500), 0) / 4,
    );
    const resolveUsage = (): BrainUsage | undefined => {
      if (usage.inputTokens + usage.outputTokens > 0) return usage;
      if (content.length > 0) {
        return { inputTokens: estimatedInputTokens, outputTokens: Math.ceil(content.length / 4) };
      }
      return undefined;
    };
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
        redirect: 'manual',
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        let detail = text.slice(0, 500);
        try {
          const parsed = JSON.parse(text) as { error?: { message?: string } };
          if (parsed.error?.message) detail = parsed.error.message;
        } catch {
          // keep raw detail
        }
        throw new LlmError(`DeepSeek stream failed with ${response.status}: ${detail}`, {
          status: response.status,
          retryable: RETRYABLE_STATUS.has(response.status),
        });
      }
      if (!response.body) throw new LlmError('DeepSeek returned no stream body');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finishReason: string | null = null;

      const consumeLine = (line: string): boolean => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data:')) return false;
        const data = trimmed.slice(5).trim();
        if (data === '[DONE]') return true;
        try {
          const event = JSON.parse(data) as {
            choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
            usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
            error?: { message?: string };
          };
          if (event.error?.message) throw new LlmError(`DeepSeek stream error: ${event.error.message}`);
          if (event.usage) {
            usage.inputTokens = Math.max(0, event.usage.prompt_tokens ?? usage.inputTokens);
            usage.outputTokens = Math.max(0, event.usage.completion_tokens ?? usage.outputTokens);
          }
          const choice = event.choices?.[0];
          if (choice?.finish_reason) finishReason = choice.finish_reason;
          const delta = choice?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            content += delta;
            onDelta(delta);
          }
        } catch (error) {
          if (error instanceof LlmError) throw error;
          // Ignore malformed keep-alive/comment frames from the stream.
        }
        return false;
      };

      let done = false;
      while (!done) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf('\n');
          if (consumeLine(line)) {
            done = true;
            break;
          }
        }
      }
      if (!done && buffer.trim()) consumeLine(buffer);
      if (!content.trim()) throw new LlmError('DeepSeek stream returned empty content');

      return { content, finishReason, usage };
    } catch (error) {
      const partialUsage = resolveUsage();
      if (error instanceof LlmError) {
        if (!error.usage && partialUsage) error.usage = partialUsage;
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new LlmError('DeepSeek stream timed out', { retryable: true, usage: partialUsage });
      }
      throw new LlmError(`DeepSeek stream failed: ${error instanceof Error ? error.message : String(error)}`, {
        retryable: true,
        usage: partialUsage,
      });
    } finally {
      clearTimeout(timeout);
    }
  }

}
