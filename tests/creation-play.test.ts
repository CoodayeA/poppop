import { describe, expect, it } from 'vitest';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { backfillLegacyCreationBehaviors, openMemoryDb, type Db } from '../src/server/db';
import { Hub } from '../src/server/hub';
import * as repo from '../src/server/repo';
import { Runtime } from '../src/server/runtime';
import { buildApp } from '../src/server/server';
import { buildWakeSystemPrompt, buildWakeUserPrompt } from '../src/server/brain/prompts';
import { wakeResponseSchema } from '../src/server/brain/schema';
import { resolvePlan } from '../src/server/sim';
import { validateObjectCreation } from '../src/server/atelier';
import {
  CreationWorld,
  autoAimDirection,
  parseTraits,
  resolveCreationBehavior,
} from '../src/server/creation-runtime';
import {
  creationVerbs,
  inferTraitsFromPrompt,
  type CreationLiveEvent,
  type WorldEntity,
} from '../src/shared/interactive';
import { synthesizePrompt3D } from '../src/shared/prompt-3d';
import { MCP_TOOLS } from '../tools/mcp-server';
import { makeRuntime, testConfig } from './helpers';

function hitTestWorld(db: Db) {
  const live: CreationLiveEvent[] = [];
  const entityBatches: WorldEntity[][] = [];
  const popHits: { entityId: number; label: string }[] = [];
  const playHits: { targetId: number | null; points: number; label: string; reaction: string }[] = [];
  let popPos = { x: 100, z: 100 };
  const world = new CreationWorld(
    {
      db,
      landRadius: () => 30,
      getPopPosition: () => popPos,
      broadcastLive: (event) => live.push(event),
      broadcastEntities: (entities) => entityBatches.push(entities),
      onPopHit: (hit) => popHits.push({ entityId: hit.entityId, label: hit.label }),
      onPopPlayHit: (_playId, hit) => playHits.push(hit),
      log: () => undefined,
    },
    () => 0.5,
  );
  return {
    world,
    live,
    entityBatches,
    popHits,
    playHits,
    setPop: (x: number, z: number) => {
      popPos = { x, z };
    },
  };
}

describe('interactive conjuring: schema, inference and validation', () => {
  it('infers playable slingshot and target behaviour from plain prompts', () => {
    const sling = inferTraitsFromPrompt('an acorn slingshot');
    const launcher = sling.traits.find((trait) => trait.type === 'launcher');
    expect(launcher).toBeTruthy();
    if (launcher && launcher.type === 'launcher') {
      expect(launcher.projectile.shape).toBe('acorn');
      expect(launcher.parts?.pouch).toBe('pouch');
      expect(launcher.maxSpeed).toBeGreaterThan(launcher.minSpeed);
    }
    expect(sling.parts.pouch).toBeTruthy();
    expect(sling.parts.bandL).toBeTruthy();

    const fire = inferTraitsFromPrompt('a slingshot that shoots fireballs');
    const fireLauncher = fire.traits.find((trait) => trait.type === 'launcher');
    expect(fireLauncher && fireLauncher.type === 'launcher' ? fireLauncher.projectile.shape : null).toBe('star');

    const target = inferTraitsFromPrompt('a red bullseye target');
    expect(target.traits.some((trait) => trait.type === 'target')).toBe(true);

    const chime = inferTraitsFromPrompt('a hanging garden chime');
    expect(chime.traits.some((trait) => trait.type === 'instrument')).toBe(true);

    const lamp = inferTraitsFromPrompt('a glowing lantern');
    expect(lamp.traits.some((trait) => trait.type === 'toggle')).toBe(true);

    const plain = inferTraitsFromPrompt('a quiet mossy stone');
    expect(plain.traits).toEqual([]);
  });

  it('synthesizes real named parts for a slingshot prompt', () => {
    const { spec } = synthesizePrompt3D('a wooden slingshot that shoots acorns');
    const parts = new Set(spec.shapes.map((shape) => shape.part).filter(Boolean));
    expect(parts.has('pouch')).toBe(true);
    expect(parts.has('fork')).toBe(true);
    expect(parts.has('bandL')).toBe(true);
    expect(parts.has('bandR')).toBe(true);
    const target = synthesizePrompt3D('a tin can target');
    expect(target.spec.shapes.some((shape) => shape.part === 'target')).toBe(true);
  });

  it('validates, clamps and rejects malformed traits', () => {
    const ok = parseTraits([
      {
        type: 'launcher',
        projectile: { shape: 'acorn', color: '#8f6544', size: 5 },
        minSpeed: 999,
        maxSpeed: 9999,
        cooldownMs: 1,
        spread: 500,
        gravityScale: 99,
        ammo: 3,
      },
      { type: 'rule', on: 'hit', effects: [{ type: 'burst', color: '#f1c46b', count: 100 }] },
    ]);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      const launcher = ok.traits[0];
      expect(launcher.type).toBe('launcher');
      if (launcher.type === 'launcher') {
        expect(launcher.maxSpeed).toBeLessThanOrEqual(24);
        expect(launcher.cooldownMs).toBeGreaterThanOrEqual(150);
        expect(launcher.projectile.size).toBeLessThanOrEqual(0.8);
      }
      const rule = ok.traits[1];
      expect(rule.type === 'rule' && rule.effects[0].type === 'burst' ? rule.effects[0].count : 0).toBeLessThanOrEqual(30);
    }
    expect(parseTraits([{ type: 'launcher' }]).ok).toBe(false);
    expect(parseTraits([{ type: 'nonsense' }]).ok).toBe(false);
    // Duplicate archetype traits are refused.
    const dupe = parseTraits([
      { type: 'toggle', initialOn: true },
      { type: 'toggle', initialOn: false },
    ]);
    expect(dupe.ok).toBe(false);
    // Too many traits are refused.
    expect(
      parseTraits(Array.from({ length: 6 }, () => ({ type: 'rule', on: 'hit', effects: [{ type: 'sound', timbre: 'bell' }] }))).ok,
    ).toBe(false);
  });

  it('keeps llm object replies with traits/parts valid and strips them from the appearance data', () => {
    const spec = synthesizePrompt3D('a slingshot').spec;
    const checked = validateObjectCreation(
      JSON.stringify({
        ...spec,
        traits: [
          {
            type: 'launcher',
            projectile: { shape: 'acorn', color: '#8f6544', size: 0.22 },
            minSpeed: 4.5,
            maxSpeed: 15,
            cooldownMs: 420,
            spread: 4,
            gravityScale: 0.85,
            ammo: null,
            parts: { pouch: 'pouch', band: 'bandL', muzzle: 'pouch' },
          },
        ],
        parts: { pouch: { shape: 'pouch' } },
        collider: { type: 'sphere', radius: 0.6 },
      }),
    );
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.traits?.[0]?.type).toBe('launcher');
      expect(JSON.parse(checked.data).traits).toBeUndefined();
      expect(JSON.parse(checked.data).shapes.length).toBeGreaterThan(0);
    }
  });

  it('keeps behaviour when a pure inference has no traits', () => {
    const behaviour = resolveCreationBehavior({ prompt: 'a quiet mossy stone', spec: synthesizePrompt3D('a mossy stone').spec });
    expect(behaviour.traits).toEqual([]);
    expect(behaviour.collider.type).toBe('sphere');
    expect(creationVerbs(behaviour.traits)).toEqual([]);
  });
});

describe('authoritative interaction runtime', () => {
  it('fires a slingshot with cooldown/ammo enforcement, callback hooks and rules', () => {
    const db = openMemoryDb();
    try {
      const behavior = resolveCreationBehavior({
        prompt: 'an acorn slingshot',
        spec: synthesizePrompt3D('an acorn slingshot').spec,
        traits: [
          {
            type: 'launcher',
            projectile: { shape: 'acorn', color: '#8f6544', size: 0.3 },
            minSpeed: 5,
            maxSpeed: 12,
            cooldownMs: 1000,
            spread: 0,
            gravityScale: 0.6,
            ammo: 2,
          },
          { type: 'rule', on: 'fire', effects: [{ type: 'sound', timbre: 'bell' }, { type: 'score', amount: 1 }] },
        ] as never,
      });
      const record = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'Acorn Slingshot',
        description: 'test',
        accent: '#c98a3c',
        anchor: { place: 'garden', offsetX: 0, offsetY: 0, offsetZ: 0 },
        data: JSON.stringify(synthesizePrompt3D('an acorn slingshot').spec),
        createdBy: 'ip:test',
        traits: behavior.traits,
        parts: behavior.parts,
        collider: behavior.collider,
        state: behavior.state,
      });
      const harness = hitTestWorld(db);
      try {
        const first = harness.world.interact({
          creationId: record.id,
          verb: 'fire',
          params: { pull: 1, yaw: 0, pitch: 0.4 },
          actorKey: 'ip:test',
          actorName: 'Mira',
          nowMs: 1_000_000,
        });
        expect(first.ok).toBe(true);
        expect(first.spawned?.length).toBe(1);
        expect(first.state.ammoRemaining).toBe(1);
        expect(first.state.score).toBe(1);
        expect(first.state.shots).toBe(1);
        expect(harness.world.getEntityCount()).toBe(1);
        const entity = first.spawned![0];
        expect(entity.visual.shape).toBe('acorn');
        expect(entity.vx).toBeCloseTo(0, 2);
        expect(entity.vz).toBeGreaterThan(5);
        expect(entity.vy).toBeGreaterThan(1);
        expect(harness.live.some((event) => event.kind === 'use' && event.verb === 'fire')).toBe(true);
        expect(harness.live.some((event) => event.kind === 'fx' && event.fx === 'sound' && event.timbre === 'bell')).toBe(true);

        // Cooldown blocks an immediate second shot.
        let cooldown: unknown = null;
        try {
          harness.world.interact({
            creationId: record.id,
            verb: 'fire',
            actorKey: 'ip:test',
            actorName: 'Mira',
            nowMs: 1_000_500,
          });
        } catch (error) {
          cooldown = error;
        }
        expect((cooldown as { code?: string; status?: number })?.code).toBe('cooldown');
        expect((cooldown as { status?: number })?.status).toBe(429);

        // After the cooldown, the second shot consumes the last acorn.
        harness.world.interact({
          creationId: record.id,
          verb: 'fire',
          params: { pull: 0.2, yaw: 0, pitch: 0.2 },
          actorKey: 'ip:test',
          actorName: 'Mira',
          nowMs: 1_001_100,
        });
        const persisted = repo.getCreationRecord(db, record.id)!;
        expect(persisted.state.ammoRemaining).toBe(0);
        let empty: unknown = null;
        try {
          harness.world.interact({
            creationId: record.id,
            verb: 'fire',
            actorKey: 'ip:test',
            actorName: 'Mira',
            nowMs: 1_010_000,
          });
        } catch (error) {
          empty = error;
        }
        expect((empty as { code?: string })?.code).toBe('empty');

        // Reload refills it.
        const reloaded = harness.world.interact({
          creationId: record.id,
          verb: 'reload',
          actorKey: 'ip:test',
          actorName: 'Mira',
          nowMs: 1_011_000,
        });
        expect(reloaded.state.ammoRemaining).toBe(2);
      } finally {
        harness.world.stop();
      }
    } finally {
      db.close();
    }
  });

  it('flies a projectile into a target, scores, applies hit rules and lets PopPop play too', () => {
    const db = openMemoryDb();
    try {
      // Launcher at world origin, target 3 units down +Z with a hit rule that bursts and adds score.
      const launcher = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'Acorn Slingshot',
        description: '',
        accent: '#c98a3c',
        anchor: { place: 'garden', offsetX: 0, offsetY: 0, offsetZ: 0, freeCoords: true },
        data: JSON.stringify(synthesizePrompt3D('slingshot').spec),
        traits: [
          {
            type: 'launcher',
            projectile: { shape: 'acorn', color: '#8f6544', size: 0.22 },
            minSpeed: 6,
            maxSpeed: 12,
            cooldownMs: 300,
            spread: 0,
            gravityScale: 0.6,
            ammo: null,
          },
        ],
      });
      const target = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'Tin Target',
        description: '',
        accent: '#d9534f',
        anchor: { place: 'garden', offsetX: 3, offsetY: 0, offsetZ: 0, freeCoords: true },
        data: JSON.stringify(synthesizePrompt3D('target').spec),
        traits: [
          { type: 'target', reaction: 'topple', score: 10, resetMs: 1200 },
          { type: 'rule', on: 'hit', effects: [{ type: 'burst', color: '#d9534f', count: 6 }, { type: 'score', amount: 2 }, { type: 'sound', timbre: 'chime' }] },
        ] as never,
      });
      const harness = hitTestWorld(db);
      try {
        // Aim toward the target explicitly so physics doesn't depend on auto-aim heuristics.
        const from = { x: 0, y: 1.1, z: 0.4 };
        const to = { x: 3, y: 0.7, z: 0 };
        const speed = 10;
        const gravity = 9.8 * 0.6;
        const dir = autoAimDirection(from, to, speed, gravity);
        harness.world.interact({
          creationId: launcher.id,
          verb: 'fire',
          params: { pull: (speed - 6) / (12 - 6), dirX: dir[0], dirY: dir[1], dirZ: dir[2] },
          actorKey: 'user:7',
          actorName: 'Mira',
          nowMs: Date.now(),
          playId: 'plan:1:2',
        });
        for (let i = 0; i < 90 && harness.world.getEntityCount() > 0; i += 1) {
          harness.world.step(1 / 30);
        }
        const persistedTarget = repo.getCreationRecord(db, target.id)!;
        expect(persistedTarget.state.score).toBe(12);
        expect(persistedTarget.state.hits).toBe(1);
        const hitEvents = harness.live.filter((event) => event.kind === 'hit');
        expect(hitEvents.length).toBe(1);
        const hit = hitEvents[0];
        expect(hit && hit.kind === 'hit' ? hit.targetKind : null).toBe('creation');
        expect(harness.live.some((event) => event.kind === 'fx' && event.fx === 'burst' && event.color === '#d9534f')).toBe(true);
        expect(harness.live.some((event) => event.kind === 'fx' && event.fx === 'sound' && event.timbre === 'chime')).toBe(true);
        expect(harness.playHits.length).toBe(1);
        expect(harness.playHits[0]).toMatchObject({ targetId: target.id, points: 10, reaction: 'topple' });

        // Reset clears the score and hits, and fires reset rules if any.
        const reset = harness.world.interact({ creationId: target.id, verb: 'reset', actorKey: 'pop', actorName: 'PopPop', nowMs: Date.now() + 5000 });
        expect(reset.state.score).toBe(0);
        expect(reset.state.hits).toBe(0);
      } finally {
        harness.world.stop();
      }
    } finally {
      db.close();
    }
  });

  it('bonks PopPop when a projectile hits its position and notifies the callback', () => {
    const db = openMemoryDb();
    try {
      const launcher = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'Pebble Cannon',
        description: '',
        accent: '#c98a3c',
        anchor: { place: 'garden', offsetX: 0, offsetY: 0, offsetZ: 0, freeCoords: true },
        data: JSON.stringify(synthesizePrompt3D('slingshot').spec),
        traits: [
          {
            type: 'launcher',
            projectile: { shape: 'pebble', color: '#9b8f80', size: 0.22 },
            minSpeed: 6,
            maxSpeed: 12,
            cooldownMs: 200,
            spread: 0,
            gravityScale: 0.01,
            ammo: null,
          },
        ],
      });
      const harness = hitTestWorld(db);
      harness.setPop(0, 3);
      try {
        harness.world.interact({
          creationId: launcher.id,
          verb: 'fire',
          params: { pull: 0.8, dirX: 0, dirY: 0, dirZ: 1 },
          actorKey: 'user:1',
          actorName: 'Mira',
          nowMs: Date.now(),
        });
        for (let i = 0; i < 60; i += 1) harness.world.step(1 / 30);
        expect(harness.popHits.length).toBe(1);
        expect(harness.popHits[0].label).toMatch(/bonked PopPop/);
        expect(harness.live.some((event) => event.kind === 'hit' && event.targetKind === 'pop')).toBe(true);
      } finally {
        harness.world.stop();
      }
    } finally {
      db.close();
    }
  });

  it('plays instruments, toggles lamps and runs on:use rules', () => {
    const db = openMemoryDb();
    try {
      const chime = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'Shell Chime',
        description: '',
        accent: '#c98a3c',
        anchor: { place: 'garden', offsetX: 0, offsetY: 0, offsetZ: 0 },
        data: JSON.stringify(synthesizePrompt3D('chime').spec),
        traits: [{ type: 'instrument', timbre: 'harp', notes: [261.63, 329.63] }] as never,
      });
      const lamp = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'Moss Lantern',
        description: '',
        accent: '#c98a3c',
        anchor: { place: 'garden', offsetX: 0, offsetY: 0, offsetZ: 0 },
        data: JSON.stringify(synthesizePrompt3D('lantern').spec),
        traits: [{ type: 'toggle', initialOn: true, lightColor: '#ffd584' }] as never,
      });
      const popper = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'Party Popper',
        description: '',
        accent: '#c98a3c',
        anchor: { place: 'garden', offsetX: 0, offsetY: 0, offsetZ: 0 },
        data: JSON.stringify(synthesizePrompt3D('popper').spec),
        traits: [{ type: 'rule', on: 'use', effects: [{ type: 'burst', color: '#f1c46b', count: 12 }] }] as never,
      });
      const harness = hitTestWorld(db);
      try {
        const played = harness.world.interact({ creationId: chime.id, verb: 'play', actorKey: 'ip:a', actorName: 'Visitor', nowMs: 1000 });
        expect(played.state.plays).toBe(1);
        const useEvent = harness.live.find((event) => event.kind === 'use' && event.verb === 'play');
        expect(useEvent && useEvent.kind === 'use' ? useEvent.timbre : null).toBe('harp');

        const off = harness.world.interact({ creationId: lamp.id, verb: 'toggle', actorKey: 'ip:a', actorName: 'Visitor', nowMs: 1000 });
        expect(off.state.on).toBe(false);
        expect(harness.live.some((event) => event.kind === 'fx' && event.fx === 'light' && event.color === '#ffd584')).toBe(true);
        let bad: unknown = null;
        try {
          harness.world.interact({ creationId: chime.id, verb: 'explode', actorKey: 'ip:a', actorName: 'Visitor' });
        } catch (error) {
          bad = error;
        }
        expect((bad as { code?: string })?.code).toBe('unsupported_verb');

        const used = harness.world.interact({ creationId: popper.id, verb: 'use', actorKey: 'ip:a', actorName: 'Visitor', nowMs: 1000 });
        expect(used.ok).toBe(true);
        expect(harness.live.some((event) => event.kind === 'fx' && event.fx === 'burst' && event.count === 12)).toBe(true);
      } finally {
        harness.world.stop();
      }
    } finally {
      db.close();
    }
  });
});

describe('creation ownership, permissions and direct APIs', () => {
  it('lets creators, PopPop, owners and listed editors edit; others can remix', () => {
    const { runtime, db } = makeRuntime();
    try {
      const mira = { actorKey: 'user:10', actorName: 'Mira' };
      const theo = { actorKey: 'user:20', actorName: 'Theo' };
      const created = runtime.createCreation({ prompt: 'an acorn slingshot', place: 'garden' }, mira);
      expect(created.creation.createdBy).toBe('user:10');
      expect(created.creation.traits?.some((trait) => trait.type === 'launcher')).toBe(true);
      expect(created.creation.canEdit).toBe(true);

      // The maker can tune and move it.
      const tuned = runtime.editCreation(
        created.creation.id,
        { title: 'Mira’s Longband', accent: '#4fb8b2', anchor: { offsetX: 3, offsetZ: -2 } },
        mira,
      );
      expect(tuned.title).toBe('Mira’s Longband');
      expect(tuned.accent).toBe('#4fb8b2');
      expect(tuned.anchor.offsetX).toBe(3);
      expect(tuned.version).toBe(2);

      // Another visitor cannot edit or delete it, but can remix it.
      expect(() => runtime.editCreation(created.creation.id, { title: 'nope' }, theo)).toThrowError(/Remix/);
      expect(() => runtime.deleteCreation(created.creation.id, theo)).toThrowError(/Remix/);
      const remix = runtime.remixCreation(created.creation.id, theo, { title: 'Theo’s Slingshot' });
      expect(remix.creation.createdBy).toBe('user:20');
      expect(remix.creation.title).toBe('Theo’s Slingshot');
      expect(remix.creation.traits?.some((trait) => trait.type === 'launcher')).toBe(true);
      expect(remix.creation.version).toBe(1);

      // PopPop and the clearing owner always may edit.
      const popEdited = runtime.editCreation(created.creation.id, { description: 'PopPop added a leaf tassel.' }, { actorKey: 'pop', actorName: 'Juniper', isPop: true });
      expect(popEdited.version).toBe(3);
      const ownerEdit = runtime.editCreation(created.creation.id, { accent: '#e8be56' }, { actorKey: 'user:99', actorName: 'Cody', isOwner: true });
      expect(ownerEdit.accent).toBe('#e8be56');

      // Owner-configured policy: allowlist, everyone, or owner-only.
      runtime.reconfigure({ creationEditPolicy: 'default', creationEditors: ['Theo', 'user:77'] });
      expect(runtime.editCreation(created.creation.id, { title: 'Theo helped' }, theo).title).toBe('Theo helped');
      runtime.reconfigure({ creationEditPolicy: 'everyone' });
      expect(runtime.editCreation(created.creation.id, { title: 'Anyone time' }, { actorKey: 'user:55', actorName: 'Sam' }).title).toBe('Anyone time');
      runtime.reconfigure({ creationEditPolicy: 'owner_only' });
      expect(() => runtime.editCreation(created.creation.id, { title: 'nope' }, mira)).toThrowError(/caretaker/);
      expect(runtime.editCreation(created.creation.id, { title: 'owner ok' }, { actorKey: 'user:99', actorName: 'Cody', isOwner: true }).title).toBe('owner ok');
      void db;
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('exposes snapshot traits, states, entities, per-request canEdit and the edit policy', () => {
    const { runtime, db } = makeRuntime();
    try {
      repo.saveCreature(db, FALLBACK_IDENTITY);
      runtime.reconfigure({ creationEditPolicy: 'default', creationEditors: ['user:5'] });
      const created = runtime.createCreation({ prompt: 'a tin can target', place: 'garden' }, { actorKey: 'user:10', actorName: 'Mira' });
      const snapshot = runtime.getSnapshot({ actorKey: 'user:20' });
      expect(snapshot.creationEditPolicy).toBe('default');
      expect(snapshot.creationEditors).toEqual(['user:5']);
      expect(snapshot.creations[0].traits?.some((trait) => trait.type === 'target')).toBe(true);
      expect(snapshot.creations[0].canEdit).toBe(false);
      expect(snapshot.entities).toEqual([]);
      const ownerView = runtime.getSnapshot({ actorKey: 'user:20', isOwner: true });
      expect(ownerView.creations.find((c) => c.id === created.creation.id)?.canEdit).toBe(true);
      void db;
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('conjures, edits, interacts, remixes and deletes through HTTP routes', async () => {
    const { runtime, db } = makeRuntime();
    repo.saveCreature(db, FALLBACK_IDENTITY);
    const app = await buildApp(runtime);
    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/creations',
        payload: { prompt: 'an acorn slingshot', name: 'Mira', place: 'garden', offsetX: 1, offsetZ: 1 },
      });
      expect(created.statusCode).toBe(201);
      const creation = created.json();
      expect(creation.id).toBeTruthy();
      expect(creation.traits.some((trait: { type: string }) => trait.type === 'launcher')).toBe(true);
      expect(typeof creation.x).toBe('number');

      const bad = await app.inject({ method: 'POST', url: '/api/creations', payload: { prompt: 'x' } });
      expect(bad.statusCode).toBe(400);
      const badTraits = await app.inject({
        method: 'POST',
        url: '/api/creations',
        payload: { prompt: 'a stone', traits: [{ type: 'lava' }] },
      });
      expect(badTraits.statusCode).toBe(400);

      const patched = await app.inject({ method: 'PATCH', url: `/api/creations/${creation.id}`, payload: { title: 'Longband', category: 'nope' } });
      expect(patched.statusCode).toBe(200);
      expect(patched.json().title).toBe('Longband');
      expect(patched.json().version).toBe(2);

      const turned = await app.inject({ method: 'PATCH', url: `/api/creations/${creation.id}`, payload: { worldX: 3, worldZ: -2, yaw: 7 } });
      expect(turned.statusCode).toBe(200);
      expect(turned.json().anchor).toMatchObject({ offsetX: 3, offsetZ: -2, freeCoords: true, yaw: Math.round((7 - 2 * Math.PI) * 1000) / 1000 });
      const badYaw = await app.inject({ method: 'PATCH', url: `/api/creations/${creation.id}`, payload: { yaw: 'north' } });
      expect(badYaw.statusCode).toBe(400);

      const fired = await app.inject({
        method: 'POST',
        url: `/api/creations/${creation.id}/interact`,
        payload: { verb: 'fire', params: { pull: 0.9, yaw: 0.2, pitch: 0.35 }, name: 'Mira' },
      });
      expect(fired.statusCode).toBe(200);
      const firedBody = fired.json();
      expect(firedBody.ok).toBe(true);
      expect(firedBody.state.shots).toBe(1);
      expect(firedBody.spawned.length).toBe(1);

      const world = await app.inject({ method: 'GET', url: '/api/world' });
      const worldBody = world.json();
      expect(worldBody.creations.find((c: { id: number }) => c.id === creation.id).state.shots).toBe(1);
      expect(Array.isArray(worldBody.entities)).toBe(true);

      const broadcast = await app.inject({ method: 'POST', url: `/api/creations/${creation.id}/interact`, payload: { verb: 'fire', name: 'Mira' } });
      expect([200, 429]).toContain(broadcast.statusCode);

      const remixed = await app.inject({ method: 'POST', url: `/api/creations/${creation.id}/remix`, payload: { title: 'Longband II' } });
      expect(remixed.statusCode).toBe(201);
      expect(remixed.json().title).toBe('Longband II');
      expect(remixed.json().id).not.toBe(creation.id);

      const deleted = await app.inject({ method: 'DELETE', url: `/api/creations/${remixed.json().id}` });
      expect(deleted.statusCode).toBe(200);
      expect(deleted.json().ok).toBe(true);

      // Hosted-clearing route shape mirrors the flagship prefix.
      const missing = await app.inject({ method: 'POST', url: '/api/clearings/nope/creations', payload: { prompt: 'a slingshot' } });
      expect(missing.statusCode).toBe(404);
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });

  it('persists new ownership/behaviour columns and keeps old creations valid after migration defaults', () => {
    const { runtime, db } = makeRuntime();
    try {
      const created = runtime.createCreation({ prompt: 'a chime harp', place: 'garden' }, { actorKey: 'user:10', actorName: 'Mira' });
      const row = db.prepare('SELECT created_by, source, traits_json, parts_json, state_json FROM creations WHERE id = ?').get(created.creation.id) as {
        created_by: string;
        source: string;
        traits_json: string;
        parts_json: string;
        state_json: string;
      };
      expect(row.created_by).toBe('user:10');
      expect(JSON.parse(row.traits_json)[0].type).toBe('instrument');
      expect(JSON.parse(row.parts_json).chime).toBeTruthy();
      expect(JSON.parse(row.state_json).plays).toBe(0);
      // Legacy rows with empty JSON still hydrate to safe defaults.
      const legacy = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'Old Statue',
        description: '',
        accent: '#c98a3c',
        anchor: { place: 'garden', offsetX: 0, offsetZ: 0 },
        data: JSON.stringify(synthesizePrompt3D('statue').spec),
      });
      expect(legacy.createdBy).toBe('pop');
      expect(legacy.traits).toEqual([]);
      expect(legacy.state).toEqual({});
    } finally {
      runtime.stop();
      db.close();
    }
  });
});

describe('PopPop playing with creations', () => {
  it('resolves a use_creation act into a walk plus a play act with timings', () => {
    const now = new Date('2026-06-01T12:00:00Z');
    const creation: import('../src/shared/types').Creation = {
      id: 7,
      kind: 'object',
      title: 'Acorn Slingshot',
      description: '',
      accent: '#c98a3c',
      anchor: { place: 'garden', offsetX: 0, offsetY: 0, offsetZ: 0 },
      version: 1,
      spec: null,
      renderUrl: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    const resolved = resolvePlan(
      [
        { type: 'use_creation', creation_id: 7, verb: 'fire', uses: 2, duration: 24 },
        { type: 'use_creation', creation_id: 999, duration: 20 },
        { type: 'idle', duration: 20 },
      ],
      {
        now,
        currentPlace: 'hollow',
        maxPlanSeconds: 600,
        maxSleepSeconds: 600,
        projects: [],
        landRadius: 14,
        creations: [creation],
      },
    );
    const play = resolved.acts.find((act) => act.type === 'use_creation');
    expect(play).toBeTruthy();
    expect(play?.creationId).toBe(7);
    expect(play?.creationVerb).toBe('fire');
    expect(play?.creationUses).toBe(2);
    expect(play?.label).toBe('playing with Acorn Slingshot');
    expect(play?.endMs ?? 0).toBeGreaterThan(play?.startMs ?? 0);
    const walk = resolved.acts[0];
    expect(walk.type).toBe('walk');
    // Unknown creation ids are dropped.
    expect(resolved.acts.filter((act) => act.type === 'use_creation')).toHaveLength(1);
  });

  it('keeps use_creation in the wake schema and mentions playable verbs in prompts', () => {
    const parsed = wakeResponseSchema.safeParse({
      mood: 'bright',
      thought: 'I want to play.',
      plan: [{ type: 'use_creation', creation_id: 12, verb: 'fire', uses: 2, duration: 25, thought: 'Let us see if I can hit it.' }],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const act = parsed.data.plan[0];
      expect(act.type).toBe('use_creation');
    }

    const { runtime, db } = makeRuntime();
    try {
      repo.saveCreature(db, FALLBACK_IDENTITY);
      const created = runtime.createCreation({ prompt: 'an acorn slingshot', place: 'garden' }, { actorKey: 'pop', actorName: 'Juniper', isPop: true });
      const snapshot = runtime.getSnapshot();
      const input: import('../src/server/brain/types').WakeInput = {
        siteName: 'Home',
        ownerName: 'Caretaker',
        proposalsEnabled: false,
        timezone: 'UTC',
        nowIso: new Date().toISOString(),
        localTimeLabel: 'noon',
        phase: 'afternoon',
        weather: 'clear',
        watchers: 1,
        place: 'garden',
        mood: 'calm',
        creature: snapshot.creature!,
        selfStory: null,
        beliefs: [],
        projects: [],
        activeProjects: [],
        unseenNotes: [],
        unseenOfferings: [],
        memories: [],
        events: [],
        journal: [],
        maxActiveProjects: 2,
        maxPlanSeconds: 600,
        maxSleepSeconds: 1200,
        creations: snapshot.creations,
        library: [],
        growth: null,
        gazeFrames: [],
        coreProposals: [],
        evolution: { epoch: 2, nextEpochAt: null, label: 'test', progress: 0.5, actions: [] } as unknown as import('../src/server/brain/types').WakeInput['evolution'],
      };
      const user = buildWakeUserPrompt(input);
      expect(user).toContain(`[${created.creation.id}] "${created.creation.title}"`);
      expect(user).toContain('PLAYABLE');
      expect(user).toContain('fire (pull & fire)');
      const system = buildWakeSystemPrompt(input);
      expect(system).toContain('use_creation');
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('fires a creation when PopPop begins a use_creation act', async () => {
    const { runtime, db } = makeRuntime();
    repo.saveCreature(db, FALLBACK_IDENTITY);
    try {
      const created = runtime.createCreation({ prompt: 'an acorn slingshot', place: 'garden' }, { actorKey: 'pop', actorName: 'Juniper', isPop: true });
      runtime.devInjectWake({
        mood: 'playful',
        thought: 'Time to try the slingshot.',
        plan: [{ type: 'use_creation', creation_id: created.creation.id, verb: 'fire', uses: 1, duration: 15, thought: 'Let it fly.' }],
      });
      // PopPop walks over first; advance the simulation clock past the walk so the play act begins.
      const walkAct = runtime.getSnapshot().act;
      expect(walkAct?.type).toBe('walk');
      const sim = (runtime as unknown as { sim: { tick(now: Date): void } }).sim;
      sim.tick(new Date(Date.parse(walkAct!.endsAt) + 20));
      expect(runtime.getSnapshot().act?.type).toBe('use_creation');
      expect(runtime.getSnapshot().act?.label).toBe('playing with An acorn slingshot');
      await new Promise((resolve) => setTimeout(resolve, 60));
      const after = repo.getCreationRecord(db, created.creation.id)!;
      expect(after.state.shots).toBe(1);
      const events = repo.listRecentEvents(db, 20);
      expect(events.some((event) => event.kind === 'creation_use' && event.summary.startsWith('Mallow fired'))).toBe(true);
    } finally {
      runtime.stop();
      db.close();
    }
  });
});

describe('MCP agent surface', () => {
  it('exposes direct creation tools for agents', () => {
    const names = MCP_TOOLS.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining(['world_snapshot', 'conjure_object', 'spawn_creation', 'edit_creation', 'interact_creation', 'remix_creation', 'delete_creation']),
    );
    expect(testConfig().meshDailyAllowance).toBe(0);
  });
});

describe('legacy creation backfill', () => {
  it('infers playable traits for pre-trait creations once and leaves static pieces alone', () => {
    const { runtime, db } = makeRuntime();
    try {
      const record = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'Bazooka',
        description: 'Conjured for the clearing by a visitor: "bazooka"',
        accent: '#c98a3c',
        anchor: { place: 'garden', offsetX: 0, offsetZ: 0 },
        data: JSON.stringify(synthesizePrompt3D('bazooka').spec),
      });
      const statue = repo.createCreationRecord(db, {
        kind: 'object',
        title: 'A titan',
        description: 'Conjured for the clearing by a visitor: "a titan"',
        accent: '#c98a3c',
        anchor: { place: 'garden', offsetX: 2, offsetZ: 0 },
        data: JSON.stringify(synthesizePrompt3D('a titan').spec),
      });
      // Simulate rows created before the behaviour column existed.
      db.prepare("UPDATE creations SET behavior_version = 0, traits_json = '[]', parts_json = '{}', state_json = '{}' WHERE id IN (?, ?)").run(record.id, statue.id);
      backfillLegacyCreationBehaviors(db);
      const gun = repo.getCreationRecord(db, record.id)!;
      expect(gun.traits.some((trait) => trait.type === 'launcher')).toBe(true);
      expect(gun.state.shots).toBe(0);
      const plain = repo.getCreationRecord(db, statue.id)!;
      expect(plain.traits).toEqual([]);
      expect(plain.state).toEqual({ score: 0 });
      // Renaming the static statue later does not silently grant it traits.
      repo.updateCreationRecord(db, statue.id, { title: 'A lantern statue', description: 'now a lantern', accent: '#c98a3c', anchor: statue.anchor, data: statue.data });
      expect(repo.getCreationRecord(db, statue.id)!.traits).toEqual([]);
    } finally {
      runtime.stop();
      db.close();
    }
  });
});
