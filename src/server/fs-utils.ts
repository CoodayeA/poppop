import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Atomically writes a file via a temporary sibling file and rename so concurrent
 * readers/pollers never observe half-written JSON or image data.
 */
export function atomicWriteFile(filePath: string, content: string | Buffer): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
  writeFileSync(tmp, content);
  renameSync(tmp, filePath);
}
