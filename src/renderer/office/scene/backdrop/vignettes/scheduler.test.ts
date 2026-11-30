import { describe, expect, it } from 'vitest';
import type { TimeOfDayName } from '../../../../shared/theme/sceneTokens';
import type { Season } from '../motion';
import type { StageId } from '../theme';
import {
  EVENT_COOLDOWN_SECONDS,
  EVENT_PATIENCE_SECONDS,
  INTERVALS,
  MAX_ACTIVE,
  RARE_PER_DAY,
  RETRY_SECONDS,
  SUSPEND_FADE_SECONDS,
  VignetteScheduler,
  type TickContext,
} from './scheduler';
import type { Rarity, VignetteDef } from './types';

function def(
  id: string,
  rarity: Rarity,
  stage: StageId,
  extra: Partial<VignetteDef> = {},
): VignetteDef {
  return { id, rarity, stage, duration: 20, actors: [], beats: [], ...extra };
}
const STAGE_LIST: StageId[] = ['road', 'runway', 'path', 'pond', 'sky', 'rail'];
const CATALOG: VignetteDef[] = [
  ...STAGE_LIST.map((s, i) => def(`common-${i}`, 'common', s, { duration: 12 })),
  ...STAGE_LIST.map((s, i) => def(`uncommon-${i}`, 'uncommon', s, { duration: 30 })),
  def('rare-a', 'rare', 'sky', { duration: 30 }),
  def('rare-b', 'rare', 'path', { duration: 30 }),
];

const ctx = (over: Partial<TickContext> = {}): TickContext => ({
  allowed: true,
  preset: 'day',
  season: 'summer',
  day: 1,
  ...over,
});

function simulate(
  scheduler: VignetteScheduler,
  seconds: number,
  context: (t: number) => TickContext = () => ctx(),
  dt = 0.5,
): { id: string; at: number }[] {
  const started: { id: string; at: number }[] = [];
  for (let t = 0; t < seconds; t += dt) {
    for (const run of scheduler.tick(dt, context(t))) started.push({ id: run.def.id, at: t });
  }
  return started;
}

describe('rarity rates', () => {
  const mean = (r: readonly [number, number]) => (r[0] + r[1]) / 2;

  it('starts a common one about every 14-40 s over simulated hours (tuning.ts)', () => {
    const scheduler = new VignetteScheduler(CATALOG, 7);
    const hours = 4;
    const started = simulate(scheduler, hours * 3600);
    const commons = started.filter((s) => s.id.startsWith('common'));
    const perHour = commons.length / hours;
    // mean interval 27 s -> 133 per hour; a quiet spell is cut short (the pull), so it can run a
    // little over
    expect(perHour).toBeGreaterThan(3600 / INTERVALS.common.every[1]);
    expect(perHour).toBeLessThan((1.6 * 3600) / mean(INTERVALS.common.every));
    // no two commons closer than the shortest interval apart, except retries after a clash
    const gaps = commons.slice(1).map((s, i) => s.at - commons[i]!.at);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(INTERVALS.common.every[0] - 1);
  });

  it('starts an uncommon one every 70-170 s', () => {
    const scheduler = new VignetteScheduler(CATALOG, 11);
    const hours = 6;
    const started = simulate(scheduler, hours * 3600);
    const perHour = started.filter((s) => s.id.startsWith('uncommon')).length / hours;
    const expected = 3600 / mean(INTERVALS.uncommon.every);
    expect(perHour).toBeGreaterThan(expected * 0.6);
    expect(perHour).toBeLessThan(expected * 1.3);
  });

  it('starts rare ones far apart and never more than the daily limit in a calendar day', () => {
    const scheduler = new VignetteScheduler(CATALOG, 5);
    const day = 24 * 3600;
    const started = simulate(scheduler, 6 * day, (t) => ctx({ day: Math.floor(t / day) }), 5);
    const rares = started.filter((s) => s.id.startsWith('rare'));
    expect(rares.length).toBeGreaterThan(0);
    const perDay = new Map<number, number>();
    for (const r of rares)
      perDay.set(Math.floor(r.at / day), (perDay.get(Math.floor(r.at / day)) ?? 0) + 1);
    for (const count of perDay.values()) expect(count).toBeLessThanOrEqual(RARE_PER_DAY);
    const gaps = rares.slice(1).map((s, i) => s.at - rares[i]!.at);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(INTERVALS.rare.every[0] - 10);
  });

  it('is reproducible for a seed and different for another', () => {
    const a = simulate(new VignetteScheduler(CATALOG, 3), 3600).map((s) => s.id);
    const b = simulate(new VignetteScheduler(CATALOG, 3), 3600).map((s) => s.id);
    const c = simulate(new VignetteScheduler(CATALOG, 4), 3600).map((s) => s.id);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });
});

describe('the rules', () => {
  it('never runs more than the maximum at once, nor two on one stage', () => {
    const scheduler = new VignetteScheduler(CATALOG, 21);
    for (let t = 0; t < 6 * 3600; t += 0.5) {
      scheduler.tick(0.5, ctx());
      expect(scheduler.active.length).toBeLessThanOrEqual(MAX_ACTIVE);
      const stages = scheduler.active.map((r) => r.def.stage);
      expect(new Set(stages).size).toBe(stages.length);
    }
  });

  it('never repeats the same vignette back to back', () => {
    const scheduler = new VignetteScheduler(CATALOG, 8);
    const ids = simulate(scheduler, 6 * 3600).map((s) => s.id);
    expect(ids.length).toBeGreaterThan(100);
    ids.slice(1).forEach((id, i) => expect(id).not.toBe(ids[i]));
  });

  it('alternates between two and never plays a lone vignette twice in a row', () => {
    const lone = new VignetteScheduler([def('only', 'common', 'road', { duration: 5 })], 2);
    expect(simulate(lone, 1200).map((s) => s.id)).toEqual(['only']);
    const pair = new VignetteScheduler(
      [def('x', 'common', 'road', { duration: 5 }), def('y', 'common', 'road', { duration: 5 })],
      2,
    );
    const seq = simulate(pair, 3600).map((s) => s.id);
    expect(seq.length).toBeGreaterThan(10);
    seq.slice(1).forEach((id, i) => expect(id).not.toBe(seq[i]));
  });

  it('only starts what the time of day and the season allow', () => {
    const catalog = [
      def('night-only', 'common', 'sky', { presets: ['night'], duration: 8 }),
      def('day-only', 'common', 'road', { presets: ['morning', 'day', 'golden'], duration: 8 }),
      def('winter-only', 'common', 'path', { seasons: ['winter'], duration: 8 }),
      def('autumn-night', 'common', 'pond', {
        seasons: ['autumn'],
        presets: ['night'],
        duration: 8,
      }),
    ];
    const run = (preset: TimeOfDayName, season: Season) =>
      new Set(
        simulate(new VignetteScheduler(catalog, 9), 3 * 3600, () => ctx({ preset, season })).map(
          (s) => s.id,
        ),
      );
    expect(run('day', 'summer')).toEqual(new Set(['day-only']));
    expect(run('night', 'summer')).toEqual(new Set(['night-only']));
    expect(run('day', 'winter')).toEqual(new Set(['day-only', 'winter-only']));
    expect(run('night', 'autumn')).toEqual(new Set(['night-only', 'autumn-night']));
  });

  it('skips a vignette whose models are not available, and starts it once they are', () => {
    let ready = false;
    const scheduler = new VignetteScheduler(
      [
        def('needs-model', 'common', 'road', { duration: 5 }),
        def('plain', 'common', 'sky', { duration: 5 }),
      ],
      6,
      MAX_ACTIVE,
      (d) => d.id !== 'needs-model' || ready,
    );
    expect(new Set(simulate(scheduler, 1800).map((s) => s.id))).toEqual(new Set(['plain']));
    expect(scheduler.force('needs-model')).toBeNull();
    ready = true;
    expect(new Set(simulate(scheduler, 1800).map((s) => s.id))).toContain('needs-model');
  });

  it('retries a few seconds later when nothing was eligible', () => {
    const scheduler = new VignetteScheduler(
      [def('night-only', 'common', 'sky', { presets: ['night'] })],
      1,
    );
    const day = simulate(scheduler, 600, () => ctx({ preset: 'day' }));
    expect(day).toEqual([]);
    const night = simulate(scheduler, RETRY_SECONDS * 3, () => ctx({ preset: 'night' }));
    expect(night.length).toBeGreaterThanOrEqual(1); // the clock was waiting: it fires within a retry or two
  });

  it('can force one for the dev menu, respecting the stage and the maximum', () => {
    const scheduler = new VignetteScheduler(CATALOG, 1);
    expect(scheduler.force('common-0')).not.toBeNull();
    expect(scheduler.force('uncommon-0')).toBeNull(); // same stage as common-0
    // up to the maximum, one on each stage; then no more
    const free = ['uncommon-1', 'common-2', 'common-3', 'common-4', 'common-5'];
    for (const id of free.slice(0, MAX_ACTIVE - 1)) expect(scheduler.force(id)).not.toBeNull();
    expect(scheduler.active).toHaveLength(MAX_ACTIVE);
    expect(scheduler.force(free[MAX_ACTIVE - 1]!)).toBeNull();
    expect(scheduler.force('missing')).toBeNull();
  });
});

describe('calm, hidden and reduced-motion gating', () => {
  it('starts nothing while not allowed, and the clocks stand still', () => {
    const a = new VignetteScheduler(CATALOG, 13);
    const b = new VignetteScheduler(CATALOG, 13);
    // a was held for an hour first: it must then behave like b (no catching up, nothing started)
    const held = simulate(a, 3600, () => ctx({ allowed: false }));
    expect(held).toEqual([]);
    expect(a.active).toHaveLength(0);
    const after = simulate(a, 1800).map((s) => s.id);
    const fresh = simulate(b, 1800).map((s) => s.id);
    expect(after).toEqual(fresh);
  });

  it('freezes the ones in flight (their time stops) and drops them after the fade', () => {
    const scheduler = new VignetteScheduler(CATALOG, 2);
    const run = scheduler.force('common-0')!;
    scheduler.tick(5, ctx());
    expect(run.t).toBeCloseTo(5);
    scheduler.tick(1, ctx({ allowed: false }));
    expect(run.t).toBeCloseTo(5);
    expect(run.suspended).toBeCloseTo(1);
    expect(scheduler.dropFaded()).toBe(0);
    scheduler.tick(SUSPEND_FADE_SECONDS, ctx({ allowed: false }));
    expect(scheduler.dropFaded()).toBe(1);
    expect(scheduler.active).toHaveLength(0);
    expect(scheduler.stageBusy('road')).toBe(false);
  });

  it('resumes where it was when allowed again soon', () => {
    const scheduler = new VignetteScheduler(CATALOG, 2);
    const run = scheduler.force('common-0')!;
    scheduler.tick(5, ctx());
    scheduler.tick(0.5, ctx({ allowed: false }));
    scheduler.tick(1, ctx());
    expect(run.suspended).toBe(0);
    expect(run.t).toBeCloseTo(6);
  });

  it('clear() forgets everything in flight (reduced motion, graphics low)', () => {
    const scheduler = new VignetteScheduler(CATALOG, 2);
    scheduler.force('common-0');
    scheduler.force('common-1');
    scheduler.clear();
    expect(scheduler.active).toHaveLength(0);
  });

  it('ends a run after its duration', () => {
    const scheduler = new VignetteScheduler(CATALOG, 2);
    scheduler.force('common-0'); // 12 s
    scheduler.tick(11, ctx());
    // (the clocks may have started others by now: this is about the forced one)
    expect(scheduler.active.filter((r) => r.def.id === 'common-0')).toHaveLength(1);
    scheduler.tick(2, ctx());
    expect(scheduler.active.find((r) => r.def.id === 'common-0')).toBeUndefined();
  });
});

describe('big scenes, dry scenes and celebrations', () => {
  const big = (id: string, stage: StageId, rarity: Rarity = 'common') =>
    def(id, rarity, stage, { duration: 40, big: true });

  it('never runs two big scenes at once, however many are due', () => {
    const catalog = [
      big('big-road', 'road'),
      big('big-sky', 'sky'),
      big('big-path', 'path', 'uncommon'),
      def('small-pond', 'common', 'pond', { duration: 40 }),
      def('small-rail', 'common', 'rail', { duration: 40 }),
    ];
    const scheduler = new VignetteScheduler(catalog, 17);
    let sawTwo = false;
    for (let t = 0; t < 8 * 3600; t += 0.5) {
      scheduler.tick(0.5, ctx());
      expect(scheduler.active.filter((r) => r.def.big).length).toBeLessThanOrEqual(1);
      if (scheduler.active.length === 2) sawTwo = true;
    }
    expect(sawTwo).toBe(true); // a big and a small one (or two small ones) do play together
    // and a big one blocks a second big one for the dev menu too
    const forced = new VignetteScheduler(catalog, 1);
    expect(forced.force('big-road')).not.toBeNull();
    expect(forced.force('big-sky')).toBeNull();
    expect(forced.force('small-pond')).not.toBeNull();
  });

  it('keeps a dry scene off a rain or snow day, and brings it back when the weather clears', () => {
    const catalog = [
      def('kite', 'common', 'path', { duration: 8, dry: true }),
      def('car', 'common', 'road', { duration: 8 }),
    ];
    const run = (weather: boolean) =>
      new Set(
        simulate(new VignetteScheduler(catalog, 4), 3 * 3600, () => ctx({ weather })).map(
          (s) => s.id,
        ),
      );
    expect(run(true)).toEqual(new Set(['car']));
    expect(run(false)).toEqual(new Set(['kite', 'car']));
  });

  it('never starts a celebration from a clock, only when one is asked for', () => {
    const catalog = [
      def('fireworks', 'rare', 'sky', { event: 'celebrate', presets: ['night'], duration: 20 }),
      def('plain', 'common', 'road', { duration: 8 }),
    ];
    const scheduler = new VignetteScheduler(catalog, 9);
    const started = simulate(scheduler, 24 * 3600, () => ctx({ preset: 'night' }), 1);
    expect(started.every((s) => s.id === 'plain')).toBe(true);
    expect(scheduler.queueEvent()).toBe(true);
    expect(scheduler.eventPending).toBe(true);
    const run = scheduler.tick(0.5, ctx({ preset: 'night' }));
    expect(run.map((r) => r.def.id)).toContain('fireworks');
    expect(scheduler.eventPending).toBe(false);
  });

  it('picks the celebration that fits the time of day', () => {
    const catalog = [
      def('fireworks', 'rare', 'sky', { event: 'celebrate', presets: ['night'], duration: 20 }),
      def('confetti', 'rare', 'sky', {
        event: 'celebrate',
        presets: ['morning', 'day', 'golden'],
        duration: 12,
      }),
    ];
    for (const [preset, expected] of [
      ['night', 'fireworks'],
      ['day', 'confetti'],
      ['golden', 'confetti'],
    ] as const) {
      const scheduler = new VignetteScheduler(catalog, 3);
      scheduler.queueEvent();
      expect(scheduler.tick(0.5, ctx({ preset })).map((r) => r.def.id)).toEqual([expected]);
    }
  });

  it('waits for a free sky, forgets the request after the patience runs out, and takes one at a time', () => {
    const catalog = [
      def('balloon', 'common', 'sky', { duration: 120 }),
      def('fireworks', 'rare', 'sky', { event: 'celebrate', presets: ['night'], duration: 20 }),
    ];
    const scheduler = new VignetteScheduler(catalog, 3);
    scheduler.force('balloon');
    const night = ctx({ preset: 'night' });
    expect(scheduler.queueEvent()).toBe(true);
    expect(scheduler.queueEvent()).toBe(false); // already waiting
    for (let t = 0; t < EVENT_PATIENCE_SECONDS - 2; t++) {
      expect(scheduler.tick(1, night).filter((r) => r.def.event)).toEqual([]);
    }
    expect(scheduler.eventPending).toBe(true);
    for (let t = 0; t < 4; t++) scheduler.tick(1, night);
    expect(scheduler.eventPending).toBe(false); // stale: no fireworks a minute and a half later
    // with the sky free it starts at once
    const free = new VignetteScheduler(catalog, 3);
    free.queueEvent();
    expect(free.tick(1, night).map((r) => r.def.id)).toEqual(['fireworks']);
  });

  it('plays at most one celebration per cooldown, however many things finish', () => {
    const catalog = [
      def('fireworks', 'rare', 'sky', { event: 'celebrate', presets: ['night'], duration: 20 }),
    ];
    const scheduler = new VignetteScheduler(catalog, 3);
    const night = ctx({ preset: 'night' });
    const starts: number[] = [];
    for (let t = 0; t < 600; t++) {
      if (t % 5 === 0) scheduler.queueEvent(); // something finishes every 5 s
      if (scheduler.tick(1, night).some((r) => r.def.event)) starts.push(t);
    }
    expect(starts.length).toBeGreaterThan(5);
    starts
      .slice(1)
      .forEach((at, i) => expect(at - starts[i]!).toBeGreaterThanOrEqual(EVENT_COOLDOWN_SECONDS));
  });

  it('plays no celebration in a calm, hidden or reduced office, and forgets the request', () => {
    const catalog = [
      def('confetti', 'rare', 'sky', { event: 'celebrate', presets: ['day'], duration: 12 }),
    ];
    const scheduler = new VignetteScheduler(catalog, 3);
    scheduler.queueEvent();
    for (let t = 0; t < 60; t++) {
      expect(scheduler.tick(1, ctx({ allowed: false }))).toEqual([]);
    }
    expect(scheduler.active).toHaveLength(0);
    for (let t = 0; t < 40; t++) scheduler.tick(1, ctx({ allowed: false }));
    expect(scheduler.eventPending).toBe(false);
    // clear() (reduced motion, graphics turned down) drops a waiting request at once
    const other = new VignetteScheduler(catalog, 3);
    other.queueEvent();
    other.clear();
    expect(other.eventPending).toBe(false);
    expect(other.tick(1, ctx())).toEqual([]);
  });

  it('does not let a celebration start beside a big scene on another stage', () => {
    const catalog = [
      def('parade', 'common', 'road', { duration: 60, big: true }),
      def('fireworks', 'rare', 'sky', {
        event: 'celebrate',
        big: true,
        presets: ['night'],
        duration: 20,
      }),
    ];
    const scheduler = new VignetteScheduler(catalog, 3);
    scheduler.force('parade');
    scheduler.queueEvent();
    expect(scheduler.tick(1, ctx({ preset: 'night' })).filter((r) => r.def.event)).toEqual([]);
    // when the parade is over the show starts (the request is still within its patience)
    const later = scheduler.tick(60, ctx({ preset: 'night' }));
    expect(later.filter((r) => r.def.event)).toHaveLength(1);
  });
});
