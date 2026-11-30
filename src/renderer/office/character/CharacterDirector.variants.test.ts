import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTING_DEFAULTS, type SettingsValues } from '@shared/settings';
import type { AgentState } from '@shared/agent';
import type { CharacterDef } from '@shared/character';
import { CharacterDirector, type DirectorDeps } from './CharacterDirector';
import type { CharacterActor } from './CharacterActor';
import type { CharacterRegistry, RosterCharacter } from './registry';

const flush = () => new Promise((r) => setTimeout(r, 0));

function def(id: string, variants: number): CharacterDef {
  return {
    id,
    name: id,
    group: 'people',
    inRandomPool: true,
    variants: Array.from({ length: variants }, (_, i) => ({
      id: `v${i}`,
      label: `V${i}`,
      tints: [{ match: 'x', color: '#112233' }],
    })),
  } as unknown as CharacterDef;
}

const roster: RosterCharacter[] = [
  { def: def('jonah', 2), source: 'bundled', modelUrl: 'x', shippable: true },
  { def: def('maya', 2), source: 'bundled', modelUrl: 'x', shippable: true },
  { def: def('theo', 2), source: 'bundled', modelUrl: 'x', shippable: true },
  { def: def('plain', 0), source: 'bundled', modelUrl: 'x', shippable: true },
];

const registry = {
  load: () => Promise.resolve(),
  list: () => roster,
  get: (id: string | null | undefined) => roster.find((c) => c.def.id === id) ?? null,
  subscribe: () => () => undefined,
  revisionOf: () => 0,
} as unknown as CharacterRegistry;

interface FakeActor {
  currentCharacterId: string | null;
  variant: number;
  entered: number;
  setCharacter(id: string, how: string, delay?: number, variant?: number): void;
  setVariant(v: number): void;
}

function fakeActor(): FakeActor {
  return {
    currentCharacterId: null,
    variant: 0,
    entered: 0,
    setCharacter(id, _how, _delay, variant = 0) {
      this.currentCharacterId = id;
      this.variant = variant;
      this.entered++;
    },
    setVariant(v) {
      this.variant = v;
    },
  };
}

function agent(id: string, characterId: string, roomId: string | null = null): AgentState {
  return { config: { id, characterId, roomId, adapter: 'mock' } } as unknown as AgentState;
}

let agents: AgentState[];
let actors: Map<string, FakeActor>;
let director: CharacterDirector;

beforeEach(() => {
  vi.stubGlobal('window', {
    crew: {
      getSettings: () => Promise.resolve({ ...SETTING_DEFAULTS } as SettingsValues),
      setSetting: () => Promise.resolve({ ok: true, settings: { ...SETTING_DEFAULTS } }),
      onSettingsChanged: () => () => undefined,
    },
  });
  agents = [];
  actors = new Map();
  const deps: DirectorDeps = {
    actor: (id) => (actors.get(id) as unknown as CharacterActor | undefined) ?? null,
    agents: () => agents,
    hasCustomRig: () => false,
    settled: () => Promise.resolve(),
    save: () => Promise.resolve(),
    now: () => 0,
  };
  director = new CharacterDirector(registry, deps);
});
afterEach(() => {
  director.dispose();
  vi.unstubAllGlobals();
});

async function hire(...list: AgentState[]): Promise<void> {
  for (const a of list) {
    agents.push(a);
    actors.set(a.config.id, fakeActor());
  }
  await director.start();
  for (const a of list) director.apply(a);
  await flush();
}

describe('the director dresses repeats in colourways', () => {
  it('the first Jonah is canonical, the second wears a variant, and a character with no variants stays as it is', async () => {
    await hire(agent('a', 'jonah'), agent('b', 'jonah'), agent('c', 'plain'), agent('d', 'plain'));
    expect(actors.get('a')!.variant).toBe(0);
    expect(actors.get('b')!.variant).not.toBe(0);
    expect(actors.get('c')!.variant).toBe(0);
    expect(actors.get('d')!.variant).toBe(0);
    expect(director.variantOf('b')).toBe(actors.get('b')!.variant);
  });

  it('three Jonahs are three looks (his own and the two variants)', async () => {
    await hire(agent('a', 'jonah'), agent('b', 'jonah'), agent('c', 'jonah'));
    const looks = ['a', 'b', 'c'].map((id) => actors.get(id)!.variant);
    expect(new Set(looks).size).toBe(3);
    expect(looks[0]).toBe(0);
  });

  it('another room starts again', async () => {
    await hire(agent('a', 'jonah', 'r1'), agent('b', 'jonah', 'r2'));
    expect(actors.get('a')!.variant).toBe(0);
    expect(actors.get('b')!.variant).toBe(0);
  });

  it('when the first Jonah leaves, the second is re-dressed in place (no new entrance) as the canonical one', async () => {
    await hire(agent('a', 'jonah'), agent('b', 'jonah'));
    const b = actors.get('b')!;
    expect(b.variant).not.toBe(0);
    const entered = b.entered;
    agents = agents.filter((x) => x.config.id !== 'a');
    director.apply(agents[0]!); // any agent event syncs everyone's colourway
    expect(b.variant).toBe(0);
    expect(b.entered).toBe(entered);
  });

  it('a later hire never changes an earlier agent', async () => {
    await hire(agent('a', 'jonah'), agent('b', 'jonah'));
    const before = [actors.get('a')!.variant, actors.get('b')!.variant];
    await hire(agent('c', 'jonah'));
    expect([actors.get('a')!.variant, actors.get('b')!.variant]).toEqual(before);
  });

  it('the owner avatar (Theo by default) wears the canonical look, so an agent with his character is dressed in a variant', async () => {
    await hire(agent('a', 'theo'), agent('b', 'jonah'));
    expect(actors.get('a')!.variant).not.toBe(0);
    expect(actors.get('b')!.variant).toBe(0);
  });
});
