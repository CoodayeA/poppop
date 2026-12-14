import type { Config } from '../config';
import type { Brain } from './types';
import { LiveBrain } from './live';
import { MockBrain } from './mock';

export function createBrain(config: Config): Brain {
  return config.brainMode === 'mock' ? new MockBrain() : new LiveBrain(config);
}
