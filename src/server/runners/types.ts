import type { Config } from '../config';
import type { Db } from '../db';
import type { Brain } from '../brain/types';
import type { BudgetGuard } from '../budget';
import type { BrainUsage, LiveAtelierState } from '../../shared/types';

export interface RunnerDeps {
  config: Config;
  db: Db;
  brain: Brain;
  budget: BudgetGuard;
  recordUsage: (kind: string, usage: BrainUsage, now: Date) => void;
  recordErrorUsage: (kind: string, error: unknown, now: Date) => void;
  broadcastSnapshot: () => void;
  broadcastAtelier: (state: LiveAtelierState) => void;
  captureGaze: () => Promise<void>;
  log: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
}
