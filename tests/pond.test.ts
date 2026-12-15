import { describe, expect, it, vi } from 'vitest';
import { LiveState } from '../src/client/lib/live';
import { LivingPond } from '../src/client/scene/living-pond';
import { pondSpeciesForSky } from '../src/shared/pond';
import { computeSky, FRONT_MS, weatherForSlot } from '../src/shared/world-clock';
import { listLandscapeFinds, settleLandscape } from '../src/server/landscape';
import { settleActivity } from '../src/server/activities';
import { assembleWakeContext } from '../src/server/brain/context';
import * as repo from '../src/server/repo';
import { makeRuntime, validIdentity } from './helpers';

const ctx = { seed: 12345, biome: 'meadow' as const, timezone: 'UTC' };

describe('sleeping pond', () => {
  it('suppresses its late socket echo after HTTP timeout while immediately showing identified peers', () => {
    const live = new LiveState(), callback = vi.fn();
    live.subscribeNudge(callback);
    const finish = live.beginLocalNudge('ripple', 'local-one');
    const event = { id: 91, kind: 'ripple' as const, visitorName: null, createdAt: '2026-01-01T00:00:00Z', requestId: 'local-one' };
    live.emitNudge('ripple', { ...event, id: 92, requestId: 'peer-one' });
    expect(callback).toHaveBeenCalledTimes(2);
    finish();
    live.emitNudge('ripple', event);
    expect(callback).toHaveBeenCalledTimes(2);
    live.resetNudges();
    live.emitNudge('ripple', event);
    expect(callback).toHaveBeenCalledTimes(3);
  });

  it('shows an arrival disturbance at every cycle offset, including ice, without a false fish', () => {
    for (const frozen of [false, true]) {
      for (let arrival = 0; arrival < 22000; arrival += 1000) {
        const pond = new LivingPond(123);
        pond.setFrozen(frozen);
        if (frozen) pond.setSpecies(null);
        pond.update(arrival);
        const ring = pond.root.getObjectByName('pond-disturbance');
        expect(ring?.visible).toBe(true);
        if (frozen) {
          expect(pond.sighting(arrival)).toBeNull();
          pond.update(arrival + 22000);
          expect(ring?.visible).toBe(true);
          expect(pond.sighting(arrival + 22000)).toBeNull();
        }
      }
    }
  });

  it('reconciles immediate local feedback with either delivery order and disconnected success', () => {
    for (const order of ['socket-first', 'response-first', 'no-socket']) {
      const live = new LiveState(), callback = vi.fn();
      live.subscribeNudge(callback);
      const finish = live.beginLocalNudge('ripple');
      expect(callback).toHaveBeenCalledTimes(1);
      const event = { id: 91, kind: 'ripple' as const, visitorName: null, createdAt: '2026-01-01T00:00:00Z' };
      if (order === 'socket-first') live.emitNudge('ripple', event);
      finish(event);
      if (order === 'response-first') live.emitNudge('ripple', event);
      expect(callback).toHaveBeenCalledTimes(1);
    }
  });

  it('does not swallow peers during simultaneous requests, rejection, or a world switch', () => {
    const live = new LiveState(), callback = vi.fn();
    live.subscribeNudge(callback);
    const a = live.beginLocalNudge('ripple'), b = live.beginLocalNudge('ripple');
    const event = (id: number) => ({ id, kind: 'ripple' as const, visitorName: null, createdAt: '2026-01-01T00:00:00Z' });
    live.emitNudge('ripple', event(1));
    live.emitNudge('ripple', event(2));
    a(event(1));
    a(event(1));
    b();
    expect(callback).toHaveBeenCalledTimes(3);
    expect(callback.mock.calls[2][1].id).toBe(2);
    const stale = live.beginLocalNudge('ripple');
    live.resetNudges();
    stale(event(3));
    live.emitNudge('ripple', event(3));
    expect(callback).toHaveBeenCalledTimes(5);
  });

  it('responds immediately, repeats locally and never invents an iced-over fish', () => {
    const pond = new LivingPond(123);
    pond.setSpecies('moonfin');
    pond.leap(1000, 'nudge:1', 'moonfin');
    pond.update(1200);
    expect(pond.sighting(1200)?.key).toBe('moonfin:nudge:1');
    pond.leap(1300, 'local:2', 'moonfin');
    expect(pond.sighting(1500)?.key).toBe('moonfin:local:2');
    pond.setFrozen(true);
    pond.leap(2000, 'nudge:3');
    expect(pond.sighting(2200)).toBeNull();
    const sky = computeSky(ctx, 248000 * FRONT_MS);
    expect(pondSpeciesForSky({ ...sky, pondFrozen: true })).toBeNull();
  });

  it('broadcasts one accepted ripple to both viewers without a wake or a reward', () => {
    const { db, runtime, hub } = makeRuntime();
    const a = vi.fn(), b = vi.fn();
    hub.add({ readyState: 1, send: a });
    hub.add({ readyState: 1, send: b });
    const wake = vi.spyOn(runtime.brain, 'wake');
    try {
      const nudge = runtime.sendNudge({ kind: 'ripple', actorKey: 'one', now: new Date('2026-08-11T20:00:00Z') });
      expect(nudge.pondSpecies).toBeDefined();
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);
      expect(a.mock.calls).toEqual(b.mock.calls);
      expect(wake).not.toHaveBeenCalled();
      expect(db.prepare('SELECT * FROM activity_outcomes').all()).toHaveLength(0);
      const live = new LiveState(), callback = vi.fn();
      live.subscribeNudge(callback);
      live.emitNudge('ripple', nudge);
      live.emitNudge('ripple', nudge);
      expect(callback).toHaveBeenCalledTimes(1);
      live.resetNudges();
      live.emitNudge('ripple', nudge);
      expect(callback).toHaveBeenCalledTimes(2);
    } finally { db.close(); }
  });

  it('leaves physical evidence and discovers it only through a completed outing in reach', () => {
    const { db, config } = makeRuntime();
    const creature = repo.saveCreature(db, validIdentity());
    let slot = 248000;
    while (slot < 249000 && weatherForSlot(ctx, slot).condition !== 'storm') slot++;
    const end = slot * FRONT_MS + 10000;
    try {
      settleLandscape(db, ctx, end);
      expect(listLandscapeFinds(db)[0].ownerId).toBeNull();
      const context = (place: 'old_tree' | 'hollow') => assembleWakeContext({ db, config, creature, now: new Date(end), state: { place, mood: 'calm', weather: 'rain', watchers: 0 } });
      expect(context('hollow').input.nearbyFinds).toHaveLength(0);
      expect(context('old_tree').input.nearbyFinds).toHaveLength(1);
      expect(context('old_tree').input.events.some(e => e.kind === 'landscape_trace')).toBe(false);
      settleActivity(db, ctx, { type: 'forage', startMs: end, endMs: end + 1000, place: 'garden' }, 1, 0);
      expect(listLandscapeFinds(db)[0].ownerId).toBeNull();
      const act = { type: 'forage' as const, startMs: end, endMs: end + 2000, place: 'old_tree' as const };
      settleActivity(db, ctx, act, 2, 0);
      settleActivity(db, ctx, act, 2, 0);
      expect(listLandscapeFinds(db)[0]).toMatchObject({ ownerId: creature.id, place: 'hollow' });
      expect(repo.listMemories(db).filter(m => m.text.includes('blue glass branch'))).toHaveLength(1);
      expect(repo.listMemories(db).some(m => m.text.includes('I did not see'))).toBe(true);
    } finally { db.close(); }
  });
});
