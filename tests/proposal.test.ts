import { describe, expect, it } from 'vitest';
import { normalizeProposalPath } from '../src/server/proposal';

describe('core proposal paths', () => {
  it('only allows existing-looking files under src', () => {
    expect(normalizeProposalPath('src/server/runtime.ts')).toBe('src/server/runtime.ts');
    expect(normalizeProposalPath('./src/client/App.tsx')).toBe('src/client/App.tsx');
    expect(normalizeProposalPath('src\\client\\styles.css')).toBe('src/client/styles.css');
    expect(normalizeProposalPath('tests/atelier.test.ts')).toBeNull();
    expect(normalizeProposalPath('src/../.env')).toBeNull();
    expect(normalizeProposalPath('/src/server/runtime.ts')).toBeNull();
    expect(normalizeProposalPath('src/server/runtime.ts\u0000')).toBeNull();
  });
});
