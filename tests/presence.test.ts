import { describe, expect, it } from 'vitest';
import type { VisitorWisp } from '../src/shared/types';
import { arrivalNotice, isAnonymousWispName, newVisitorIds, watcherSummary } from '../src/client/lib/presence';

const wisp = (id: string, name: string): VisitorWisp => ({ id, name, color: '#ffe08a', x: 0, z: 4, yaw: 0 });

describe('watcherSummary', () => {
  it('handles an empty clearing and being alone', () => {
    expect(watcherSummary([], 0)).toBe('only the wind is watching');
    expect(watcherSummary([], 1)).toBe('just you, for now');
    expect(watcherSummary([], 3)).toBe('3 watching');
  });

  it('names one other visitor', () => {
    expect(watcherSummary([wisp('a', 'Clover Wanderer')], 2)).toBe('Clover Wanderer is here too');
  });

  it('leads with a signed-in name over anonymous wanderers', () => {
    const others = [wisp('a', 'Mist Wanderer'), wisp('b', 'Cody'), wisp('c', 'Dusk Wanderer')];
    expect(watcherSummary(others, 4)).toBe('Cody + 2 watching');
  });

  it('truncates very long names', () => {
    const text = watcherSummary([wisp('a', 'Bartholomew the Magnificent'), wisp('b', 'x')], 3);
    expect(text).toMatch(/^Bartholomew the… \+ 1 watching$/);
  });
});

describe('newVisitorIds', () => {
  it('skips the initial batch, then reports only unseen ids', () => {
    const seen = new Set<string>();
    expect(newVisitorIds(seen, [wisp('a', 'A'), wisp('b', 'B')], false)).toEqual([]);
    seen.add('a').add('b');
    expect(newVisitorIds(seen, [wisp('a', 'A'), wisp('b', 'B'), wisp('c', 'C')], true)).toEqual(['c']);
    seen.add('c');
    // A visitor leaving and coming back with the same id is not re-announced.
    expect(newVisitorIds(seen, [wisp('c', 'C')], true)).toEqual([]);
  });
});

describe('arrivalNotice', () => {
  it('is quiet when nobody arrived and collapses bursts', () => {
    expect(arrivalNotice([])).toBeNull();
    expect(arrivalNotice([wisp('a', 'Clover Wanderer')])).toBe('Clover Wanderer drifted into the clearing.');
    expect(arrivalNotice([wisp('a', 'Fern Wanderer'), wisp('b', 'Cody')])).toBe('Fern Wanderer and 1 more drifted into the clearing.');
  });
});

describe('isAnonymousWispName', () => {
  it('recognises server-generated wanderer names', () => {
    expect(isAnonymousWispName('Thimble Wanderer')).toBe(true);
    expect(isAnonymousWispName('Cody')).toBe(false);
  });
});
