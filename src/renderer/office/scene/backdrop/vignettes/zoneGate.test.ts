// The scheduler with its zone gate
import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import { NO_ZONES, type Zones } from '../reservations';
import { TUNING_QUIET } from '../tuning';
import type { StageId } from '../theme';
import type { Poly } from '../zoneGeometry';
import type { ZoneGate } from '../zones';
import {
  SETTLE_SECONDS,
  SUSPEND_FADE_SECONDS,
  VignetteScheduler,
  stagesOf,
  type TickContext,
} from './scheduler';
import type { Rarity, VignetteDef } from './types';

const box = (x0: number, y0: number, x1: number, y1: number): Poly => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function def(
  id: string,
  stage: StageId,
  rarity: Rarity = 'common',
  extra: Partial<VignetteDef> = {},
): VignetteDef {
  return { id, rarity, stage, duration: 20, actors: [], beats: [], ...extra };
}

// A gate that hands out the zones written in a table (by vignette id).
function gateOf(table: Record<string, Zones>): ZoneGate {
  return { footprint: (d) => table[d.id] ?? NO_ZONES };
}
const ground = (...p: Poly[]): Zones => ({ ground: p, air: [] });
const flying = (...p: Poly[]): Zones => ({ ground: p, air: p });

const ctx = (over: Partial<TickContext> = {}): TickContext => ({
  allowed: true,
  preset: 'day',
  season: 'summer',
  day: 1,
  ...over,
});

function run(
  s: VignetteScheduler,
  seconds: number,
  dt = 0.5,
  c: () => TickContext = ctx,
): string[] {
  const started: string[] = [];
  for (let t = 0; t < seconds; t += dt) for (const r of s.tick(dt, c())) started.push(r.def.id);
  return started;
}

describe('a vignette waits for its zones', () => {
  it('does not start on top of one that is playing, and does when the picture is free', () => {
    // road and path overlap (they share a strip of the picture), the pond is elsewhere
    const catalog = [def('car', 'road'), def('walker', 'path'), def('duck', 'pond')];
    const gate = gateOf({
      car: ground(box(0, 0, 500, 100)),
      walker: ground(box(100, 50, 400, 160)),
      duck: ground(box(800, 400, 1000, 600)),
    });
    const s = new VignetteScheduler(catalog, 5, 3);
    s.setGate(gate);
    expect(s.force('car')).not.toBeNull();
    expect(s.force('walker')).toBeNull();
    expect(s.force('duck')).not.toBeNull();
    expect(s.active.map((r) => r.def.id).sort()).toEqual(['car', 'duck']);
  });

  it('never has two scenes with overlapping zones at once (a common scene every 30-90 s over days)', () => {
    const catalog = [
      def('a', 'road', 'common', { duration: 75 }),
      def('b', 'path', 'common', { duration: 75 }),
      def('c', 'pond', 'common', { duration: 75 }),
      def('d', 'sky', 'common', { duration: 75 }),
    ];
    // a overlaps b, b overlaps c, c is clear of a; d overlaps nothing
    const gate = gateOf({
      a: ground(box(0, 0, 100, 100)),
      b: ground(box(80, 0, 220, 100)),
      c: ground(box(200, 0, 300, 100)),
      d: flying(box(600, 0, 700, 100)),
    });
    const s = new VignetteScheduler(catalog, 11, 4);
    s.setGate(gate);
    let together = 0;
    for (let t = 0; t < 6 * 3600; t += 0.5) {
      s.tick(0.5, ctx());
      expect(s.ledger.violations()).toEqual([]);
      const ids = s.active.map((r) => r.def.id);
      expect(ids.includes('a') && ids.includes('b')).toBe(false);
      expect(ids.includes('b') && ids.includes('c')).toBe(false);
      if (ids.includes('a') && ids.includes('c')) together++;
    }
    expect(together).toBeGreaterThan(0);
  });

  it('picks something else when its first choice would collide', () => {
    const catalog = [def('big', 'road', 'common'), def('other', 'pond', 'common')];
    const s = new VignetteScheduler(catalog, 3, 2);
    s.setGate(gateOf({ big: ground(box(0, 0, 900, 900)), other: ground(box(100, 100, 200, 200)) }));
    s.holdZones('someone', ground(box(0, 0, 50, 50)), 600);
    // the road scene is blocked for ten minutes
    const started = run(s, 300);
    expect(started.length).toBeGreaterThan(0);
    expect(new Set(started)).toEqual(new Set(['other']));
  });

  it('holds the zones for the whole run and a moment more, then gives them back', () => {
    const s = new VignetteScheduler([def('x', 'road', 'common', { duration: 10 })], 1, 2);
    s.setGate(gateOf({ x: ground(box(0, 0, 100, 100)) }));
    expect(s.force('x')).not.toBeNull();
    for (let t = 0; t < 10; t += 0.5) s.tick(0.5, ctx());
    expect(s.active).toHaveLength(0);
    // the ribbon is still shrinking away: the same patch is not free yet
    expect(s.zonesFree(ground(box(0, 0, 100, 100)), 1)).toBe(false);
    for (let t = 0; t < SETTLE_SECONDS + 0.5; t += 0.5) s.tick(0.5, ctx());
    expect(s.zonesFree(ground(box(0, 0, 100, 100)), 5)).toBe(true);
  });

  it('refuses a forced scene whose zones are taken, but takes a free one', () => {
    const catalog = [def('a', 'road'), def('b', 'path'), def('c', 'pond')];
    const s = new VignetteScheduler(catalog, 1, 3);
    s.setGate(
      gateOf({
        a: ground(box(0, 0, 100, 100)),
        b: ground(box(50, 0, 150, 100)),
        c: ground(box(500, 0, 600, 100)),
      }),
    );
    s.force('a');
    expect(s.force('b')).toBeNull();
    expect(s.force('c')).not.toBeNull();
  });

  it('hands zones back when a scene is dropped (calm office) and when everything is cleared', () => {
    const s = new VignetteScheduler([def('x', 'road')], 1, 2);
    s.setGate(gateOf({ x: ground(box(0, 0, 100, 100)) }));
    s.force('x');
    expect(s.zonesFree(ground(box(0, 0, 100, 100)), 2)).toBe(false);
    // not allowed: suspended, faded, dropped
    for (let t = 0; t < SUSPEND_FADE_SECONDS + 1; t += 0.5) s.tick(0.5, ctx({ allowed: false }));
    expect(s.dropFaded()).toBe(1);
    // it hands the zones back as soon as the ribbon has shrunk (its clock only runs while allowed)
    for (let t = 0; t < SETTLE_SECONDS + 0.5; t += 0.5) s.tick(0.5, ctx());
    expect(s.zonesFree(ground(box(0, 0, 100, 100)), 30)).toBe(true);
    s.force('x');
    s.clear();
    expect(s.zonesFree(ground(box(0, 0, 100, 100)), 30)).toBe(true);
  });

  it('counts a stage an actor only borrows (a cow on the path under a UFO) as taken', () => {
    const ufo = def('ufo', 'sky', 'rare', {
      actors: [
        { id: 'ufo', model: 'm' },
        { id: 'cow', model: 'm', stage: 'path' },
      ],
    });
    expect(stagesOf(ufo).sort()).toEqual(['path', 'sky']);
    const s = new VignetteScheduler([ufo, def('walker', 'path')], 1, 2);
    s.force('ufo');
    expect(s.stageBusy('path')).toBe(true);
    expect(s.force('walker')).toBeNull();
  });

  it('still keeps one scene to a stage without a gate (tests, no camera)', () => {
    const s = new VignetteScheduler([def('a', 'road'), def('b', 'road')], 1, 2);
    expect(s.force('a')).not.toBeNull();
    expect(s.force('b')).toBeNull();
  });
});

describe('the sky is shared with the ambient birds', () => {
  const sky = box(0, 100, 1440, 230);

  it('a flock crossing blocks a flying scene, and a flying scene stops a flock', () => {
    const balloon = def('balloon', 'sky', 'common', { duration: 40 });
    // (nothing starts by itself here: the balloon is started by hand once the birds are gone)
    const s = new VignetteScheduler([balloon], 1, 2, () => true, TUNING_QUIET);
    s.setGate(gateOf({ balloon: flying(box(500, 120, 700, 220)) }));
    // the birds hold the air for 24 s
    expect(s.holdZones('birds', { ground: [], air: [sky] }, 24)).not.toBeNull();
    expect(s.force('balloon')).toBeNull();
    for (let t = 0; t < 24 + SETTLE_SECONDS; t += 0.5) s.tick(0.5, ctx());
    expect(s.force('balloon')).not.toBeNull();
    // now a flock wants the sky: it has to give way
    expect(s.holdZones('birds', { ground: [], air: [sky] }, 24)).toBeNull();
  });

  it('a flock never stops a car, and a car never stops a flock', () => {
    const car = def('car', 'road');
    const s = new VignetteScheduler([car], 1, 2);
    s.setGate(gateOf({ car: ground(box(900, 100, 1400, 200)) }));
    s.holdZones('birds', { ground: [], air: [sky] }, 24);
    expect(s.force('car')).not.toBeNull();
    const s2 = new VignetteScheduler([car], 1, 2);
    s2.setGate(gateOf({ car: ground(box(900, 100, 1400, 200)) }));
    s2.force('car');
    expect(s2.holdZones('birds', { ground: [], air: [sky] }, 24)).not.toBeNull();
  });
});

describe('over simulated days with random seeds', () => {
  it('keeps every pair of running scenes apart whatever the zones and the seed', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const rng = createRng(seed * 977);
      const stages: StageId[] = ['road', 'runway', 'path', 'pond', 'sky', 'rail'];
      const catalog: VignetteDef[] = [];
      const table: Record<string, Zones> = {};
      for (let i = 0; i < 14; i++) {
        const id = `v${i}`;
        const rarity: Rarity = i < 8 ? 'common' : i < 12 ? 'uncommon' : 'rare';
        catalog.push(def(id, stages[i % 6]!, rarity, { duration: 10 + Math.floor(rng() * 60) }));
        const x = rng() * 1100;
        const y = rng() * 600;
        const p = box(x, y, x + 60 + rng() * 260, y + 40 + rng() * 200);
        table[id] = rng() < 0.3 ? flying(p) : ground(p);
      }
      const s = new VignetteScheduler(catalog, seed, 3);
      s.setGate(gateOf(table));
      let busy = 0;
      for (let t = 0; t < 2 * 86400; t += 1) {
        s.tick(1, ctx({ day: Math.floor(t / 86400) }));
        // the ledger keeps its own promise...
        if (t % 7 === 0) expect(s.ledger.violations()).toEqual([]);
        // ...and what is on the window is clear of itself, checked afresh from the zones
        const active = s.active;
        for (let i = 0; i < active.length; i++)
          for (let j = i + 1; j < active.length; j++) {
            const a = table[active[i]!.def.id]!;
            const b = table[active[j]!.def.id]!;
            const overlap = a.ground.some((p) =>
              b.ground.some(
                (q) =>
                  p[0]!.x < q[1]!.x && q[0]!.x < p[1]!.x && p[0]!.y < q[2]!.y && q[0]!.y < p[2]!.y,
              ),
            );
            // axis-aligned boxes: any real overlap must have been refused (the gate allows a hair
            // of touching)
            if (overlap) {
              const w =
                Math.min(a.ground[0]![1]!.x, b.ground[0]![1]!.x) -
                Math.max(a.ground[0]![0]!.x, b.ground[0]![0]!.x);
              const h =
                Math.min(a.ground[0]![2]!.y, b.ground[0]![2]!.y) -
                Math.max(a.ground[0]![0]!.y, b.ground[0]![0]!.y);
              expect(Math.min(w, h), `${active[i]!.def.id} / ${active[j]!.def.id}`).toBeLessThan(4);
            }
          }
        if (active.length > 1) busy++;
      }
      expect(busy, `seed ${seed}`).toBeGreaterThan(0);
    }
    // (twelve seeds of two simulated days each; the scenes start about twice as often as they used
    // to)
  }, 60_000);
});
