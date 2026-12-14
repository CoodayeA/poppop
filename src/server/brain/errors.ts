import type { BrainUsage } from '../../shared/types';

export class BrainValidationError extends Error {
  usage: BrainUsage;
  raw: string | undefined;
  constructor(message: string, usage: BrainUsage = { inputTokens: 0, outputTokens: 0 }, raw?: string) {
    super(message);
    this.name = 'BrainValidationError';
    this.usage = usage;
    this.raw = raw;
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
