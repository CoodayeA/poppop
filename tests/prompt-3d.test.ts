import { describe, expect, it } from 'vitest';
import { synthesizePrompt3D } from '../src/shared/prompt-3d';

describe('prompt-to-3D conjuring synthesis', () => {
  it('builds a recognizable jellyfish instead of the generic fallback sculpture', () => {
    const { spec } = synthesizePrompt3D('a glowing jellyfish lamp');
    const types = spec.shapes.map((s) => s.type);
    expect(types).toContain('sphere');
    expect(spec.shapes.filter((s) => s.type === 'cylinder').length).toBeGreaterThanOrEqual(3);
    expect(types[0]).not.toBe('cylinder');
  });

  it('builds distinct templates for common nouns', () => {
    expect(synthesizePrompt3D('a little rocket ship').spec.shapes.map((s) => s.type)).toContain('capsule');
    expect(synthesizePrompt3D('a friendly robot').spec.shapes.filter((s) => s.type === 'box').length).toBeGreaterThanOrEqual(3);
    expect(synthesizePrompt3D('a butterfly ornament').spec.shapes.map((s) => s.type)).toContain('plane');
    const snowman = synthesizePrompt3D('a snowman');
    expect(snowman.spec.shapes.filter((s) => s.type === 'sphere').length).toBeGreaterThanOrEqual(3);
    expect(synthesizePrompt3D('a prickly cactus').spec.shapes.map((s) => s.type)).toContain('capsule');
  });

  it('builds a recognizable dragon and computer from primitives', () => {
    const dragon = synthesizePrompt3D('a friendly green dragon');
    const dragonTypes = dragon.spec.shapes.map((s) => s.type);
    expect(dragonTypes).toContain('cone'); // horns / spikes
    expect(dragonTypes).toContain('capsule'); // body
    expect(dragon.spec.shapes.some((s) => s.emissive)).toBe(true); // glowing eyes/nostrils

    const computer = synthesizePrompt3D('a retro computer setup');
    const emissiveShapes = computer.spec.shapes.filter((s) => s.emissive);
    expect(emissiveShapes.length).toBeGreaterThan(0); // lit screen
    expect(computer.spec.shapes.filter((s) => s.type === 'box').length).toBeGreaterThanOrEqual(10); // keys + case
  });

  it('grounds template pieces at or above y=0 (no sunk parts)', () => {
    for (const prompt of ['teacup', 'mushroom house', 'tiny rocket', 'snowman', 'jellyfish', 'cactus in a pot', 'friendly dragon', 'retro computer']) {
      const { spec } = synthesizePrompt3D(prompt);
      for (const shape of spec.shapes) {
        const halfHeight = 0.5 * shape.scale[1];
        expect(shape.position[1] - halfHeight).toBeGreaterThanOrEqual(-0.35);
      }
    }
  });
});
