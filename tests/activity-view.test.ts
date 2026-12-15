import { describe, expect, it } from 'vitest';
import { Creature } from '../src/client/scene/creature';
import type { CreatureRecord, PublicAct } from '../src/shared/types';
import { validIdentity } from './helpers';

const identity = validIdentity();
const record: CreatureRecord = {
  ...identity, id: 1, favoritePlace: identity.favorite_place,
  birthNote: identity.birth_note, createdAt: new Date(0).toISOString(),
};
const act: PublicAct = { type: 'fish', label: 'fishing', place: 'pond', startedAt: new Date(1000).toISOString(), endsAt: new Date(21000).toISOString() };

describe('readable fishing', () => {
  it('holds the float and release pose during administrative pause and resumes shifted timing', () => {
    const creature = new Creature(record);
    creature.setAct('fish', act, { caught: true, frozen: false });
    creature.update(5, 0.2, 6500);
    const float = creature.root.getObjectByName('fishing-float')!;
    const held = float.position.toArray();
    creature.setPaused(true);
    creature.update(20, 15, 20500);
    expect(float.position.toArray()).toEqual(held);
    expect(creature.root.getObjectByName('released-fish')?.visible).toBe(false);
    creature.setAct('fish', { ...act, startedAt: new Date(15000).toISOString(), endsAt: new Date(35000).toISOString() }, { caught: true, frozen: false });
    creature.setPaused(false);
    creature.update(20, 0, 20500);
    expect(float.position.toArray()).toEqual(held);
  });

  it('resumes the same float beat after reload and clears all gear on another act', () => {
    const a = new Creature(record), b = new Creature(record);
    a.setAct('fish', act, { caught: false, frozen: false });
    b.setAct('fish', act, { caught: false, frozen: false });
    a.update(5, 0.2, 6500);
    b.update(99, 0, 6500);
    expect(a.root.getObjectByName('fishing-float')?.position.toArray()).toEqual(b.root.getObjectByName('fishing-float')?.position.toArray());
    expect(a.root.getObjectByName('fishing-float')).toBeDefined();
    a.setAct('idle');
    expect(a.root.getObjectByName('fishing-float')).toBeUndefined();
    expect(a.root.getObjectByName('released-fish')).toBeUndefined();
  });

  it('releases only a real catch and keeps the line dry on ice', () => {
    const creature = new Creature(record);
    creature.setAct('fish', act, { caught: false, frozen: false });
    creature.update(0, 0, 20500);
    expect(creature.root.getObjectByName('released-fish')?.visible).toBe(false);
    creature.setAct('fish', act, { caught: true, frozen: false });
    creature.update(0, 0, 20500);
    expect(creature.root.getObjectByName('released-fish')?.visible).toBe(true);
    creature.setAct('fish', act, { caught: false, frozen: true });
    creature.update(0, 0, 6000);
    expect(creature.root.getObjectByName('fishing-float')?.visible).toBe(false);
    expect(creature.root.getObjectByName('fishing-line')?.visible).toBe(false);
  });
});
