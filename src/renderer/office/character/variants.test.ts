import { describe, expect, it } from 'vitest';
import {
  ANIM_STATES,
  type AnimChoice,
  type AnimState,
  type SignatureMove,
} from '@shared/character';
import {
  FADE_URGENT,
  MAX_FINISH_WAIT,
  Performer,
  SIGNATURE_CHANCE,
  pickWeighted,
  type ClipInfo,
  type PerformerPlan,
} from './variants';

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const choice = (ref: string, weight = 1): AnimChoice => ({ ref, weight });

function plan(
  animations: Partial<Record<AnimState, AnimChoice[]>>,
  signatures: SignatureMove[] = [],
): PerformerPlan {
  const full = {} as Record<AnimState, readonly AnimChoice[]>;
  for (const s of ANIM_STATES) full[s] = animations[s] ?? [choice('proc:idle.rest')];
  return { animations: full, signatures };
}

const loop = (duration = 4): ClipInfo => ({ duration, oneShot: false, seatedOnly: false });
const once = (duration: number): ClipInfo => ({ duration, oneShot: true, seatedOnly: false });

function performer(p: PerformerPlan, infos: Record<string, ClipInfo>, seed = 1): Performer {
  return new Performer(p, { info: (ref) => infos[ref] ?? null, random: seeded(seed) });
}

describe('pickWeighted', () => {
  it('follows the weights', () => {
    const rng = seeded(7);
    const counts = { a: 0, b: 0 };
    for (let i = 0; i < 4000; i++) {
      counts[pickWeighted([choice('a', 3), choice('b', 1)], rng)!.ref as 'a' | 'b']++;
    }
    expect(counts.a / counts.b).toBeGreaterThan(2.6);
    expect(counts.a / counts.b).toBeLessThan(3.4);
  });

  it('never repeats the excluded ref while there is another choice', () => {
    const rng = seeded(3);
    for (let i = 0; i < 500; i++) {
      expect(pickWeighted([choice('a'), choice('b'), choice('c')], rng, 'b')!.ref).not.toBe('b');
    }
    // A near-zero-weight fallback does not count as a real alternative: no forced alternation onto
    // it.
    const picks = new Set<string>();
    for (let i = 0; i < 200; i++)
      picks.add(pickWeighted([choice('clip', 3), choice('proc', 0.02)], rng, 'clip')!.ref);
    expect(picks).toEqual(new Set(['clip', 'proc']));
    let proc = 0;
    for (let i = 0; i < 400; i++)
      if (pickWeighted([choice('clip', 3), choice('proc', 0.02)], rng, 'clip')!.ref === 'proc')
        proc++;
    expect(proc).toBeLessThan(10);
    // ...but with a single choice it has to
    expect(pickWeighted([choice('a')], rng, 'a')!.ref).toBe('a');
    expect(pickWeighted([], rng)).toBeNull();
  });
});

describe('Performer', () => {
  const infos = {
    'proc:idle.rest': loop(3),
    'proc:idle.look': loop(3),
    'proc:idle.stretch': once(2),
    'proc:idle.sip': once(2),
    'proc:type.fast': loop(5),
    'proc:type.slow': loop(5),
    'proc:wave': once(2),
    'proc:approval.wave': loop(4),
    'proc:err': loop(4),
    'clip:Walk_A': { duration: 5, oneShot: false, seatedOnly: false, standingOnly: true },
    'clip:Walk_B': { duration: 5, oneShot: false, seatedOnly: false, standingOnly: true },
    'clip:Sit': { duration: 5, oneShot: false, seatedOnly: true },
    'proc:sig.a': once(2),
  } satisfies Record<string, ClipInfo>;

  it('starts working states with their first (most readable) variant', () => {
    const p = plan({ type: [choice('proc:type.fast', 1), choice('proc:type.slow', 100)] });
    for (let seed = 1; seed < 20; seed++) {
      const perf = performer(p, infos, seed);
      expect(perf.step(0.016, 'type', true).ref).toBe('proc:type.fast');
    }
  });

  it('never repeats the same variant twice in a row inside one state', () => {
    const p = plan({
      idle: [choice('proc:idle.rest', 5), choice('proc:idle.look', 2), choice('proc:idle.sip', 1)],
    });
    const perf = performer(p, infos, 11);
    let prev = '';
    let switches = 0;
    for (let i = 0; i < 6000; i++) {
      const pick = perf.step(0.05, 'idle', true);
      if (pick.changed) {
        expect(pick.ref).not.toBe(prev);
        prev = pick.ref;
        switches++;
      }
    }
    expect(switches).toBeGreaterThan(20);
  });

  it('plays a signature move roughly once in eight picks', () => {
    const sig: SignatureMove = {
      id: 'a',
      label: 'A',
      ref: 'proc:sig.a',
      states: ['idle'],
      weight: 1,
    };
    const p = plan({ idle: [choice('proc:idle.rest', 4), choice('proc:idle.look', 4)] }, [sig]);
    const perf = performer(p, infos, 5);
    let picks = 0;
    let sigs = 0;
    for (let i = 0; i < 40000; i++) {
      const pick = perf.step(0.05, 'idle', true);
      if (pick.changed) {
        picks++;
        if (perf.activeSignature === 'a') sigs++;
      }
    }
    const rate = sigs / picks;
    expect(picks).toBeGreaterThan(500);
    expect(rate).toBeGreaterThan(SIGNATURE_CHANCE * 0.6);
    expect(rate).toBeLessThan(SIGNATURE_CHANCE * 1.5);
  });

  it('only fires a signature in the states it lists', () => {
    const sig: SignatureMove = {
      id: 'a',
      label: 'A',
      ref: 'proc:sig.a',
      states: ['celebrate'],
      weight: 1,
    };
    const p = plan({ idle: [choice('proc:idle.rest'), choice('proc:idle.look')] }, [sig]);
    const perf = performer(p, infos, 9);
    for (let i = 0; i < 4000; i++) {
      perf.step(0.05, 'idle', true);
      expect(perf.activeSignature).toBeNull();
    }
  });

  it('chains idle routines: stretch tends to be followed by a sip', () => {
    const p = plan({
      idle: [
        choice('proc:idle.stretch', 1),
        choice('proc:idle.sip', 1),
        choice('proc:idle.rest', 20),
        choice('proc:idle.look', 20),
      ],
    });
    const after = { sip: 0, other: 0 };
    for (let seed = 1; seed < 200; seed++) {
      const perf = performer(p, infos, seed);
      // Force the first pick to be the stretch by playing it as the current one.
      perf.step(0.016, 'idle', true);
      let guard = 0;
      while (perf.currentRef !== 'proc:idle.stretch' && guard++ < 2000)
        perf.step(0.5, 'idle', true);
      if (perf.currentRef !== 'proc:idle.stretch') continue;
      let next: string | null = null;
      guard = 0;
      while (next === null && guard++ < 200) {
        const pick = perf.step(0.25, 'idle', true);
        if (pick.changed) next = pick.ref;
      }
      if (next === 'proc:idle.sip') after.sip++;
      else after.other++;
    }
    // Without the routine a sip is 1 in 41; with it, more than one in five
    expect(after.sip / (after.sip + after.other)).toBeGreaterThan(0.2);
  });

  it('finishes a nearly-done one-shot before a calm state change, but cuts in at once for urgent ones', () => {
    const p = plan({
      idle: [choice('proc:idle.stretch')],
      type: [choice('proc:type.fast')],
      needsApproval: [choice('proc:approval.wave')],
    });
    const calm = performer(p, infos, 2);
    calm.step(0.016, 'idle', true);
    expect(calm.currentRef).toBe('proc:idle.stretch');
    // The stretch has about 2 s; run until less than MAX_FINISH_WAIT is left.
    for (let t = 0; t < 1.2; t += 0.1) calm.step(0.1, 'idle', true);
    const wait = calm.step(0.01, 'type', true);
    expect(wait.changed).toBe(false);
    expect(calm.currentRef).toBe('proc:idle.stretch');
    // It switches once the stretch is over
    let switched: string | null = null;
    for (let i = 0; i < 40 && switched === null; i++) {
      const pick = calm.step(0.1, 'type', true);
      if (pick.changed) switched = pick.ref;
    }
    expect(switched).toBe('proc:type.fast');

    const urgent = performer(p, infos, 2);
    urgent.step(0.016, 'idle', true);
    for (let t = 0; t < 1.2; t += 0.1) urgent.step(0.1, 'idle', true);
    const cut = urgent.step(0.01, 'needsApproval', true);
    expect(cut.changed).toBe(true);
    expect(cut.ref).toBe('proc:approval.wave');
    expect(cut.fade).toBe(FADE_URGENT);
    expect(MAX_FINISH_WAIT).toBeGreaterThan(0);
  });

  it('cuts a one-shot that still has a long way to go', () => {
    const p = plan({ idle: [choice('proc:idle.stretch')], type: [choice('proc:type.fast')] });
    const perf = performer(p, infos, 4);
    perf.step(0.016, 'idle', true);
    const pick = perf.step(0.1, 'type', true);
    expect(pick.changed).toBe(true);
    expect(pick.ref).toBe('proc:type.fast');
  });

  it('blends between 0.2 and 0.35 seconds', () => {
    const p = plan({
      idle: [choice('proc:idle.rest')],
      type: [choice('proc:type.fast')],
      needsApproval: [choice('proc:approval.wave')],
    });
    const perf = performer(p, infos, 6);
    const fades = [
      perf.step(0.016, 'idle', true).fade,
      perf.step(0.016, 'type', true).fade,
      perf.step(0.016, 'needsApproval', true).fade,
    ];
    for (const f of fades) {
      expect(f).toBeGreaterThanOrEqual(0.2);
      expect(f).toBeLessThanOrEqual(0.35);
    }
  });

  it('skips seated-only clips while standing and standing-only clips while seated', () => {
    const p = plan({
      idle: [choice('clip:Sit', 100), choice('clip:Walk_A', 100), choice('proc:idle.rest', 0.01)],
    });
    for (let seed = 1; seed < 30; seed++) {
      const seated = performer(p, infos, seed);
      expect(seated.step(0.016, 'idle', true).ref).not.toBe('clip:Walk_A');
      const standing = performer(p, infos, seed);
      expect(standing.step(0.016, 'idle', false).ref).not.toBe('clip:Sit');
    }
  });

  it('falls back to what can play when a clip is not loaded', () => {
    const p = plan({ idle: [choice('clip:NotLoaded', 100), choice('proc:idle.rest', 1)] });
    const perf = performer(p, infos, 8);
    for (let i = 0; i < 100; i++) {
      perf.step(0.5, 'idle', true);
      expect(perf.currentRef).toBe('proc:idle.rest');
    }
  });

  it('survives a pool where nothing can play', () => {
    const p = plan({ idle: [choice('clip:Nope')] });
    const perf = performer(p, infos, 1);
    expect(perf.step(0.016, 'idle', true).ref).toBe('proc:idle.rest');
  });

  it('keeps one walk variant for the whole trip', () => {
    const p = plan({ walk: [choice('clip:Walk_A'), choice('clip:Walk_B')] });
    const perf = performer(p, infos, 3);
    const first = perf.step(0.016, 'walk', false).ref;
    for (let i = 0; i < 2000; i++) {
      const pick = perf.step(0.05, 'walk', false);
      expect(pick.changed).toBe(false);
      expect(perf.currentRef).toBe(first);
    }
  });

  it('plays a named signature on request (the picker card)', () => {
    const sig: SignatureMove = {
      id: 'a',
      label: 'A',
      ref: 'proc:sig.a',
      states: ['celebrate'],
      weight: 1,
    };
    const perf = performer(plan({}, [sig]), infos, 1);
    const pick = perf.playSignature('a', false);
    expect(pick?.ref).toBe('proc:sig.a');
    expect(perf.activeSignature).toBe('a');
    expect(perf.playSignature('nope', false)).toBeNull();
  });

  it('two characters in the same state do not loop in step', () => {
    const p = plan({ idle: [choice('proc:idle.rest', 1), choice('proc:idle.look', 1)] });
    const a = performer(p, infos, 100);
    const b = performer(p, infos, 200);
    const switchesA: number[] = [];
    const switchesB: number[] = [];
    for (let i = 0; i < 600; i++) {
      if (a.step(0.1, 'idle', true).changed) switchesA.push(i);
      if (b.step(0.1, 'idle', true).changed) switchesB.push(i);
    }
    expect(switchesA).not.toEqual(switchesB);
  });
});

describe('Performer.setPrefer: a finished agent rests', () => {
  const rest = {
    'proc:idle.handsBehindHead': once(5),
    'proc:idle.rest': loop(3),
    'proc:idle.phone': once(6),
    'proc:idle.look': loop(3),
    'proc:animal.sitStretch': once(3),
  };
  const idlePool = [
    choice('proc:idle.rest', 3),
    choice('proc:idle.phone', 3),
    choice('proc:idle.look', 3),
    choice('proc:idle.handsBehindHead', 1),
  ];
  const lean = { 'proc:idle.handsBehindHead': 6, 'proc:idle.rest': 1 };

  function picks(p: Performer, n: number): string[] {
    const out: string[] = [];
    for (let i = 0; i < n * 80; i++) {
      const pick = p.step(0.1, 'idle', true);
      if (pick.changed) out.push(pick.ref);
    }
    return out;
  }

  it('opens with the first ref it has and only ever plays the leaned ones', () => {
    const perf = performer(plan({ idle: idlePool }), rest, 5);
    perf.setPrefer(lean);
    const played = picks(perf, 40);
    expect(played[0]).toBe('proc:idle.handsBehindHead');
    expect(new Set(played)).toEqual(new Set(['proc:idle.handsBehindHead', 'proc:idle.rest']));
  });

  it('plays the whole idle pool again once the lean is lifted', () => {
    const perf = performer(plan({ idle: idlePool }), rest, 5);
    perf.setPrefer(lean);
    picks(perf, 5);
    perf.setPrefer(null);
    const played = new Set(picks(perf, 80));
    expect(played.has('proc:idle.phone')).toBe(true);
    expect(played.has('proc:idle.look')).toBe(true);
  });

  it('ignores refs the character does not have, and keeps its normal pool when none match', () => {
    const perf = performer(plan({ idle: idlePool }), rest, 9);
    perf.setPrefer({ 'proc:animal.sitStretch': 4, 'proc:nothing.here': 9 });
    const played = new Set(picks(perf, 60));
    expect(played.has('proc:animal.sitStretch')).toBe(false);
    expect(played.size).toBeGreaterThan(2); // the normal mix
  });

  it('lets an animal lean on its own stretch', () => {
    const perf = performer(
      plan({ idle: [choice('proc:animal.sitStretch', 0.8), choice('proc:animal.sit', 5)] }),
      { ...rest, 'proc:animal.sit': loop(4) },
      3,
    );
    perf.setPrefer({
      'proc:idle.handsBehindHead': 6,
      'proc:animal.sitStretch': 4,
      'proc:animal.sit': 1,
    });
    expect(picks(perf, 3)[0]).toBe('proc:animal.sitStretch');
  });

  it('leaves every other state alone', () => {
    const perf = performer(plan({ type: [choice('proc:type.fast'), choice('proc:type.slow')] }), {
      ...rest,
      'proc:type.fast': loop(5),
      'proc:type.slow': loop(5),
    });
    perf.setPrefer(lean);
    expect(perf.step(0.1, 'type', true).ref).toBe('proc:type.fast');
  });
});
