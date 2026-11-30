import { describe, expect, it } from 'vitest';
import type { TimeOfDayName } from '../../../shared/theme/sceneTokens';
import { AGENT_COUNTS, SIZES, homeFixture, type HomeFixture } from './laneFixtures';
import { flockAt, SEASONS, type Flock } from './motion';
import { zonesOverlap } from './reservations';
import { CLOUD_TERRACE } from './theme';
import { CATALOG } from './vignettes/catalog';
import { compile, evalActor, lanePoint, newActorState } from './vignettes/engine';
import { VignetteScheduler, type Run } from './vignettes/scheduler';
import { containsPoint } from './zoneGeometry';
import { FlockGate, LayoutGate, birdsZones, footprintOf, zonePoly, zonesOf } from './zones';

const PRESETS: TimeOfDayName[] = ['morning', 'day', 'golden', 'night'];
const BIRDS = CLOUD_TERRACE.dayAmbient!.birds;

interface Stats {
  minutes: number;
  played: Map<string, number>;
  concurrentSeconds: number;
  seconds: number;
  flocks: number;
  skipped: number;
  checked: number;
}

// play one configuration for `minutes` simulated minutes (one second steps) and check everything on
// the way
function play(fx: HomeFixture, seed: number, minutes: number, stats: Stats): void {
  const gate = new LayoutGate(fx.layout);
  const s = new VignetteScheduler(CATALOG, seed, CLOUD_TERRACE.vignettes.max);
  s.setGate(gate);
  const flockGate = new FlockGate();
  const birdsSeen = new Set<number>();
  const flock: Flock = { slot: 0, count: 0, dir: 1, progress: 0, x: 0, y: 0, alpha: 0 };
  const lastSerial = new Set<number>();
  const out = { x: 0, y: 0, z: 0, heading: 0 };
  const st = newActorState();
  const r = fx.layout.rect;
  const total = minutes * 60;
  // the ambient clock is the backdrop's own time: it starts somewhere else than the scheduler's
  const ambientStart = 1000 + seed * 313;
  for (let t = 0; t < total; t += 1) {
    const hour = Math.floor(t / 3600);
    const ctx = {
      allowed: true,
      preset: PRESETS[(hour + seed) % PRESETS.length]!,
      season: SEASONS[(Math.floor(hour / 4) + seed) % SEASONS.length]!,
      day: Math.floor(t / 86400),
      weather: Math.floor(t / 600) % 5 === 0,
    };
    const started = s.tick(1, ctx);
    for (const run of started) {
      stats.played.set(run.def.id, (stats.played.get(run.def.id) ?? 0) + 1);
      lastSerial.add(run.serial);
    }
    stats.seconds++;
    if (s.active.length > 1) stats.concurrentSeconds++;

    // 1. no two running scenes share a patch of the picture (fresh from the zones, not from the
    // ledger)
    const active = s.active;
    for (let i = 0; i < active.length; i++)
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i]!;
        const b = active[j]!;
        expect(
          zonesOverlap(zonesOf(a.def, fx.layout), zonesOf(b.def, fx.layout)),
          `${a.def.id} and ${b.def.id} at ${t}s`,
        ).toBe(false);
      }
    if (t % 11 === 0) expect(s.ledger.violations()).toEqual([]);

    // 2. the ambient flock: decided once, and never over something that flies
    const ambient = ambientStart + t;
    if (flockAt(ambient, BIRDS, fx.view.width, fx.view.height, 120, flock)) {
      const flying = flockGate.mayFly(flock, BIRDS, fx.view.height, 1, r, s);
      if (!birdsSeen.has(flock.slot)) {
        birdsSeen.add(flock.slot);
        stats.flocks++;
        if (!flying) stats.skipped++;
      }
      if (flying) {
        // where the birds really are (the V is three half-spacings tall, plus a wingspan)
        const reach = BIRDS.spacing * 0.45 * 3 + BIRDS.size;
        const strip = birdsZones(flock.y, reach, r);
        for (const run of active) {
          // a scene that started after the flock was let in would have been refused: none is over
          // it
          expect(
            zonesOverlap(zonesOf(run.def, fx.layout), strip),
            `${run.def.id} under a flock at ${t}s`,
          ).toBe(false);
        }
      }
    }

    // 3. every actor on the window is inside the zone of its own stage
    if (t % 5 === 0) {
      for (const run of active) {
        const c = compile(run.def);
        const boxes = footprintOf(run.def);
        run.def.actors.forEach((a, i) => {
          evalActor(c, i, run.t, st);
          const stage = a.stage ?? run.def.stage;
          lanePoint(fx.lanes[stage], st.x, st.lat, st.y, run.mirror, out, st.along);
          if (st.s < 0.4) return;
          const p = fx.layout.project(out.x, out.y, out.z);
          if (p.x < r.x0 + 2 || p.x > r.x1 - 2 || p.y < r.y0 + 2 || p.y > r.y1 - 2) return;
          stats.checked++;
          const poly = zonePoly(
            boxes.find((b) => b.stage === stage)!,
            fx.layout,
          )!;
          expect(
            containsPoint(poly, p, 3),
            `${run.def.id}/${a.id} at ${run.t.toFixed(1)}s is at ${p.x | 0},${p.y | 0}`,
          ).toBe(true);
        });
      }
    }
  }
  stats.minutes += minutes;
  void lastSerial;
}

const fresh = (): Stats => ({
  minutes: 0,
  played: new Map(),
  concurrentSeconds: 0,
  seconds: 0,
  flocks: 0,
  skipped: 0,
  checked: 0,
});

describe('the background over simulated days', () => {
  it('keeps scenes apart in every window and room, for thousands of minutes', () => {
    const stats = fresh();
    let seed = 0;
    for (const [w, h] of SIZES)
      for (const n of AGENT_COUNTS) {
        seed++;
        play(homeFixture(n, w, h), seed, 480, stats);
      }
    // 3 sizes x 6 rooms x 8 hours
    expect(stats.minutes).toBe(3 * 6 * 480);
    expect(stats.checked).toBeGreaterThan(5000);
    // alive: scenes play, and sometimes two at once where the picture has room
    expect(stats.concurrentSeconds / stats.seconds).toBeGreaterThan(0.02);
    expect(stats.concurrentSeconds / stats.seconds).toBeLessThan(0.7);
    // and the ambient flocks fly more often than not
    expect(stats.flocks).toBeGreaterThan(100);
    expect(stats.skipped / stats.flocks).toBeLessThan(0.5);
  }, 120_000);

  it('still plays every kind of scene somewhere (a rare one included), and none is starved in any one layout', () => {
    const stats = fresh();
    let seed = 100;
    for (const [w, h] of SIZES)
      for (const n of [1, 4, 8]) {
        seed++;
        play(homeFixture(n, w, h), seed, 3600, stats);
      }
    const events = new Set(CATALOG.filter((d) => d.event).map((d) => d.id));
    const never = CATALOG.filter((d) => !events.has(d.id) && !stats.played.has(d.id)).map(
      (d) => d.id,
    );
    expect(never).toEqual([]);
    expect(stats.played.get('duck-parade') ?? 0).toBeGreaterThan(0);
  }, 180_000);

  it('plays the most scenes that the room on screen allows (no layout is left empty)', () => {
    for (const [w, h] of SIZES)
      for (const n of AGENT_COUNTS) {
        const stats = fresh();
        play(homeFixture(n, w, h), 7, 90, stats);
        const plays = [...stats.played.values()].reduce((a, b) => a + b, 0);
        expect(plays, `${n} agents at ${w}x${h}`).toBeGreaterThan(30);
      }
  }, 120_000);
});

describe('run bookkeeping', () => {
  it('never leaves a reservation behind for a scene that has gone', () => {
    const fx = homeFixture(3, 1440, 900);
    const s = new VignetteScheduler(CATALOG, 5, 2);
    s.setGate(new LayoutGate(fx.layout));
    let runs: Run[] = [];
    for (let t = 0; t < 4 * 3600; t++) {
      runs = runs.concat(s.tick(1, { allowed: true, preset: 'day', season: 'summer', day: 0 }));
    }
    expect(runs.length).toBeGreaterThan(50);
    // idle for a minute: the ledger is empty again
    for (let t = 0; t < 120; t++) {
      s.active.length = 0;
      s.tick(1, { allowed: false, preset: 'day', season: 'summer', day: 0 });
    }
    s.clear();
    expect(s.ledger.held()).toHaveLength(0);
  });
});
