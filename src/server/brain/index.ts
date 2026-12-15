import type { Config } from '../config';
import type { Brain } from './types';
import { LiveBrain } from './live';
import { MockBrain } from './mock';
import type { ResolvedProviderConfig } from './providers';

export function createBrain(
  config: Config,
  providerOverride?: ResolvedProviderConfig,
  genesisWhisper?: string | null,
): Brain {
  const mode = providerOverride?.mode ?? config.brainMode;
  return mode === 'mock'
    ? new MockBrain()
    : new LiveBrain(config, providerOverride, genesisWhisper);
}
