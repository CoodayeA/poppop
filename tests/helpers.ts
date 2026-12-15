import { loadConfig, type Config } from '../src/server/config';
import { openMemoryDb, type Db } from '../src/server/db';
import { Hub } from '../src/server/hub';
import { Runtime, type RuntimeOptions } from '../src/server/runtime';
import type { Brain } from '../src/server/brain/types';
import type { Identity } from '../src/shared/types';

export function testConfig(overrides: Partial<Config> = {}): Config {
  const base = loadConfig({
    NODE_ENV: 'test',
    BRAIN_MODE: 'mock',
    DATA_DIR: '/tmp/poppop-test-data',
    WORLD_TZ: 'UTC',
    CLIENT_DIST: '/tmp/poppop-test-no-client',
    MAX_CALLS_PER_HOUR: '24',
    MAX_CALLS_PER_DAY: '200',
    MAX_TOKENS_PER_DAY: '2000000',
  } as NodeJS.ProcessEnv);
  return { ...base, eyesEnabled: false, proposalTestsEnabled: false, ...overrides };
}

export function makeRuntime(overrides: Partial<Config> = {}, brain?: Brain, options?: RuntimeOptions) {
  const config = testConfig(overrides);
  const db: Db = openMemoryDb();
  const hub = new Hub();
  const runtime = brain ? new Runtime(config, db, hub, brain, options) : new Runtime(config, db, hub, options);
  return { config, db, hub, runtime };
}

export function validWake() {
  return {
    mood: 'warm',
    thought: 'The morning smells like rain and berries.',
    plan: [
      { type: 'go_to', place: 'pond' },
      { type: 'idle', at: 'pond', duration: 120, thought: 'The water is doing its small blue thing.' },
    ],
    memories: [{ text: 'The pond was lovely at dawn.', importance: 0.7 }],
  };
}

export function validIdentity(): Identity {
  return {
    name: 'Juniper',
    species: 'hearth moth',
    body: {
      body: 'orb',
      ears: 'none',
      wings: 'butterfly',
      tail: 'none',
      horns: 'antennae',
      legs: 'six',
      pattern: 'spots',
      size: 'small',
    },
    palette: ['#c7d8a3', '#f0b66f', '#33403a'],
    traits: ['patient', 'nosy', 'kind'],
    longing: 'to keep a light on for whoever arrives late',
    fear: 'being forgotten in the dark',
    favorite_place: 'workshop',
    birth_note: 'I woke on the workbench with paint on my wings and decided to stay.',
    first_thought: 'Someone left a lamp burning for me.',
  };
}
