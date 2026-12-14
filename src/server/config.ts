import { z } from 'zod';

export type BrainMode = 'live' | 'mock';
export type ThinkingEffort = 'low' | 'high' | 'max';

export interface Config {
  nodeEnv: string;
  host: string;
  port: number;
  publicUrl: string;
  dataDir: string;
  siteName: string;
  worldTz: string;
  brainMode: BrainMode;
  deepseekApiKey: string;
  deepseekBaseUrl: string;
  deepseekModel: string;
  thinkingEffort: ThinkingEffort;
  maxCallsPerHour: number;
  maxCallsPerDay: number;
  maxTokensPerDay: number;
  minEventWakeGapSeconds: number;
  maxPlanMinutes: number;
  maxSleepSeconds: number;
  contextTokenBudget: number;
  trustProxy: boolean;
  clientDist: string;
  eyesEnabled: boolean;
  gazeMinIntervalSeconds: number;
  sandboxDir: string;
  proposalTestsEnabled: boolean;
}

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  PUBLIC_URL: z.string().default(''),
  DATA_DIR: z.string().min(1).default('./data'),
  SITE_NAME: z.string().min(1).max(40).default('PopPop'),
  WORLD_TZ: z.string().min(1).default('America/Chicago'),
  BRAIN_MODE: z.enum(['live', 'mock']).default('live'),
  DEEPSEEK_API_KEY: z.string().default(''),
  DEEPSEEK_BASE_URL: z.string().url().default('https://api.deepseek.com'),
  DEEPSEEK_MODEL: z.string().min(1).default('deepseek-flash'),
  THINKING_EFFORT: z.enum(['low', 'high', 'max']).default('high'),
  MAX_CALLS_PER_HOUR: z.coerce.number().int().min(0).default(24),
  MAX_CALLS_PER_DAY: z.coerce.number().int().min(0).default(200),
  MAX_TOKENS_PER_DAY: z.coerce.number().int().min(0).default(2_000_000),
  MIN_EVENT_WAKE_GAP_SECONDS: z.coerce.number().int().min(0).default(90),
  MAX_PLAN_MINUTES: z.coerce.number().int().min(1).max(120).default(20),
  MAX_SLEEP_SECONDS: z.coerce.number().int().min(60).max(86_400).default(28_800),
  CONTEXT_TOKEN_BUDGET: z.coerce.number().int().min(1000).default(12_000),
  TRUST_PROXY: z.enum(['0', '1', 'true', 'false']).default('0'),
  CLIENT_DIST: z.string().default('dist/client'),
  EYES_ENABLED: z.enum(['0', '1', 'true', 'false']).default('1'),
  GAZE_MIN_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(3600).default(240),
  SANDBOX_DIR: z.string().optional(),
  PROPOSAL_TESTS_ENABLED: z.enum(['0', '1', 'true', 'false']).default('0'),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  const e = parsed.data;

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: e.WORLD_TZ }).format();
  } catch {
    throw new Error(`Invalid WORLD_TZ: ${e.WORLD_TZ}`);
  }

  if (e.BRAIN_MODE === 'live' && !e.DEEPSEEK_API_KEY.trim()) {
    throw new Error(
      'DEEPSEEK_API_KEY is required when BRAIN_MODE=live. Set it in .env or use BRAIN_MODE=mock.',
    );
  }

  return {
    nodeEnv: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    publicUrl: e.PUBLIC_URL,
    dataDir: e.DATA_DIR,
    siteName: e.SITE_NAME,
    worldTz: e.WORLD_TZ,
    brainMode: e.BRAIN_MODE,
    deepseekApiKey: e.DEEPSEEK_API_KEY,
    deepseekBaseUrl: e.DEEPSEEK_BASE_URL.replace(/\/$/, ''),
    deepseekModel: e.DEEPSEEK_MODEL,
    thinkingEffort: e.THINKING_EFFORT,
    maxCallsPerHour: e.MAX_CALLS_PER_HOUR,
    maxCallsPerDay: e.MAX_CALLS_PER_DAY,
    maxTokensPerDay: e.MAX_TOKENS_PER_DAY,
    minEventWakeGapSeconds: e.MIN_EVENT_WAKE_GAP_SECONDS,
    maxPlanMinutes: e.MAX_PLAN_MINUTES,
    maxSleepSeconds: e.MAX_SLEEP_SECONDS,
    contextTokenBudget: e.CONTEXT_TOKEN_BUDGET,
    trustProxy: e.TRUST_PROXY === '1' || e.TRUST_PROXY === 'true',
    clientDist: e.CLIENT_DIST,
    eyesEnabled: e.EYES_ENABLED === '1' || e.EYES_ENABLED === 'true',
    gazeMinIntervalSeconds: e.GAZE_MIN_INTERVAL_SECONDS,
    sandboxDir: e.SANDBOX_DIR?.trim() || `${e.DATA_DIR.replace(/\/$/, '')}/sandbox`,
    proposalTestsEnabled: e.PROPOSAL_TESTS_ENABLED === '1' || e.PROPOSAL_TESTS_ENABLED === 'true',
  };
}
