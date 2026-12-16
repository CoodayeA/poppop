import { z } from 'zod';

export type BrainMode = 'live' | 'mock';
export type ThinkingEffort = 'low' | 'high' | 'max';
export type DeploymentMode = 'single' | 'multi';

export interface Config {
  nodeEnv: string;
  host: string;
  port: number;
  publicUrl: string;
  dataDir: string;
  siteName: string;
  worldTz: string;
  deploymentMode: DeploymentMode;
  flagshipOnboarding: boolean;
  masterEncryptionKey: string;
  allowPrivateLlmUrls: boolean;
  maxClearingsPerUser: number;
  maxHostedClearings: number;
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
  eyesServiceUrl: string;
  gazeMinIntervalSeconds: number;
  sandboxDir: string;
  proposalsEnabled: boolean;
  proposalTestsEnabled: boolean;
  ownerName: string;
  federationEnabled: boolean;
  federationRelayServerEnabled: boolean;
  federationRelayUrl: string;
  federationDirectoryUrl: string;
  federationAllowLocalhost: boolean;
  /** Operator opt-in for /api/dev/* agent control endpoints (state, wake trigger, wake injection). */
  devApiEnabled: boolean;
  /** Text-to-3D generation provider for creature "mesh" creations. 'off' falls back to primitives. */
  ai3dProvider: 'off' | 'meshy' | 'tripo';
  ai3dApiKey: string;
  ai3dBaseUrl: string;
  ai3dModel: string;
  /** Autonomous mesh builds PopPop may spend per clearing per UTC day (0 disables paid mesh). */
  meshDailyAllowance: number;
}

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  PUBLIC_URL: z.string().default(''),
  DATA_DIR: z.string().min(1).default('./data'),
  SITE_NAME: z.string().min(1).max(40).default('PopPop'),
  WORLD_TZ: z.string().min(1).default('America/Chicago'),
  DEPLOYMENT_MODE: z.enum(['single', 'multi']).default('single'),
  FLAGSHIP_ONBOARDING: z.enum(['0', '1', 'true', 'false']).default('0'),
  MASTER_ENCRYPTION_KEY: z.string().default(''),
  ALLOW_PRIVATE_LLM_URLS: z.enum(['0', '1', 'true', 'false']).default('0'),
  MAX_CLEARINGS_PER_USER: z.coerce.number().int().min(1).max(20).default(3),
  MAX_HOSTED_CLEARINGS: z.coerce.number().int().min(1).max(1000).default(100),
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
  EYES_SERVICE_URL: z.string().default(''),
  GAZE_MIN_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(3600).default(240),
  SANDBOX_DIR: z.string().optional(),
  PROPOSALS_ENABLED: z.enum(['0', '1', 'true', 'false']).default('0'),
  PROPOSAL_TESTS_ENABLED: z.enum(['0', '1', 'true', 'false']).default('0'),
  OWNER_NAME: z.string().trim().min(1).max(40).default('the caretaker'),
  FEDERATION_ENABLED: z.enum(['0', '1', 'true', 'false']).default('1'),
  FEDERATION_RELAY_SERVER_ENABLED: z.enum(['0', '1', 'true', 'false']).optional(),
  FEDERATION_RELAY_URL: z.string().default(''),
  FEDERATION_DIRECTORY_URL: z.string().default(''),
  FEDERATION_ALLOW_LOCALHOST: z.enum(['0', '1', 'true', 'false']).default('0'),
  DEV_API_ENABLED: z.enum(['0', '1', 'true', 'false']).default('0'),
  AI3D_PROVIDER: z.enum(['off', 'meshy', 'tripo']).default('off'),
  AI3D_API_KEY: z.string().default(''),
  AI3D_BASE_URL: z.string().default(''),
  AI3D_MODEL: z.string().default(''),
  AI3D_DAILY_ALLOWANCE: z.coerce.number().int().min(0).max(200).default(0),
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

  if (e.BRAIN_MODE === 'live' && e.DEPLOYMENT_MODE === 'single' && !e.DEEPSEEK_API_KEY.trim()) {
    throw new Error(
      'DEEPSEEK_API_KEY is required when BRAIN_MODE=live in single mode. Set it in .env or use DEPLOYMENT_MODE=multi / BRAIN_MODE=mock.',
    );
  }

  if (e.DEPLOYMENT_MODE === 'multi' && e.MASTER_ENCRYPTION_KEY.trim().length < 32) {
    throw new Error(
      'MASTER_ENCRYPTION_KEY (at least 32 characters) is required when DEPLOYMENT_MODE=multi.',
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
    deploymentMode: e.DEPLOYMENT_MODE,
    flagshipOnboarding: e.FLAGSHIP_ONBOARDING === '1' || e.FLAGSHIP_ONBOARDING === 'true',
    masterEncryptionKey: e.MASTER_ENCRYPTION_KEY.trim(),
    allowPrivateLlmUrls: e.ALLOW_PRIVATE_LLM_URLS === '1' || e.ALLOW_PRIVATE_LLM_URLS === 'true',
    maxClearingsPerUser: e.MAX_CLEARINGS_PER_USER,
    maxHostedClearings: e.MAX_HOSTED_CLEARINGS,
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
    eyesServiceUrl: e.EYES_SERVICE_URL.trim().replace(/\/$/, ''),
    gazeMinIntervalSeconds: e.GAZE_MIN_INTERVAL_SECONDS,
    sandboxDir: e.SANDBOX_DIR?.trim() || `${e.DATA_DIR.replace(/\/$/, '')}/sandbox`,
    proposalsEnabled: e.PROPOSALS_ENABLED === '1' || e.PROPOSALS_ENABLED === 'true',
    proposalTestsEnabled: e.PROPOSAL_TESTS_ENABLED === '1' || e.PROPOSAL_TESTS_ENABLED === 'true',
    ownerName: e.OWNER_NAME,
    federationEnabled: e.FEDERATION_ENABLED === '1' || e.FEDERATION_ENABLED === 'true',
    federationRelayServerEnabled: e.FEDERATION_RELAY_SERVER_ENABLED !== undefined
      ? (e.FEDERATION_RELAY_SERVER_ENABLED === '1' || e.FEDERATION_RELAY_SERVER_ENABLED === 'true')
      : e.DEPLOYMENT_MODE === 'multi',
    federationRelayUrl: e.FEDERATION_RELAY_URL.trim().replace(/\/$/, ''),
    federationDirectoryUrl: e.FEDERATION_DIRECTORY_URL.trim().replace(/\/$/, ''),
    federationAllowLocalhost: e.FEDERATION_ALLOW_LOCALHOST === '1' || e.FEDERATION_ALLOW_LOCALHOST === 'true',
    devApiEnabled: e.DEV_API_ENABLED === '1' || e.DEV_API_ENABLED === 'true',
    ai3dProvider: e.AI3D_PROVIDER,
    ai3dApiKey: e.AI3D_API_KEY.trim(),
    ai3dBaseUrl: e.AI3D_BASE_URL.trim().replace(/\/$/, ''),
    ai3dModel: e.AI3D_MODEL.trim(),
    meshDailyAllowance: e.AI3D_DAILY_ALLOWANCE,
  };
}
