import { describe, expect, it } from 'vitest';
import type { AmbientSource } from './ambientSources';
import { AmbienceEngine, LOOKAHEAD_S } from './AmbienceEngine';
import { BED_CALIBRATION_DB } from './beds/calibration';
import { allEvents, fakeContext, FakeNode, FakeParam } from './fakeAudio.testutil';
import { BED_TRIM_DB, TOTAL_POWER_CAP } from './mixer';
import { mulberry32 } from './rng';

const src = (kind: AmbientSource['kind'], level = 1, pan = 0): AmbientSource => ({
  kind,
  level,
  pan,
});

function setup(opts: { live?: boolean } = {}) {
  const context = fakeContext(8000);
  const out = new FakeNode('out');
  const engine = new AmbienceEngine({
    ctx: context.ctx,
    destination: out as unknown as AudioNode,
    rng: mulberry32(11),
    live: opts.live ?? true,
  });
  engine.set({ allowed: true, fallback: false, hour: 9, sources: [] });
  const run = (seconds: number) => {
    const steps = Math.round(seconds / 0.2);
    for (let i = 0; i < steps; i++) {
      engine.update(context.time, 0.2);
      context.time += 0.2;
    }
  };
  return { context, engine, out, run };
}

describe('beds exist only while they are wanted', () => {
  it('starts nothing for an empty scene and builds a bed when a source arrives', () => {
    const { engine, context, run } = setup();
    run(2);
    expect(engine.stats().beds).toEqual([]);
    expect(context.count('bufferSource')).toBe(0);
    engine.setSources([src('waterfall')]);
    run(1);
    expect(engine.stats().beds).toEqual(['waterfall']);
    const sources = [...context.all('bufferSource'), ...context.all('oscillator')];
    expect(sources.length).toBeGreaterThanOrEqual(4);
    for (const s of sources) {
      expect(s.started).toHaveLength(1); // every source is started exactly once
      expect(s.stopped).toHaveLength(0);
    }
  });

  it('does not build the same bed twice', () => {
    const { engine, context, run } = setup();
    engine.setSources([src('stream')]);
    run(1);
    const count = context.nodes.length;
    run(10);
    // only the events (bubbles) add automation; no node is added by an update that has nothing new
    // to build
    expect(context.nodes.length).toBe(count);
    expect(engine.stats().beds).toEqual(['stream']);
  });

  it('stops every source of a bed that has faded out, then lets every node go', () => {
    const { engine, context, run } = setup();
    engine.setSources([src('rain'), src('wind', 0.5)]);
    run(8);
    expect(engine.stats().beds.sort()).toEqual(['rain', 'wind']);
    const sources = [...context.all('bufferSource'), ...context.all('oscillator')];
    engine.setSources([]);
    run(30);
    expect(engine.stats().beds).toEqual([]);
    expect(engine.running).toBe(false);
    for (const s of sources) expect(s.stopped.length).toBeGreaterThanOrEqual(1);
    run(3);
    expect(engine.busy).toBe(false);
    expect(engine.stats().nodes).toBe(0);
    for (const n of context.nodes) {
      if (n.kind === 'destination' || n === (engine.bus as unknown as FakeNode)) continue;
      expect(n.disconnected, `${n.kind} was left connected`).toBe(true);
    }
  });

  it('is gone within a few seconds of being silenced (muted, switched off, hidden)', () => {
    const { engine, run } = setup();
    engine.setSources([src('waterfall'), src('birds')]);
    run(10);
    expect(engine.stats().beds.length).toBe(2);
    engine.set({ allowed: false });
    run(6);
    expect(engine.stats().beds).toEqual([]);
  });

  it('brings a bed back after it has gone (a fresh one, not a stopped source restarted)', () => {
    const { engine, context, run } = setup();
    engine.setSources([src('fire')]);
    run(5);
    engine.setSources([]);
    run(35);
    const before = context.nodes.length;
    engine.setSources([src('fire')]);
    run(1);
    expect(engine.stats().beds).toEqual(['fire']);
    expect(context.nodes.length).toBeGreaterThan(before);
    for (const s of context.all('bufferSource')) expect(s.started.length).toBeLessThanOrEqual(1);
  });

  it('does not disconnect anything while rendering offline (the whole timeline is scheduled before it renders)', () => {
    const { engine, context, run } = setup({ live: false });
    engine.setSources([src('waterfall'), src('birds')]);
    run(10);
    engine.setSources([]);
    run(40);
    expect(context.nodes.filter((n) => n.disconnected)).toEqual([]);
  });
});

describe('levels and pans', () => {
  it("sets each bed's level to the mixer's gain times its calibration", () => {
    const { engine, context, run } = setup();
    engine.setSources([src('waterfall', 1, -0.5)]);
    run(15);
    // the bed's output gain is the first gain made after the noise bank (out) with a target set by
    // setLevel
    const gains = context.all('gain').filter((g) => g.gain.events.some((e) => e.kind === 'target'));
    const levelNode = gains.find((g) => g.gain.events.some((e) => e.kind === 'cancel'))!;
    expect(levelNode).toBeDefined();
    const calibration =
      Math.pow(10, BED_CALIBRATION_DB.waterfall / 20) * Math.pow(10, BED_TRIM_DB.waterfall / 20);
    expect(levelNode.gain.lastTarget!).toBeGreaterThan(0.95 * calibration);
    expect(levelNode.gain.lastTarget!).toBeLessThanOrEqual(1.0001 * calibration);
    const panner = context.all('panner')[0]!;
    expect(panner.pan.lastTarget!).toBeCloseTo(-0.5, 1);
  });

  it('keeps the whole layer under the power cap however many beds are published', () => {
    const { engine, context, run } = setup();
    const kinds = [
      'waterfall',
      'stream',
      'fountain',
      'rain',
      'wind',
      'leaves',
      'birds',
      'waves',
      'city',
      'fire',
    ] as const;
    engine.setSources(kinds.map((k) => src(k)));
    run(25);
    // the level nodes are made in bed order
    const targets = context
      .all('gain')
      .filter((g) => g.gain.events.some((e) => e.kind === 'cancel'))
      .map((g) => g.gain.lastTarget!);
    expect(targets.length).toBe(kinds.length);
    let power = 0;
    targets.forEach((target, i) => {
      const weight = target / Math.pow(10, BED_CALIBRATION_DB[kinds[i]!] / 20);
      if (kinds[i] !== 'birds') expect(weight).toBeGreaterThan(0.2);
      expect(weight).toBeLessThanOrEqual(1.0001);
      power += weight * weight;
    });
    expect(power).toBeLessThanOrEqual(TOTAL_POWER_CAP + 0.01);
    expect(power).toBeGreaterThan(TOTAL_POWER_CAP * 0.9); // ten full beds are held right at the cap, not far under it
  });
});

describe('what is scheduled', () => {
  it('never puts an event behind the clock', () => {
    const { engine, context } = setup();
    engine.setSources([
      src('stream'),
      src('rain'),
      src('fire'),
      src('birds'),
      src('waves'),
      src('city'),
    ]);
    // the engine is asked at context.time; every automation time the beds create must be at or
    // after it
    for (let i = 0; i < 150; i++) {
      const now = context.time;
      const before = new Map<FakeParam, number>();
      for (const n of context.nodes)
        for (const p of Object.values(n.params)) before.set(p, p.events.length);
      engine.update(now, 0.2);
      for (const n of context.nodes) {
        for (const p of Object.values(n.params)) {
          for (const e of p.events.slice(before.get(p) ?? 0)) {
            if (e.kind === 'cancel') continue;
            expect(e.at, `${n.kind} event scheduled behind the clock`).toBeGreaterThanOrEqual(
              now - 1e-9,
            );
          }
        }
      }
      context.time += 0.2;
    }
  });

  it('schedules only about a second and a half ahead, except the slow happenings (waves, a car passing)', () => {
    const { engine, context, run } = setup();
    engine.setSources([src('stream'), src('fire'), src('night-insects')]);
    engine.set({ hour: 23 });
    run(20);
    const horizon = context.time + LOOKAHEAD_S + 0.5;
    let latest = 0;
    for (const { event, kind } of allEvents(context)) {
      if (kind === 'oscillator' || kind === 'gain' || kind === 'biquad' || kind === 'panner')
        latest = Math.max(latest, event.at);
    }
    expect(latest).toBeLessThanOrEqual(horizon + 1.5);
  });

  it('plays birds by day and schedules none at night', () => {
    const day = setup();
    day.engine.set({ hour: 8 });
    day.engine.setSources([src('birds')]);
    day.run(60);
    const dayNotes = day.context.count('oscillator');
    expect(dayNotes).toBeGreaterThan(20);
    const night = setup();
    night.engine.set({ hour: 23 });
    night.engine.setSources([src('birds')]);
    night.run(60);
    expect(night.engine.stats().beds).toEqual([]);
    expect(night.context.count('oscillator')).toBe(0);
  });

  it('plays crickets at night (four voices that chirp) and none by day', () => {
    const night = setup();
    night.engine.set({ hour: 23 });
    night.engine.setSources([src('night-insects')]);
    night.run(20);
    expect(night.engine.stats().beds).toEqual(['night-insects']);
    const voices = night.context.all('oscillator');
    expect(voices).toHaveLength(4);
    const gains = night.context
      .all('gain')
      .filter((g) => g.gain.events.some((e) => e.kind === 'linear'));
    expect(gains.length).toBe(4);
    expect(gains.every((g) => g.gain.events.filter((e) => e.kind === 'linear').length > 20)).toBe(
      true,
    );
    const day = setup();
    day.engine.set({ hour: 12 });
    day.engine.setSources([src('night-insects')]);
    day.run(20);
    expect(day.engine.stats().beds).toEqual([]);
  });

  it("a stream's bubbles ring on reused voices: a long run adds automation, not nodes", () => {
    const { engine, context, run } = setup();
    engine.setSources([src('stream')]);
    run(5);
    const nodes = context.nodes.length;
    const events = allEvents(context).length;
    run(30);
    expect(context.nodes.length).toBe(nodes);
    expect(allEvents(context).length).toBeGreaterThan(events + 500);
  });
});

describe('the fallback', () => {
  it('plays a room tone and by day some birds when nothing is published, and a room tone with crickets at night', () => {
    const day = setup();
    day.engine.set({ fallback: true, hour: 10 });
    day.run(12);
    expect(day.engine.stats().beds.sort()).toEqual(['birds', 'room']);
    const night = setup();
    night.engine.set({ fallback: true, hour: 23 });
    night.run(12);
    expect(night.engine.stats().beds.sort()).toEqual(['night-insects', 'room']);
  });

  it('keeps a quiet scene from being silent: a published stream still gets birds by day', () => {
    const { engine, run } = setup();
    engine.set({ fallback: true, hour: 10 });
    engine.setSources([src('stream')]);
    run(12);
    expect(engine.stats().beds.sort()).toEqual(['birds', 'stream']);
  });
});

describe('the noise bank', () => {
  it('is made once and shared: every bed reuses the same buffers', () => {
    const { engine, context, run } = setup();
    engine.setSources([src('waterfall'), src('wind'), src('rain')]);
    run(2);
    const buffers = new Set(context.all('bufferSource').map((s) => s.buffer));
    // a few noise buffers and a few control buffers, however many sources use them
    expect(buffers.size).toBeLessThanOrEqual(10);
    expect(context.all('bufferSource').length).toBeGreaterThan(12);
  });

  it('can be warmed one buffer at a time ahead of the first bed', () => {
    const { engine, context } = setup();
    const steps = engine.warmSteps();
    expect(steps.length).toBe(10);
    steps[0]!();
    expect(engine.stats().bufferBytes).toBeGreaterThan(0);
    for (const s of steps) s();
    const bytes = engine.stats().bufferBytes;
    expect(bytes).toBeGreaterThan(1_000);
    expect(context.nodes.length).toBe(1); // only the bus: warming makes buffers, not nodes
  });
});
