import { rmSync } from 'node:fs';
import path from 'node:path';
import * as repo from '../repo';
import { errorMessage } from '../brain/errors';
import { GazeService } from '../gaze';
import { MAX_GAZE_FRAMES } from '../../shared/catalog';
import type { RunnerDeps } from './types';

export class GazeRunner {
  private readonly service: GazeService | null;
  private busy = false;

  constructor(
    private readonly deps: RunnerDeps,
    private readonly pathPrefix = '',
  ) {
    this.service = deps.config.eyesEnabled ? new GazeService(deps.config) : null;
  }

  isEnabled(): boolean {
    return this.service !== null;
  }

  async capture(): Promise<void> {
    if (!this.service || this.busy) return;
    if (!repo.getCreature(this.deps.db)) return;
    this.busy = true;
    try {
      const captures = await this.service.capture(this.pathPrefix);
      if (captures.length === 0) return;
      const ts = new Date().toISOString();
      for (const capture of captures) {
        repo.addGazeFrame(this.deps.db, {
          angle: capture.angle,
          filePath: capture.filePath,
          caption: capture.caption,
          ts,
        });
      }
      // Keep only the most recent frames; old screenshots would otherwise grow the data directory forever.
      for (const frame of repo.listGazeRecords(this.deps.db, 200).slice(MAX_GAZE_FRAMES)) {
        repo.deleteGazeRecord(this.deps.db, frame.id);
        rmSync(path.join(this.deps.config.dataDir, frame.filePath), { force: true });
      }
      this.deps.broadcastSnapshot();
    } catch (error) {
      this.deps.warn('eyes failed:', errorMessage(error));
    } finally {
      this.busy = false;
    }
  }

  close(): Promise<void> {
    return this.service ? this.service.close() : Promise.resolve();
  }
}
