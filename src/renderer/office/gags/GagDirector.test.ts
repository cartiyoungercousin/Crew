import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AgentState } from '@shared/agent';
import type { CharacterActor } from '../character/CharacterActor';
import { GagDirector, kindOf, type GagEnv } from './GagDirector';
import { FIRST_GAG_DELAY_S, GLOBAL_GAP_S, GagScheduler } from './gagScheduler';
import { FakeActor, fakeSlot } from './gagFakes.testutil';
import { Group } from 'three';

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => null }),
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
});

interface Flags {
  reduced: boolean;
  focus: boolean;
  busy: boolean;
  bubble: boolean;
  needs: Set<string>;
}

function room(
  actors: Record<string, FakeActor>,
  flags: Partial<Flags> = {},
): { env: GagEnv; flags: Flags; map: Map<string, FakeActor> } {
  const f: Flags = {
    reduced: false,
    focus: false,
    busy: false,
    bubble: false,
    needs: new Set(),
    ...flags,
  };
  const map = new Map(Object.entries(actors));
  const env: GagEnv = {
    scene: new Group(),
    actors: map as unknown as ReadonlyMap<string, CharacterActor>,
    slotOf: (id) => {
      const at = map.get(id)?.deskHandle.group.position;
      return at ? fakeSlot(at.x, at.z) : null;
    },
    agent: (id) =>
      ({
        config: { id },
        visual: f.needs.has(id) ? 'needs_approval' : 'idle',
        busy: false,
        currentTurnId: null,
        lastTest: null,
        pendingApprovals: f.needs.has(id) ? [{}] : [],
      }) as unknown as AgentState,
    reducedMotion: () => f.reduced,
    focus: () => f.focus,
    officeBusy: () => f.busy,
    bubbleOpen: () => f.bubble,
    random: () => 0.05,
  };
  return { env, flags: f, map };
}

const thinker = (id: string): FakeActor => {
  const a = new FakeActor(id);
  a.visualNow = 'thinking';
  return a;
};

function stepUntilActive(d: GagDirector, max: number): void {
  for (let t = 0; t < max && !d.active; t += 1 / 60) d.update(1 / 60);
}

// Advance the director `seconds` at 60 fps.
function step(d: GagDirector, seconds: number): void {
  for (let t = 0; t < seconds; t += 1 / 60) d.update(1 / 60);
}

describe('kindOf', () => {
  it('a person, a pug, a cat, or some other animal (a custom animal moves like the species it was set up as)', () => {
    const person = new FakeActor('p');
    expect(kindOf(person as unknown as CharacterActor)).toBe('person');
    const animal = (def: FakeActor['characterDef']) => {
      const a = new FakeActor('x');
      a.isAnimal = true;
      a.characterDef = def;
      return a as unknown as CharacterActor;
    };
    expect(kindOf(animal({ id: 'pug', rig: 'quadruped' }))).toBe('pug');
    expect(kindOf(animal({ id: 'cat', rig: 'quadruped' }))).toBe('cat');
    expect(kindOf(animal({ id: 'dog', rig: 'quadruped' }))).toBe('otherAnimal');
    expect(
      kindOf(animal({ id: 'my-rex-1a2b', rig: 'quadruped', custom: { species: 'cat' } })),
    ).toBe('cat');
    expect(kindOf(animal(null))).toBe('otherAnimal');
  });
});

describe('GagDirector: the snapshot', () => {
  it('describes each character for the scheduler', () => {
    const a = thinker('a');
    const b = new FakeActor('b');
    b.seatedNow = false;
    b.placeNow = 'whiteboard';
    b.hasHand = false;
    const { env, flags } = room({ a, b }, { needs: new Set(['b']) });
    const d = new GagDirector(env);
    const snap = d.snapshot();
    const byId = Object.fromEntries(snap.actors.map((x) => [x.id, x]));
    expect(byId.a).toMatchObject({ visual: 'thinking', seated: true, away: false, hasHands: true });
    expect(byId.b).toMatchObject({ seated: false, away: true, needsYou: true, hasHands: false });
    expect(snap.reducedMotion).toBe(false);
    flags.focus = true;
    expect(d.snapshot().focus).toBe(true);
  });
});

describe('GagDirector: starting', () => {
  it('nothing in the first minutes, then a gag when the scheduler fires', () => {
    const a = thinker('a');
    const { env } = room({ a });
    const d = new GagDirector(env, new GagScheduler(() => 0, 0));
    step(d, FIRST_GAG_DELAY_S - 5);
    expect(d.active).toBe(false);
    expect(a.gagHolds).toBe(false);
    stepUntilActive(d, 15);
    expect(d.active).toBe(true);
    expect(d.time).toBeGreaterThan(FIRST_GAG_DELAY_S);
    expect(['chairSpin', 'penTap']).toContain(d.running);
  });

  it('never while anyone needs the owner, however often the scheduler would fire', () => {
    const a = thinker('a');
    const b = new FakeActor('b');
    const { env } = room({ a, b }, { needs: new Set(['b']) });
    const d = new GagDirector(env, new GagScheduler(() => 0, 0));
    step(d, FIRST_GAG_DELAY_S + 60);
    expect(d.active).toBe(false);
  });

  it('never with reduced motion, in Focus mode, with the office busy or a bubble open', () => {
    for (const patch of [{ reduced: true }, { focus: true }, { busy: true }, { bubble: true }]) {
      const a = thinker('a');
      const { env } = room({ a }, patch);
      const d = new GagDirector(env, new GagScheduler(() => 0, 0));
      step(d, FIRST_GAG_DELAY_S + 60);
      expect(d.active, JSON.stringify(patch)).toBe(false);
    }
  });

  it('time only advances through update (a paused office pauses the gags)', () => {
    const { env } = room({ a: thinker('a') });
    const d = new GagDirector(env);
    expect(d.time).toBe(0);
    d.update(0.5);
    expect(d.time).toBeCloseTo(0.5, 6);
  });

  it('one gag at a time, then the gap before the next', () => {
    const a = thinker('a');
    const { env } = room({ a });
    const scheduler = new GagScheduler(() => 0, 0);
    const d = new GagDirector(env, scheduler);
    stepUntilActive(d, FIRST_GAG_DELAY_S + 10);
    expect(d.active).toBe(true);
    const first = d.running;
    // while it runs nothing else is chosen
    step(d, 1);
    expect(d.running).toBe(first);
    // it ends on its own, then nothing new for the global gap
    step(d, 12);
    expect(d.active).toBe(false);
    const endedAt = d.time;
    step(d, GLOBAL_GAP_S - 15);
    expect(d.active).toBe(false);
    expect(d.time - endedAt).toBeLessThan(GLOBAL_GAP_S);
  });
});

describe('GagDirector: the dev hook', () => {
  it('starts a gag on demand on the agent it fits, ignoring the timers and the settle thresholds', () => {
    const a = thinker('a');
    a.stateAgeSeconds = 0.1;
    const { env } = room({ a });
    const d = new GagDirector(env);
    expect(d.run('chairSpin', 'a')).toBe('started chairSpin a');
    expect(d.running).toBe('chairSpin');
    expect(d.run('penTap', 'a')).toMatch(/^busy/);
    d.abort(true);
    expect(d.run('coffeeWobble', 'a')).toBe('no agent fits');
  });

  it("still keeps the owner's rules: not while someone needs them", () => {
    const a = thinker('a');
    const { env } = room({ a }, { needs: new Set(['a']) });
    expect(new GagDirector(env).run('chairSpin', 'a')).toBe('no agent fits');
  });

  it('can name the host for the visiting gags', () => {
    const cat = new FakeActor('cat', { x: 0, z: 0 });
    cat.isAnimal = true;
    cat.characterDef = { id: 'cat', rig: 'quadruped' };
    const h1 = new FakeActor('h1', { x: 10, z: 0 });
    const h2 = new FakeActor('h2', { x: 20, z: 0 });
    const { env } = room({ cat, h1, h2 });
    const d = new GagDirector(env);
    expect(d.run('catNap', 'cat', 'h2')).toBe('started catNap cat');
    expect(d.log[d.log.length - 1]).toContain('@h2');
    d.abort(true);
  });
});

describe('GagDirector: stopping', () => {
  function pugScene(): ReturnType<typeof room> & { pug: FakeActor; host: FakeActor } {
    const pug = new FakeActor('pug', { x: 0, z: 0 });
    pug.isAnimal = true;
    pug.characterDef = { id: 'pug', rig: 'quadruped' };
    const host = new FakeActor('host', { x: 10, z: 0 });
    host.seatedNow = false;
    host.placeNow = 'whiteboard';
    return { ...room({ pug, host }), pug, host };
  }

  function untilSitting(d: GagDirector, pug: FakeActor): void {
    for (let t = 0; t < 20 && d.phase !== 'sit'; t += 1 / 60) {
      if (pug.moving) pug.arrive();
      d.update(1 / 60);
    }
    expect(d.phase).toBe('sit');
  }

  it('somebody needing the owner stops a gag on a chair: the pug hops down, gently, in about a second', () => {
    const { env, flags, pug, host } = pugScene();
    const d = new GagDirector(env);
    expect(d.run('pugChair', 'pug')).toBe('started pugChair pug');
    untilSitting(d, pug);
    expect(pug.maxOffsetY).toBeGreaterThan(0.4);
    flags.needs.add('host'); // the host needs the user (its approval)
    void host;
    let t = 0;
    for (; t < 4 && d.active; t += 1 / 60) {
      if (pug.moving) pug.arrive();
      d.update(1 / 60);
    }
    expect(d.active).toBe(false);
    expect(t).toBeLessThan(1.6);
    expect(pug.gagHolds).toBe(false);
    expect(pug.taskActive).toBe(false);
  });

  it.each([
    ['reduced motion', { reduced: true }],
    ['Focus mode', { focus: true }],
    ['a handoff', { busy: true }],
    ['an open bubble', { bubble: true }],
  ] as const)('%s ends the gag in progress', (_name, patch) => {
    const { env, flags, pug } = pugScene();
    const d = new GagDirector(env);
    d.run('pugChair', 'pug');
    untilSitting(d, pug);
    Object.assign(flags, patch);
    for (let t = 0; t < 4 && d.active; t += 1 / 60) d.update(1 / 60);
    expect(d.active).toBe(false);
    expect(pug.gagHolds).toBe(false);
    expect(pug.taskActive).toBe(false);
  });

  it('an actor that disappears ends the gag at once and tidies the others', () => {
    const { env, map, pug } = pugScene();
    const d = new GagDirector(env);
    d.run('pugChair', 'pug');
    untilSitting(d, pug);
    map.delete('host');
    d.update(1 / 60);
    expect(d.active).toBe(false);
    expect(pug.gagHolds).toBe(false);
    expect(pug.taskActive).toBe(false);
  });

  it('abort(true) and dispose tidy at once; abort(false) is graceful', () => {
    const { env, pug } = pugScene();
    const d = new GagDirector(env);
    d.run('pugChair', 'pug');
    untilSitting(d, pug);
    d.abort(true);
    expect(d.active).toBe(false);
    expect(pug.gagHolds).toBe(false);
    d.run('pugChair', 'pug');
    untilSitting(d, pug);
    d.dispose();
    expect(d.active).toBe(false);
    expect(pug.gagHolds).toBe(false);
    // graceful: still active for a moment, then gone
    d.run('pugChair', 'pug');
    untilSitting(d, pug);
    d.abort(false);
    expect(d.active).toBe(true);
    step(d, 2);
    expect(d.active).toBe(false);
  });

  it('an aborted gag still counts for the scheduler: the gap starts and its own cooldown', () => {
    const a = thinker('a');
    const { env } = room({ a });
    const scheduler = new GagScheduler(() => 0.99, 0); // never fires by itself
    const d = new GagDirector(env, scheduler);
    step(d, FIRST_GAG_DELAY_S + 10);
    d.run('chairSpin', 'a');
    d.abort(true);
    expect(scheduler.running).toBeNull();
    const kinds = (at: number) => scheduler.candidates(d.snapshot(), at).map((p) => p.gag);
    expect(kinds(d.time + 30)).toEqual([]); // inside the gap
    const later = kinds(d.time + GLOBAL_GAP_S + 5);
    expect(later).not.toContain('chairSpin'); // its own cooldown
    expect(later).toContain('penTap');
  });
});
