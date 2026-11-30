import { describe, expect, it } from 'vitest';
import {
  CHECK_EVERY_S,
  FIRST_GAG_DELAY_S,
  GAG_NAMES,
  GAG_RULES,
  GLOBAL_GAP_S,
  GagScheduler,
  SETTLED_S,
  seededRandom,
  type GagActorInfo,
  type GagSnapshot,
} from './gagScheduler';

function actor(id: string, patch: Partial<GagActorInfo> = {}): GagActorInfo {
  return {
    id,
    kind: 'person',
    visual: 'idle',
    stateFor: 120,
    seated: true,
    away: false,
    hasDesk: true,
    shown: true,
    tasked: false,
    needsYou: false,
    hasHands: true,
    ...patch,
  };
}

function snap(actors: GagActorInfo[], patch: Partial<GagSnapshot> = {}): GagSnapshot {
  return {
    actors,
    reducedMotion: false,
    focus: false,
    officeBusy: false,
    bubbleOpen: false,
    ...patch,
  };
}

const LATER = FIRST_GAG_DELAY_S + 1;
const kinds = (s: GagScheduler, snapshot: GagSnapshot, now = LATER) =>
  new Set(s.candidates(snapshot, now).map((p) => p.gag));

describe('GagScheduler: conditions per gag', () => {
  it('chair spin and pen tap need a person who has been thinking, seated, for a few seconds', () => {
    const s = new GagScheduler(seededRandom(1));
    const thinking = snap([actor('a', { visual: 'thinking', stateFor: SETTLED_S.thinking + 1 })]);
    expect(kinds(s, thinking)).toEqual(new Set(['chairSpin', 'penTap']));
    // just started thinking: not yet
    expect(kinds(s, snap([actor('a', { visual: 'thinking', stateFor: 1 })])).size).toBe(0);
    // thinking at the whiteboard (not seated): no
    expect(kinds(s, snap([actor('a', { visual: 'thinking', seated: false })])).size).toBe(0);
    // a typing agent never
    expect(kinds(s, snap([actor('a', { visual: 'editing' })])).size).toBe(0);
  });

  it('a pen needs hands', () => {
    const s = new GagScheduler(seededRandom(1));
    const k = kinds(s, snap([actor('a', { visual: 'thinking', hasHands: false })]));
    expect(k.has('penTap')).toBe(false);
    expect(k.has('chairSpin')).toBe(true);
  });

  it('the coffee wobble needs a person who has been idle at the desk for a while', () => {
    const s = new GagScheduler(seededRandom(1));
    expect(kinds(s, snap([actor('a')]))).toEqual(new Set(['coffeeWobble']));
    expect(kinds(s, snap([actor('a', { stateFor: SETTLED_S.idle - 1 })])).size).toBe(0);
  });

  it('the pug needs an idle pug and an empty chair (another agent away from its desk)', () => {
    const s = new GagScheduler(seededRandom(1));
    const pug = actor('pug', { kind: 'pug', hasHands: false });
    expect(kinds(s, snap([pug])).size).toBe(0);
    expect(kinds(s, snap([pug, actor('p', { seated: true })])).has('pugChair')).toBe(false);
    const withAway = s.candidates(snap([pug, actor('p', { seated: false, away: true })]), LATER);
    expect(withAway.filter((c) => c.gag === 'pugChair')).toEqual([
      { gag: 'pugChair', actorId: 'pug', hostId: 'p' },
    ]);
    // a busy pug does not steal chairs
    const busyPug = actor('pug', { kind: 'pug', visual: 'editing' });
    const away = actor('p', { away: true, seated: false });
    expect(kinds(s, snap([busyPug, away])).has('pugChair')).toBe(false);
    // the pug's own chair is not "empty"
    expect(
      s.candidates(snap([actor('pug', { kind: 'pug', away: true, seated: false })]), LATER),
    ).toEqual([]);
  });

  it('the cat naps on an idle agent keyboard, or its own when nobody qualifies', () => {
    const s = new GagScheduler(seededRandom(1));
    const cat = actor('cat', { kind: 'cat', hasHands: false });
    expect(s.candidates(snap([cat]), LATER)).toEqual([
      { gag: 'catNap', actorId: 'cat', hostId: 'cat' },
    ]);
    const host = actor('h', { stateFor: SETTLED_S.host + 1 });
    expect(s.candidates(snap([cat, host]), LATER)).toEqual([
      { gag: 'catNap', actorId: 'cat', hostId: 'h' },
    ]);
    // a working agent is not a host; the cat falls back to its own keyboard
    const working = actor('w', { visual: 'editing' });
    expect(s.candidates(snap([cat, working]), LATER)).toEqual([
      { gag: 'catNap', actorId: 'cat', hostId: 'cat' },
    ]);
  });

  it('an actor that is not on stage, is on a task, or has no desk is never used', () => {
    const s = new GagScheduler(seededRandom(1));
    for (const patch of [{ shown: false }, { tasked: true }, { hasDesk: false }]) {
      expect(s.candidates(snap([actor('a', patch)]), LATER)).toEqual([]);
    }
  });
});

describe('GagScheduler: the global rules', () => {
  const eligible = () => snap([actor('a')]);

  it('nothing in the first minutes after the office opens', () => {
    const s = new GagScheduler(seededRandom(1), 1000);
    expect(s.candidates(eligible(), 1000 + FIRST_GAG_DELAY_S - 1)).toEqual([]);
    expect(s.candidates(eligible(), 1000 + FIRST_GAG_DELAY_S + 1)).not.toEqual([]);
  });

  it('never while any agent needs the owner, with reduced motion, in Focus mode, with the office busy or a bubble open', () => {
    const s = new GagScheduler(seededRandom(1));
    const others = [actor('a'), actor('b', { needsYou: true })];
    expect(s.candidates(snap(others), LATER)).toEqual([]);
    expect(s.candidates(snap([actor('a')], { reducedMotion: true }), LATER)).toEqual([]);
    expect(s.candidates(snap([actor('a')], { focus: true }), LATER)).toEqual([]);
    expect(s.candidates(snap([actor('a')], { officeBusy: true }), LATER)).toEqual([]);
    expect(s.candidates(snap([actor('a')], { bubbleOpen: true }), LATER)).toEqual([]);
    expect(s.candidates(snap([actor('a')]), LATER)).not.toEqual([]);
  });

  it('one gag at a time, then at least the global gap, then the gag cools', () => {
    const s = new GagScheduler(seededRandom(1));
    const plan = s.choose(eligible(), LATER)!;
    expect(plan.gag).toBe('coffeeWobble');
    s.started(plan, LATER);
    expect(s.running).toBe('coffeeWobble');
    expect(s.candidates(eligible(), LATER + 5)).toEqual([]);
    s.finished(LATER + 10);
    expect(s.running).toBeNull();
    expect(s.candidates(eligible(), LATER + 10 + GLOBAL_GAP_S - 1)).toEqual([]);
    // the gap is over but this gag's own cooldown is not
    expect(s.candidates(eligible(), LATER + 10 + GLOBAL_GAP_S + 1)).toEqual([]);
    expect(s.candidates(eligible(), LATER + GAG_RULES.coffeeWobble.cooldownS + 11)).not.toEqual([]);
  });

  it('an aborted gag still starts the gap and its cooldown', () => {
    const s = new GagScheduler(seededRandom(1));
    const plan = s.choose(eligible(), LATER)!;
    s.started(plan, LATER);
    s.finished(LATER + 2); // aborted two seconds in
    expect(s.candidates(eligible(), LATER + 60)).toEqual([]);
  });

  it('every gag has a cooldown of a few minutes and a positive weight', () => {
    for (const name of GAG_NAMES) {
      expect(GAG_RULES[name].cooldownS).toBeGreaterThanOrEqual(4 * 60);
      expect(GAG_RULES[name].cooldownS).toBeLessThanOrEqual(10 * 60);
      expect(GAG_RULES[name].weight).toBeGreaterThan(0);
    }
  });

  it('pick checks every few seconds, not every frame', () => {
    const s = new GagScheduler(() => 0, 0); // a generator that always fires
    const room = eligible();
    expect(s.pick(room, FIRST_GAG_DELAY_S - 1)).toBeNull();
    expect(s.pick(room, FIRST_GAG_DELAY_S + 0.1)?.gag).toBe('coffeeWobble');
    s.finished(FIRST_GAG_DELAY_S + 0.2);
    // a frame later: no new check yet
    expect(s.pick(room, FIRST_GAG_DELAY_S + 0.3)).toBeNull();
    expect(CHECK_EVERY_S).toBeGreaterThan(1);
  });
});

// Simulate hours of one-second ticks in a room that always qualifies; a gag lasts `duration`
// seconds
function simulate(
  seed: number,
  room: GagSnapshot,
  hours = 1,
  duration = 10,
): { count: number; starts: [number, string][] } {
  const s = new GagScheduler(seededRandom(seed), 0);
  const starts: [number, string][] = [];
  let endAt = -1;
  for (let t = 0; t < hours * 3600; t += 1) {
    if (s.running && t >= endAt) s.finished(t);
    if (s.running) continue;
    const plan = s.pick(room, t);
    if (plan) {
      s.started(plan, t);
      endAt = t + duration;
      starts.push([t, plan.gag]);
    }
  }
  return { count: starts.length, starts };
}

describe('GagScheduler: rarity over a simulated hour', () => {
  const room = snap([
    actor('think', { visual: 'thinking', stateFor: 60 }),
    actor('idle'),
    actor('pug', { kind: 'pug', hasHands: false }),
    actor('away', { seated: false, away: true }),
    actor('cat', { kind: 'cat', hasHands: false }),
  ]);

  it('a room with eligible actors gets about 3 to 12 gags an hour, whatever the seed', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { count } = simulate(seed, room);
      expect(count, `seed ${seed}`).toBeGreaterThanOrEqual(3);
      expect(count, `seed ${seed}`).toBeLessThanOrEqual(12);
    }
  });

  it('never twice within the global gap, never twice for one gag within its cooldown', () => {
    const { starts } = simulate(7, room, 4);
    expect(starts.length).toBeGreaterThan(10);
    for (let i = 1; i < starts.length; i++) {
      expect(starts[i]![0] - starts[i - 1]![0]).toBeGreaterThanOrEqual(GLOBAL_GAP_S + 10);
    }
    for (const gag of GAG_NAMES) {
      const times = starts.filter(([, g]) => g === gag).map(([t]) => t);
      for (let i = 1; i < times.length; i++)
        expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(GAG_RULES[gag].cooldownS);
    }
    expect(starts[0]![0]).toBeGreaterThanOrEqual(FIRST_GAG_DELAY_S);
  });

  it('a room with nothing eligible never gets one', () => {
    const empty = snap([actor('a', { visual: 'editing' }), actor('b', { visual: 'reading' })]);
    for (let seed = 1; seed <= 5; seed++) expect(simulate(seed, empty).count).toBe(0);
  });

  it('every gag turns up over a long run (none is starved)', () => {
    const total = new Set<string>();
    for (let seed = 1; seed <= 12; seed++)
      for (const [, g] of simulate(seed, room, 2).starts) total.add(g);
    expect(total).toEqual(new Set(GAG_NAMES));
  });

  it('a room that is blocked the whole hour gets none, then one soon after it unblocks', () => {
    const s = new GagScheduler(seededRandom(3), 0);
    const blocked = { ...room, focus: true };
    let count = 0;
    for (let t = 0; t < 3600; t++) if (s.pick(blocked, t)) count++;
    expect(count).toBe(0);
    let first = -1;
    for (let t = 3600; t < 3600 + 3600 && first < 0; t++) if (s.pick(room, t)) first = t;
    expect(first).toBeGreaterThan(0);
  });
});
