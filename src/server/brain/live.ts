import { readFileSync } from 'node:fs';
import type { ZodType } from 'zod';
import type { Config } from '../config';
import type { AtelierBuildInput, BenchReplyInput, BrainResult, Brain, BrainPrompts, CoreProposalBuildInput, CoreProposalDraft, ReflectionInput, VisitTurnInput, WakeInput } from './types';
import type { BenchReplyResult, BrainUsage, VisitTurnResult } from '../../shared/types';
import { LlmClient, type ChatMessage } from './llm';
import { Ai3dClient } from '../ai3d';
import { providerConfigFromAppConfig, type ResolvedProviderConfig } from './providers';
import {
  benchReplySchema,
  coreProposalDraftSchema,
  extractJsonObject,
  formatZodError,
  identitySchema,
  reflectionResponseSchema,
  visitTurnSchema,
  wakeResponseSchema,
} from './schema';
import { buildBenchReplyPrompts, buildGenesisPrompts, buildVisitTurnPrompts } from './prompts';
import { buildCreationPrompts } from '../atelier';
import { buildCoreProposalPrompts } from '../proposal';
import { BrainValidationError, errorMessage } from './errors';

export class LiveBrain implements Brain {
  readonly mode = 'live' as const;
  readonly model: string;
  generateMesh?: Brain['generateMesh'];
  private readonly llm: LlmClient;
  private readonly provider: ResolvedProviderConfig;

  constructor(
    private readonly config: Config,
    providerOverride?: ResolvedProviderConfig,
    private readonly genesisWhisper?: string | null,
  ) {
    this.provider = providerOverride ?? providerConfigFromAppConfig(config);
    this.model = this.provider.model;
    this.llm = new LlmClient(this.provider);
    if (config.ai3dProvider !== 'off' && config.ai3dApiKey) {
      const client = new Ai3dClient({
        provider: config.ai3dProvider,
        apiKey: config.ai3dApiKey,
        baseUrl: config.ai3dBaseUrl || undefined,
        model: config.ai3dModel || undefined,
      });
      this.generateMesh = async ({ prompt }) => {
        const glb = await client.generate(prompt);
        return {
          data: glb.toString('base64'),
          usage: { inputTokens: Math.ceil(prompt.length / 4), outputTokens: 1000 },
          raw: '',
        };
      };
    }
  }

  async genesis(): Promise<BrainResult<import('../../shared/types').Identity>> {
    const prompts = buildGenesisPrompts(this.config.siteName, this.genesisWhisper);
    return this.requestWithRepair(prompts, identitySchema, 4096);
  }

  async wake(
    input: WakeInput,
    prompts: BrainPrompts,
  ): Promise<BrainResult<import('../../shared/types').WakeResponse>> {
    const images: string[] = [];
    if (this.provider.supportsVision) {
      for (const frame of input.gazeFrames ?? []) {
        try {
          const bytes = readFileSync(frame.filePath);
          images.push(`data:image/jpeg;base64,${bytes.toString('base64')}`);
        } catch {
          // If a frame file is missing, the creature simply wakes without that picture.
        }
      }
    }
    return this.requestWithRepair(prompts, wakeResponseSchema, 8192, images);
  }

  async reflect(
    _input: ReflectionInput,
    prompts: BrainPrompts,
  ): Promise<BrainResult<import('../../shared/types').ReflectionResponse>> {
    return this.requestWithRepair(prompts, reflectionResponseSchema, 4096);
  }

  async streamBuild(
    input: AtelierBuildInput,
    onDelta: (delta: string) => void,
  ): Promise<BrainResult<string>> {
    const prompts = buildCreationPrompts(input);
    const messages: ChatMessage[] = [
      { role: 'system', content: prompts.system },
      { role: 'user', content: prompts.user },
    ];
    const result = await this.llm.streamChat(
      messages,
      {
        maxTokens: input.kind === 'web' ? 8192 : 4096,
        jsonMode: input.kind === 'object',
        thinking: false,
      },
      onDelta,
    );
    const usage =
      result.usage.inputTokens + result.usage.outputTokens > 0
        ? result.usage
        : {
            inputTokens: Math.ceil((prompts.system.length + prompts.user.length) / 4),
            outputTokens: Math.ceil(result.content.length / 4),
          };
    return { data: result.content, usage, raw: result.content };
  }

  async proposeCore(input: CoreProposalBuildInput): Promise<BrainResult<CoreProposalDraft>> {
    const prompts = buildCoreProposalPrompts(input);
    return this.requestWithRepair(prompts, coreProposalDraftSchema, 20_000, [], false);
  }

  async benchReply(input: BenchReplyInput): Promise<BrainResult<BenchReplyResult>> {
    const prompts = buildBenchReplyPrompts(input);
    return this.requestWithRepair(prompts, benchReplySchema, 600, [], false);
  }

  async visitTurn(input: VisitTurnInput): Promise<BrainResult<VisitTurnResult>> {
    const prompts = buildVisitTurnPrompts(input);
    return this.requestWithRepair(prompts, visitTurnSchema, 600, [], false);
  }

  private async requestWithRepair<T>(
    prompts: BrainPrompts,
    schema: ZodType<T>,
    maxTokens: number,
    images: string[] = [],
    thinking = true,
  ): Promise<BrainResult<T>> {
    const messages: ChatMessage[] = [
      { role: 'system', content: prompts.system },
      {
        role: 'user',
        content:
          images.length > 0
            ? [
                { type: 'text' as const, text: prompts.user },
                {
                  type: 'text' as const,
                  text: 'The attached pictures were taken in your clearing just before this waking. They are what your eyes see; use them but remember a picture can miss small things.',
                },
                ...images.map((url) => ({
                  type: 'image_url' as const,
                  image_url: { url, detail: 'low' as const },
                })),
              ]
            : prompts.user,
      },
    ];
    const usage: BrainUsage = { inputTokens: 0, outputTokens: 0 };
    let raw = '';
    let lastValidationError = '';

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await this.llm.chat(messages, { maxTokens, thinking });
      usage.inputTokens += result.usage.inputTokens;
      usage.outputTokens += result.usage.outputTokens;
      raw = result.content;
      try {
        const json = extractJsonObject(result.content);
        const parsed = schema.parse(json);
        return { data: parsed, usage, raw };
      } catch (error) {
        lastValidationError =
          error && typeof error === 'object' && 'issues' in error
            ? formatZodError(error as Parameters<typeof formatZodError>[0])
            : errorMessage(error);
        if (attempt === 0) {
          messages.push({ role: 'assistant', content: result.content });
          messages.push({
            role: 'user',
            content: `Your previous reply was not valid for the required JSON schema: ${lastValidationError}. Reply again with only the corrected JSON object. Keep all required fields and use only allowed values.`,
          });
        }
      }
    }

    throw new BrainValidationError(
      `Model reply failed validation after one repair attempt: ${lastValidationError}`,
      usage,
      raw,
    );
  }
}
