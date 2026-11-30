import { describe, expect, it } from 'vitest';
import type { VisualState } from '@shared/agent';
import {
  ACTIVITIES,
  ACTIVITY_BY_ID,
  TRIP_PLACES,
  type ActivityId,
  type TripPlace,
} from './activityCatalog';
import {
  ActivityScheduler,
  CADENCE_S,
  DESK_GAP_S,
  STAY_PUT_STATES,
  TRIP_COOLDOWN_S,
  TRIP_GAP_S,
  fits,
  hash01,
  maxAway,
  maxDoing,
  mayDoAnything,
  rhythmOf,
  seededRandom,
  tasteFor,
  timeOfDay,
  type LivelyActorInfo,
  type LivelyPlan,
  type LivelySnapshot,
} from './activityScheduler';

const OPEN: Record<TripPlace, number> = {
  whiteboard: 3,
  filingCabinet: 3,
  globe: 3,
  coffee: 3,
  window: 1,
};

function person(id: string, over: Partial<LivelyActorInfo> = {}): LivelyActorInfo {
  return {
    id,
    body: 'person',
    hasHands: true,
    visual: 'editing',
    stateFor: 30,
    busyFor: 120,
    idleFor: 0,
    free: true,
    away: false,
    doing: false,
    needsYou: false,
    helpers: 0,
    ...over,
  };
}

function snap(actors: LivelyActorInfo[], over: Partial<LivelySnapshot> = {}): LivelySnapshot {
  return {
    actors,
    places: OPEN,
    reducedMotion: false,
    focus: false,
    watched: true,
    stageBusy: false,
    trafficBusy: false,
    hour: 10,
    ...over,
  };
}

const isTrip = (id: ActivityId): boolean => ACTIVITY_BY_ID.get(id)?.kind === 'trip';

interface SimOptions {
  n: number;
  seconds: number;
  seed: number;
  visual?: VisualState;
  hour?: number;
  tweak?: (actors: LivelyActorInfo[], t: number) => void;
  body?: (i: number) => 'person' | 'animal';
  places?: Record<TripPlace, number>;
  extra?: Partial<LivelySnapshot>;
}

interface SimResult {
  plans: { t: number; plan: LivelyPlan }[];
  maxAway: number;
  maxDoing: number;
  // The plans, per second, with the room's state that second (for the cap checks).
  perSecond: { t: number; away: number; doing: number; plans: LivelyPlan[] }[];
}

const TRIP_SECONDS = 20;
function simulate(opts: SimOptions): SimResult {
  const rng = seededRandom(opts.seed);
  const s = new ActivityScheduler(rng);
  const actors = Array.from({ length: opts.n }, (_, i) =>
    person(`a${i}`, {
      body: opts.body?.(i) ?? 'person',
      hasHands: (opts.body?.(i) ?? 'person') === 'person',
      visual: opts.visual ?? 'editing',
      idleFor: opts.visual === 'idle' ? 60 : 0,
      busyFor: opts.visual === 'idle' ? 0 : 100,
    }),
  );
  const until = new Map<string, { at: number; trip: boolean }>();
  const plans: SimResult['plans'] = [];
  const perSecond: SimResult['perSecond'] = [];
  let maxA = 0;
  let maxD = 0;
  for (let t = 0; t < opts.seconds; t++) {
    opts.tweak?.(actors, t);
    for (const a of actors) {
      const u = until.get(a.id);
      if (u && t >= u.at) {
        until.delete(a.id);
        if (u.trip) s.finished(a.id, t);
        a.away = false;
        a.doing = false;
      }
      a.free = !until.has(a.id) && a.visual !== 'needs_approval';
      if (opts.visual !== 'idle') a.busyFor += 1;
      else a.idleFor += 1;
      a.stateFor += 1;
    }
    const got = s.tick(
      snap(actors, { places: opts.places ?? OPEN, hour: opts.hour ?? 10, ...opts.extra }),
      t,
    );
    for (const plan of got) {
      plans.push({ t, plan });
      const def = ACTIVITY_BY_ID.get(plan.activity)!;
      for (const id of [plan.actorId, plan.partnerId]) {
        if (!id) continue;
        const a = actors.find((x) => x.id === id)!;
        a.free = false;
        if (def.kind === 'trip') a.away = true;
        else a.doing = true;
        until.set(id, {
          at:
            t +
            (def.kind === 'trip' ? TRIP_SECONDS : def.steps.reduce((x, st) => x + st.seconds, 0)),
          trip: def.kind === 'trip',
        });
      }
    }
    const away = actors.filter((a) => a.away).length;
    const doing = actors.filter((a) => a.doing).length;
    maxA = Math.max(maxA, away);
    maxD = Math.max(maxD, doing);
    perSecond.push({ t, away, doing, plans: got });
  }
  return { plans, maxAway: maxA, maxDoing: maxD, perSecond };
}

describe('cadence: a working character does something small every 20 to 60 seconds', () => {
  it('each of 12 working characters starts something about every 20 to 60 s (their own rhythm)', () => {
    const r = simulate({ n: 12, seconds: 1200, seed: 7 });
    const byActor = new Map<string, number[]>();
    for (const p of r.plans) {
      if (isTrip(p.plan.activity)) continue;
      byActor.set(p.plan.actorId, [...(byActor.get(p.plan.actorId) ?? []), p.t]);
    }
    expect(byActor.size).toBe(12);
    for (const [id, times] of byActor) {
      // (a trip takes the place of a small thing for a while, so only a long enough run is judged)
      expect(times.length, id).toBeGreaterThanOrEqual(8);
      const gaps = times.slice(1).map((t, i) => t - times[i]!);
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      expect(mean, `${id} mean gap`).toBeGreaterThan(CADENCE_S[0] * 0.85 * 0.9);
      expect(mean, `${id} mean gap`).toBeLessThan(CADENCE_S[1] * 1.2 * 1.9);
    }
  });

  it('about one small thing a 40 s per character in a room of twelve: some, but never a flood', () => {
    const r = simulate({ n: 12, seconds: 900, seed: 3 });
    const small = r.plans.filter((p) => !isTrip(p.plan.activity)).length;
    expect(small).toBeGreaterThan(900 / 40); // at least one every 40 s in the whole room
    expect(small).toBeLessThan(900 / 2); // and far from one every other second
  });

  it('the first activities are spread: the room does not start in step', () => {
    const r = simulate({ n: 12, seconds: 40, seed: 11 });
    const first = new Map<string, number>();
    for (const p of r.plans) if (!first.has(p.plan.actorId)) first.set(p.plan.actorId, p.t);
    const times = [...first.values()];
    expect(times.length).toBeGreaterThan(6);
    expect(new Set(times).size).toBeGreaterThan(Math.min(times.length, 6));
    expect(Math.min(...times)).toBeGreaterThanOrEqual(5);
  });

  it('every character has its own rhythm and its own taste, and they never change', () => {
    const rhythms = new Set(
      Array.from({ length: 12 }, (_, i) => rhythmOf(`agent-${i}`).toFixed(3)),
    );
    expect(rhythms.size).toBeGreaterThan(8);
    for (let i = 0; i < 40; i++) {
      const r = rhythmOf(`agent-${i}`);
      expect(r).toBeGreaterThanOrEqual(0.85);
      expect(r).toBeLessThanOrEqual(1.2);
      for (const def of ACTIVITIES) {
        const t = tasteFor(`agent-${i}`, def.id);
        expect(t).toBeGreaterThanOrEqual(0.55);
        expect(t).toBeLessThanOrEqual(1.6);
      }
    }
    expect(rhythmOf('x')).toBe(rhythmOf('x'));
    expect(tasteFor('x', 'coffee')).toBe(tasteFor('x', 'coffee'));
    // two characters differ in what they like
    const likes = (id: string) =>
      [...ACTIVITIES].sort((a, b) => tasteFor(id, b.id) - tasteFor(id, a.id))[0]!.id;
    expect(new Set(Array.from({ length: 12 }, (_, i) => likes(`agent-${i}`))).size).toBeGreaterThan(
      2,
    );
  });

  it('is deterministic for a seed', () => {
    const a = simulate({ n: 8, seconds: 300, seed: 21 });
    const b = simulate({ n: 8, seconds: 300, seed: 21 });
    expect(a.plans).toEqual(b.plans);
    const c = simulate({ n: 8, seconds: 300, seed: 22 });
    expect(c.plans).not.toEqual(a.plans);
  });

  it('the hash is a stable number in [0, 1)', () => {
    for (const s of ['', 'a', 'agent-17', 'x'.repeat(200)]) {
      const h = hash01(s);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      expect(hash01(s)).toBe(h);
    }
  });
});

describe('caps: how many may be away or doing at once, and how fast they leave', () => {
  it('maxAway and maxDoing grow with the room and stop at 3', () => {
    expect([0, 1, 2, 3, 4, 7, 8, 12].map(maxAway)).toEqual([0, 1, 1, 1, 2, 2, 3, 3]);
    expect([0, 1, 4, 5, 8, 9, 12].map(maxDoing)).toEqual([0, 1, 1, 2, 2, 3, 3]);
  });

  it.each([1, 2, 3, 4, 6, 8, 12])(
    'a room of %i never has more away or doing than its caps (30 seeds)',
    (n) => {
      for (let seed = 1; seed <= 30; seed++) {
        for (const visual of ['editing', 'idle'] as VisualState[]) {
          const r = simulate({ n, seconds: 420, seed, visual });
          // a chat is two characters away: one more than the room's usual cap is allowed for it,
          // never more than two
          expect(r.maxAway, `n=${n} seed=${seed} ${visual}`).toBeLessThanOrEqual(
            Math.max(maxAway(n), n >= 2 ? 2 : 0),
          );
          expect(r.maxDoing, `n=${n} seed=${seed} ${visual}`).toBeLessThanOrEqual(maxDoing(n));
        }
      }
    },
  );

  it('a room of twelve reaches its caps but not beyond (the cap is used, not just respected)', () => {
    const r = simulate({ n: 12, seconds: 1800, seed: 5, visual: 'idle' });
    expect(r.maxAway).toBeGreaterThanOrEqual(2);
    expect(r.maxAway).toBeLessThanOrEqual(3);
  });

  it('departures are TRIP_GAP_S apart and desk starts DESK_GAP_S apart, whoever they are', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = simulate({ n: 12, seconds: 600, seed, visual: seed % 2 ? 'editing' : 'idle' });
      const trips = r.plans.filter((p) => isTrip(p.plan.activity)).map((p) => p.t);
      for (let i = 1; i < trips.length; i++)
        expect(trips[i]! - trips[i - 1]!).toBeGreaterThanOrEqual(TRIP_GAP_S);
      const desk = r.plans.filter((p) => !isTrip(p.plan.activity)).map((p) => p.t);
      for (let i = 1; i < desk.length; i++)
        expect(desk[i]! - desk[i - 1]!).toBeGreaterThanOrEqual(Math.floor(DESK_GAP_S));
    }
  });

  it('one desk start and one departure at most in any second', () => {
    const r = simulate({ n: 12, seconds: 600, seed: 9 });
    for (const sec of r.perSecond) {
      expect(sec.plans.filter((p) => !isTrip(p.activity)).length).toBeLessThanOrEqual(1);
      expect(sec.plans.filter((p) => isTrip(p.activity)).length).toBeLessThanOrEqual(1);
    }
  });

  it('a character that just came back does not leave again for TRIP_COOLDOWN_S', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = simulate({ n: 3, seconds: 900, seed, visual: 'idle' });
      const left = new Map<string, number[]>();
      for (const p of r.plans) {
        if (!isTrip(p.plan.activity)) continue;
        for (const id of [p.plan.actorId, p.plan.partnerId]) {
          if (id) left.set(id, [...(left.get(id) ?? []), p.t]);
        }
      }
      for (const [id, times] of left)
        for (let i = 1; i < times.length; i++)
          expect(
            times[i]! - times[i - 1]! - TRIP_SECONDS,
            `${id} seed ${seed}`,
          ).toBeGreaterThanOrEqual(TRIP_COOLDOWN_S - 1);
    }
  });

  it('the same small thing is not repeated inside its own cooldown for one character', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const r = simulate({ n: 4, seconds: 900, seed });
      const last = new Map<string, number>();
      for (const p of r.plans) {
        const key = `${p.plan.actorId}:${p.plan.activity}`;
        const def = ACTIVITY_BY_ID.get(p.plan.activity)!;
        const before = last.get(key);
        if (before !== undefined) expect(p.t - before, key).toBeGreaterThanOrEqual(def.cooldownS);
        last.set(key, p.t);
      }
    }
  });
});

describe('state safety: nothing for a character the owner has to find', () => {
  const states: VisualState[] = [
    'idle',
    'thinking',
    'reading',
    'editing',
    'running',
    'web',
    'needs_approval',
    'error',
    'blocked',
    'done',
    'subagent',
  ];

  it('never plans anything for a character that needs the owner, shows an error or a block, or is not free (random states, 60 seeds)', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rng = seededRandom(seed);
      const s = new ActivityScheduler(seededRandom(seed + 1000));
      for (let t = 0; t < 600; t++) {
        const actors = Array.from({ length: 8 }, (_, i) =>
          person(`a${i}`, {
            visual: states[Math.floor(rng() * states.length)]!,
            stateFor: rng() * 60,
            busyFor: rng() * 300,
            idleFor: rng() * 100,
            free: rng() > 0.15,
            needsYou: rng() < 0.15,
            away: rng() < 0.1,
            doing: rng() < 0.1,
            hasHands: rng() > 0.2,
            body: rng() < 0.2 ? 'animal' : 'person',
          }),
        );
        for (const plan of s.tick(snap(actors, { hour: rng() * 24 }), t)) {
          for (const id of [plan.actorId, plan.partnerId]) {
            if (!id) continue;
            const a = actors.find((x) => x.id === id)!;
            expect(a.needsYou, `${plan.activity} for ${id} who needs you`).toBe(false);
            expect(a.free, `${plan.activity} for ${id} who is not free`).toBe(true);
            expect(STAY_PUT_STATES.includes(a.visual), `${plan.activity} in ${a.visual}`).toBe(
              false,
            );
            const def = ACTIVITY_BY_ID.get(plan.activity)!;
            expect(def.body).toBe(a.body);
            if (def.hands) expect(a.hasHands).toBe(true);
            expect(fits(def, a), `${plan.activity} does not fit ${a.visual}`).toBe(true);
          }
        }
      }
    }
  });

  it('mayDoAnything is false for needs-you, error, blocked, web and a character that is not free', () => {
    for (const v of ['needs_approval', 'error', 'blocked', 'web'] as VisualState[])
      expect(mayDoAnything(person('x', { visual: v }))).toBe(false);
    expect(mayDoAnything(person('x', { needsYou: true }))).toBe(false);
    expect(mayDoAnything(person('x', { free: false }))).toBe(false);
    expect(mayDoAnything(person('x'))).toBe(true);
  });

  it('while anybody needs the owner the loud small things wait, at most one character is away and nobody chats', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = simulate({
        n: 8,
        seconds: 500,
        seed,
        tweak: (actors) => {
          actors[7]!.needsYou = true;
          actors[7]!.visual = 'needs_approval';
        },
      });
      for (const p of r.plans) {
        const def = ACTIVITY_BY_ID.get(p.plan.activity)!;
        if (def.kind === 'desk') expect(def.quiet, p.plan.activity).toBe(true);
        expect(def.pair, p.plan.activity).toBeFalsy();
      }
      expect(r.maxAway).toBeLessThanOrEqual(1);
      expect(r.plans.every((p) => p.plan.actorId !== 'a7' && p.plan.partnerId !== 'a7')).toBe(true);
    }
  });

  it('an agent that starts needing the owner stops being chosen at once (and nobody else leaves for a chat)', () => {
    const r = simulate({
      n: 4,
      seconds: 600,
      seed: 4,
      visual: 'idle',
      tweak: (actors, t) => {
        if (t >= 300) {
          actors[0]!.needsYou = true;
          actors[0]!.visual = 'needs_approval';
        }
      },
    });
    expect(r.plans.filter((p) => p.t >= 300 && p.plan.activity === 'chat')).toHaveLength(0);
    expect(
      r.plans.filter((p) => p.t >= 300 && (p.plan.actorId === 'a0' || p.plan.partnerId === 'a0')),
    ).toHaveLength(0);
  });
});

describe('the owner’s switches: Focus, reduced motion, nobody watching, the room changing', () => {
  const base = (): LivelyActorInfo[] => Array.from({ length: 6 }, (_, i) => person(`a${i}`));
  it.each([
    ['Focus mode', { focus: true }],
    ['reduced motion', { reducedMotion: true }],
    ['nobody looking', { watched: false }],
    ['the room changing', { stageBusy: true }],
  ] as const)('%s: nothing at all, ever', (_name, over) => {
    const s = new ActivityScheduler(seededRandom(1));
    for (let t = 0; t < 600; t++) expect(s.tick(snap(base(), over), t)).toEqual([]);
  });

  it('then it starts when the switch is off (the same scheduler, no leftover delay beyond the first one)', () => {
    const s = new ActivityScheduler(seededRandom(1));
    for (let t = 0; t < 100; t++) s.tick(snap(base(), { focus: true }), t);
    let started = 0;
    for (let t = 100; t < 160; t++) started += s.tick(snap(base()), t).length;
    expect(started).toBeGreaterThan(0);
  });

  it('floor traffic (a handoff run, a visit) holds the trips and not the small things', () => {
    const r = simulate({
      n: 6,
      seconds: 400,
      seed: 2,
      visual: 'idle',
      extra: { trafficBusy: true },
    });
    expect(r.plans.filter((p) => isTrip(p.plan.activity))).toHaveLength(0);
    expect(r.plans.length).toBeGreaterThan(0);
  });
});

describe('places: a trip needs a place that leaves the walkways open', () => {
  const closed: Record<TripPlace, number> = {
    whiteboard: 0,
    filingCabinet: 0,
    globe: 0,
    coffee: 0,
    window: 0,
  };

  it('with every place closed nobody leaves their desk', () => {
    const r = simulate({ n: 8, seconds: 900, seed: 6, visual: 'idle', places: closed });
    expect(r.plans.filter((p) => isTrip(p.plan.activity))).toHaveLength(0);
  });

  it.each(TRIP_PLACES)(
    'trips to %s only happen while it is open, and to no other place',
    (place) => {
      const open = { ...closed, [place]: 3 } as Record<TripPlace, number>;
      const r = simulate({ n: 8, seconds: 1500, seed: 8, visual: 'idle', places: open });
      for (const p of r.plans) {
        const def = ACTIVITY_BY_ID.get(p.plan.activity)!;
        if (def.kind === 'trip') expect(def.place).toBe(place);
      }
    },
  );

  it('a chat needs two free spots', () => {
    const one = { ...closed, coffee: 1 } as Record<TripPlace, number>;
    const r = simulate({ n: 6, seconds: 1500, seed: 12, visual: 'idle', places: one });
    expect(r.plans.filter((p) => p.plan.activity === 'chat')).toHaveLength(0);
    const two = { ...closed, coffee: 2 } as Record<TripPlace, number>;
    const r2 = simulate({ n: 6, seconds: 1500, seed: 12, visual: 'idle', places: two });
    expect(r2.plans.filter((p) => p.plan.activity === 'chat').length).toBeGreaterThan(0);
  });

  it('a chat is two different resting characters, never the same twice', () => {
    const r = simulate({ n: 6, seconds: 2000, seed: 14, visual: 'idle' });
    const chats = r.plans.filter((p) => p.plan.activity === 'chat');
    expect(chats.length).toBeGreaterThan(0);
    for (const c of chats) {
      expect(c.plan.partnerId).toBeDefined();
      expect(c.plan.partnerId).not.toBe(c.plan.actorId);
    }
  });
});

describe('who does what: bodies, states, how long', () => {
  it('animals get animal activities and people people’s; hands only for hands', () => {
    const r = simulate({
      n: 6,
      seconds: 1200,
      seed: 15,
      body: (i) => (i % 3 === 0 ? 'animal' : 'person'),
    });
    for (const p of r.plans) {
      const def = ACTIVITY_BY_ID.get(p.plan.activity)!;
      const animal = Number(p.plan.actorId.slice(1)) % 3 === 0;
      expect(def.body, p.plan.activity).toBe(animal ? 'animal' : 'person');
    }
    expect(r.plans.some((p) => ACTIVITY_BY_ID.get(p.plan.activity)!.body === 'animal')).toBe(true);
  });

  it('a character without hands never gets a mug, a pen or a phone', () => {
    const s = new ActivityScheduler(seededRandom(3));
    const handless = (id: string) => person(id, { hasHands: false });
    for (let t = 0; t < 900; t++)
      for (const plan of s.tick(snap([handless('a'), handless('b'), handless('c')]), t))
        expect(ACTIVITY_BY_ID.get(plan.activity)!.hands, plan.activity).toBe(false);
  });

  it('a thinking character sketches, a reading one looks something up, a long turn earns a coffee, rest earns a stroll to the window', () => {
    const seen = new Set<ActivityId>();
    for (let seed = 1; seed <= 40; seed++) {
      for (const [visual, extra] of [
        ['thinking', { busyFor: 200 }],
        ['reading', { busyFor: 200 }],
        ['editing', { busyFor: 400 }],
        ['idle', { busyFor: 0, idleFor: 60 }],
      ] as const) {
        const s = new ActivityScheduler(seededRandom(seed));
        for (let t = 0; t < 700; t++)
          for (const plan of s.tick(
            snap(
              [
                person('a', { visual, stateFor: 30, ...extra }),
                person('b', { visual, stateFor: 30, ...extra }),
              ],
              { hour: 18 },
            ),
            t,
          )) {
            seen.add(plan.activity);
            const def = ACTIVITY_BY_ID.get(plan.activity)!;
            if (plan.activity === 'sketch') expect(['thinking', 'subagent']).toContain(visual);
            if (plan.activity === 'lookup') expect(['reading', 'thinking']).toContain(visual);
            if (plan.activity === 'window') expect(visual).toBe('idle');
            expect(def.states).toContain(visual);
          }
      }
    }
    for (const a of [
      'sketch',
      'lookup',
      'coffee',
      'window',
      'chat',
      'sip',
      'glance',
      'stretch',
      'notepad',
    ] as ActivityId[])
      expect(seen.has(a), a).toBe(true);
  });

  it('a look over at the helper needs a helper at work, and only then', () => {
    const helperActivities = (helpers: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 15; seed++) {
        const s = new ActivityScheduler(seededRandom(seed));
        for (let t = 0; t < 600; t++)
          n += s
            .tick(snap([person('a', { visual: 'subagent', helpers }), person('b', { helpers })]), t)
            .filter((p) => p.activity === 'peekHelper').length;
      }
      return n;
    };
    expect(helperActivities(0)).toBe(0);
    expect(helperActivities(2)).toBeGreaterThan(0);
  });

  it('nothing starts as the very first thing a state does, and the long ones need a long turn', () => {
    const s = new ActivityScheduler(seededRandom(2));
    for (let t = 0; t < 900; t++)
      expect(s.tick(snap([person('a', { stateFor: 1 }), person('b', { stateFor: 2 })]), t)).toEqual(
        [],
      );
    const fresh = person('a', { stateFor: 30, busyFor: 5 });
    expect(fits(ACTIVITY_BY_ID.get('coffee')!, fresh)).toBe(false);
    expect(fits(ACTIVITY_BY_ID.get('stretch')!, fresh)).toBe(false);
    expect(fits(ACTIVITY_BY_ID.get('coffee')!, { ...fresh, busyFor: 120 })).toBe(true);
    expect(
      fits(ACTIVITY_BY_ID.get('coffee')!, { ...fresh, visual: 'idle', busyFor: 0, idleFor: 5 }),
    ).toBe(false);
    expect(
      fits(ACTIVITY_BY_ID.get('coffee')!, { ...fresh, visual: 'idle', busyFor: 0, idleFor: 30 }),
    ).toBe(true);
  });
});

describe('time of day tilts the choice', () => {
  const count = (hour: number, activity: ActivityId, visual: VisualState): number => {
    let n = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const s = new ActivityScheduler(seededRandom(seed));
      for (let t = 0; t < 900; t++) {
        const actors = [0, 1, 2, 3].map((i) =>
          person(`a${i}`, { visual, idleFor: 60, busyFor: visual === 'idle' ? 0 : 200 }),
        );
        n += s.tick(snap(actors, { hour }), t).filter((p) => p.activity === activity).length;
      }
    }
    return n;
  };

  it('coffee is likelier in the morning than late in the evening', () => {
    expect(count(9, 'coffee', 'editing')).toBeGreaterThan(count(20, 'coffee', 'editing'));
  });

  it('the window is likelier at dusk than at noon', () => {
    expect(count(18.5, 'window', 'idle')).toBeGreaterThan(count(12, 'window', 'idle'));
  });

  it('the factors are plain numbers in a sane range for every activity and hour', () => {
    for (const def of ACTIVITIES)
      for (let h = 0; h < 24; h += 0.5) {
        const f = timeOfDay(def.id, h);
        expect(f).toBeGreaterThanOrEqual(0.4);
        expect(f).toBeLessThanOrEqual(2.1);
      }
    expect(timeOfDay('coffee', 25)).toBe(timeOfDay('coffee', 1));
  });
});

describe('the scheduler keeps no clock and no randomness of its own', () => {
  it('forget and reset drop the books', () => {
    const s = new ActivityScheduler(seededRandom(1));
    const actors = [person('a'), person('b')];
    for (let t = 0; t < 60; t++) s.tick(snap(actors), t);
    s.forget('a');
    s.reset();
    // after a reset the first delay applies again: nothing in the first few seconds
    expect(s.tick(snap(actors), 100)).toEqual([]);
    expect(s.tick(snap(actors), 102)).toEqual([]);
  });
});
