import { describe, expect, it } from 'vitest';
import { selectMemories } from '../src/server/brain/context';
import type { MemoryRow } from '../src/server/repo';

const day = (iso: string, text: string, importance: number, lastRecalledAt: string | null = null): MemoryRow => ({
  id: Math.random(),
  ts: iso,
  text,
  importance,
  kind: 'experience',
  lastRecalledAt,
});

describe('memory salience', () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  it('prefers important, recent, relevant and novel memories', () => {
    const memories = [
      day('2026-12-14T11:00:00Z', 'A visitor brought berries to the offering stone.', 0.7),
      day('2026-11-01T11:00:00Z', 'A visitor brought berries to the offering stone.', 0.7),
      day('2026-12-14T11:00:00Z', 'I watched the pond at dusk.', 0.2),
      day('2026-12-14T11:00:00Z', 'The pond is a good listener.', 0.85, '2026-12-14T11:30:00Z'),
    ];
    const selected = selectMemories(memories, 'visitor berries offering stone', now, 3);
    expect(selected[0].text).toContain('berries');
    expect(selected[0].ts).toBe('2026-12-14T11:00:00Z');
    expect(selected.some((m) => m.text === 'I watched the pond at dusk.')).toBe(false);
  });

  it('limits result count', () => {
    const memories = Array.from({ length: 20 }, (_, i) =>
      day('2026-12-14T11:00:00Z', `memory ${i}`, i / 20),
    );
    expect(selectMemories(memories, '', now, 5)).toHaveLength(5);
  });
});
