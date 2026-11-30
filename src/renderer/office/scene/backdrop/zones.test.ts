import { describe, expect, it } from 'vitest';
import { AGENT_COUNTS, SIZES, homeFixture } from './laneFixtures';
import { syntheticLanes } from './platformCheck';
import { createRng } from './rng';
import { NO_ZONES, zonesOverlap } from './reservations';
import { CLOUD_TERRACE, STAGES, type StageId } from './theme';
import { CATALOG } from './vignettes/catalog';
import { compile, evalActor, lanePoint, newActorState } from './vignettes/engine';
import type { VignetteDef } from './vignettes/types';
import { containsPoint, polyArea } from './zoneGeometry';
import {
  FlockGate,
  KIND_SURFACES,
  MODEL_EXTENTS,
  STAGE_SURFACE,
  actorExtent,
  extentOf,
  footprintOf,
  reachesAir,
  validateSurfaces,
  zonePoly,
  zonesOf,
} from './zones';

const STRIP = Object.fromEntries(
  STAGES.map((s) => [s, CLOUD_TERRACE.lanes[s].width / 2]),
) as Record<StageId, number>;

const def = (id: string): VignetteDef => CATALOG.find((d) => d.id === id)!;

function scene(
  model: string,
  stage: StageId,
  lat = 0,
  extra: Partial<VignetteDef> = {},
): VignetteDef {
  return {
    id: 'probe',
    rarity: 'common',
    stage,
    duration: 20,
    actors: [{ id: 'a', model }],
    beats: [{ at: 0, actor: 'a', set: { x: 0.5, lat } }],
    ...extra,
  };
}
const V = 'environment/vignettes/';

describe('what each kind may stand on', () => {
  it('knows the size and kind of every model the catalog uses', () => {
    const missing = new Set<string>();
    for (const d of CATALOG)
      for (const a of d.actors)
        for (const m of Array.isArray(a.model) ? a.model : [a.model])
          if (!extentOf(m)) missing.add(m);
    expect([...missing]).toEqual([]);
    for (const e of Object.values(MODEL_EXTENTS)) {
      expect(e.h).toBeGreaterThan(0);
      expect(e.r).toBeGreaterThan(0);
      expect(KIND_SURFACES[e.kind].length).toBeGreaterThan(0);
    }
  });

  it('keeps every vignette in the catalog on surfaces it belongs on', () => {
    const problems = CATALOG.flatMap((d) => validateSurfaces(d, STRIP));
    expect(problems).toEqual([]);
  });

  it('refuses a duck on the road, a car on the path, a person on the road, a bird on the ground', () => {
    expect(validateSurfaces(scene('proc:duck', 'road'), STRIP)[0]).toMatch(/waterfowl.*road/);
    expect(validateSurfaces(scene(`${V}cars/sedan`, 'path'), STRIP)[0]).toMatch(/car.*walk/);
    expect(validateSurfaces(scene(`${V}cars/sedan`, 'pond'), STRIP)[0]).toMatch(/car.*water/);
    expect(validateSurfaces(scene('proc:bird', 'road'), STRIP)[0]).toMatch(/flyer.*road/);
    expect(validateSurfaces(scene(`${V}toy-plane/toy-plane`, 'road'), STRIP)[0]).toMatch(/plane/);
    expect(validateSurfaces(scene(`${V}sailboat/sailboat`, 'path'), STRIP)[0]).toMatch(/boat/);
    expect(validateSurfaces(scene(`${V}person/person`, 'road', 0), STRIP)[0]).toMatch(
      /instead of beside/,
    );
    expect(validateSurfaces(scene(`${V}person/person`, 'rail', 0.3), STRIP)[0]).toMatch(
      /instead of beside/,
    );
  });

  it('allows a duck on the pond or the grass, a person on the path or beside the road, a bird in the sky', () => {
    expect(validateSurfaces(scene('proc:duck', 'pond'), STRIP)).toEqual([]);
    expect(validateSurfaces(scene('proc:duck', 'path'), STRIP)).toEqual([]);
    expect(validateSurfaces(scene(`${V}person/person`, 'path'), STRIP)).toEqual([]);
    expect(validateSurfaces(scene(`${V}person/person`, 'road', 1), STRIP)).toEqual([]);
    expect(validateSurfaces(scene('proc:bird', 'sky'), STRIP)).toEqual([]);
    expect(validateSurfaces(scene(`${V}cars/sedan`, 'road'), STRIP)).toEqual([]);
    expect(validateSurfaces(scene(`${V}train/train`, 'rail'), STRIP)).toEqual([]);
  });

  it('lets ducks cross the road only in a scene that declares it', () => {
    const crossing = scene('proc:duck', 'road', 0, { crossing: { actors: ['a'], yield: ['car'] } });
    expect(validateSurfaces(crossing, STRIP)).toEqual([]);
    expect(CATALOG.filter((d) => d.crossing).map((d) => d.id)).toEqual(['duck-parade', 'sheep-jam']);
  });

  it('puts a model pool of one kind (a pool never mixes a car and a duck)', () => {
    const mixed = scene(`${V}cars/sedan`, 'road');
    mixed.actors[0]!.model = [`${V}cars/sedan`, 'proc:duck'];
    expect(validateSurfaces(mixed, STRIP).join()).toMatch(/pool of different kinds/);
  });
});

describe('the footprint of a scene is read from its script', () => {
  it('a car on the road is as wide as the road and as tall as the car', () => {
    const [box] = footprintOf(def('car-passes'));
    expect(box!.stage).toBe('road');
    expect(box!.lo).toBeLessThanOrEqual(-0.28);
    expect(box!.lo).toBeGreaterThan(-0.35);
    expect(box!.hi).toBeGreaterThanOrEqual(0.28);
    expect(box!.hi).toBeLessThan(0.35);
    expect(box!.top).toBeGreaterThan(0.5);
    expect(box!.top).toBeLessThan(0.7);
  });

  it('follows a script sideways and along (the marshal beside the runway, the juggler in front of the tent)', () => {
    const marshal = footprintOf(def('runway-marshal')).find((b) => b.stage === 'runway')!;
    expect(marshal.hi).toBeGreaterThan(0.66 + 0.2);
    const circus = footprintOf(def('circus-tent'))[0]!;
    // (the juggler stands 0.8 along the path from the tent, on the deck: platform.ts)
    expect(circus.pad).toBeGreaterThan(0.8);
  });

  it('holds the whole platform, portals at both ends included, for the length of a scene (nothing of two scenes is on top of the other)', () => {
    // a lane 10 long laid out along x from -5 to 5, seen from the side
    const layout = {
      lanes: syntheticLanes(10),
      project: (x: number, y: number, z: number) => ({ x: x * 60, y: -y * 60 + z * 30 }),
      rect: { x0: -2000, y0: -2000, x1: 2000, y1: 2000 },
    };
    // a juggler show at the middle of the path: it holds the strip from portal to portal
    const poly = zonePoly(footprintOf(def('circus-tent'))[0]!, layout)!;
    const xs = poly.map((p) => p.x);
    expect(Math.min(...xs)).toBeLessThan((-5 - 1.2) * 60);
    expect(Math.max(...xs)).toBeGreaterThan((5 + 1.2) * 60);
  });

  it('follows a script upward (a plane that has taken off, a balloon, a cow under a UFO)', () => {
    const plane = footprintOf(def('plane-landing')).find((b) => b.stage === 'runway')!;
    expect(plane.top).toBeGreaterThan(3);
    expect(reachesAir(plane)).toBe(true);
    expect(reachesAir(footprintOf(def('car-passes'))[0]!)).toBe(false);
    const stages = footprintOf(def('ufo-cow')).map((b) => b.stage);
    expect(stages.sort()).toEqual(['path', 'sky']);
    const cow = footprintOf(def('ufo-cow')).find((b) => b.stage === 'path')!;
    expect(cow.top).toBeGreaterThan(2.5);
  });

  it('takes a scene that only throws particles as a default patch of its stage', () => {
    const [box] = footprintOf(def('snowfall'));
    expect(box!.stage).toBe('sky');
    expect(box!.hi - box!.lo).toBeGreaterThan(0.5);
    expect(footprintOf(def('fireworks'))).toHaveLength(1);
  });

  it('keeps the whole ground scene of a crossing inside the road and its verges', () => {
    const [box] = footprintOf(def('duck-parade'));
    expect(box!.stage).toBe('road');
    expect(box!.hi).toBeLessThan(0.85);
    expect(box!.lo).toBeGreaterThan(-0.85);
  });

  it('takes the largest model of a pool', () => {
    const pool = def('car-passes').actors[0]!;
    const e = actorExtent(pool)!;
    for (const m of pool.model as string[]) expect(e.h).toBeGreaterThanOrEqual(extentOf(m)!.h);
  });
});

describe('zones in the window (every window size, one to eight agents)', () => {
  for (const [w, h] of SIZES) {
    for (const n of AGENT_COUNTS) {
      it(`${n} agent${n > 1 ? 's' : ''} at ${w}x${h}: zones are inside the window, and a scene always conflicts with itself and its own stage`, () => {
        const fx = homeFixture(n, w, h);
        const r = fx.layout.rect;
        for (const d of CATALOG) {
          const z = zonesOf(d, fx.layout);
          expect(z.ground.length, d.id).toBeGreaterThan(0);
          for (const poly of z.ground) {
            expect(polyArea(poly), d.id).toBeGreaterThan(1);
            for (const p of poly) {
              expect(p.x).toBeGreaterThanOrEqual(r.x0 - 1e-6);
              expect(p.x).toBeLessThanOrEqual(r.x1 + 1e-6);
              expect(p.y).toBeGreaterThanOrEqual(r.y0 - 1e-6);
              expect(p.y).toBeLessThanOrEqual(r.y1 + 1e-6);
            }
          }
          expect(zonesOverlap(z, z), d.id).toBe(true);
        }
        // two scenes of the same stage are never allowed together
        for (const a of CATALOG)
          for (const b of CATALOG)
            if (a !== b && a.stage === b.stage)
              expect(
                zonesOverlap(zonesOf(a, fx.layout), zonesOf(b, fx.layout)),
                `${a.id} ${b.id}`,
              ).toBe(true);
      });
    }
  }

  it('lets scenes that are far apart in the picture play together, and none that overlap', () => {
    // a wide window with room for lanes on both sides: some pairs of different stages are free of
    // each other
    let free = 0;
    let blocked = 0;
    for (const [w, h] of SIZES)
      for (const n of AGENT_COUNTS) {
        const fx = homeFixture(n, w, h);
        for (const a of ['car-passes', 'joggers', 'pond-ducks', 'train-bridge', 'paper-plane'])
          for (const b of ['car-passes', 'joggers', 'pond-ducks', 'train-bridge', 'paper-plane']) {
            if (a >= b) continue;
            if (zonesOverlap(zonesOf(def(a), fx.layout), zonesOf(def(b), fx.layout))) blocked++;
            else free++;
          }
      }
    expect(free).toBeGreaterThan(20);
    expect(blocked).toBeGreaterThan(20);
  });

  it('is empty for a lane that is off the window and has a polygon for one that is on it', () => {
    const fx = homeFixture(1, 1280, 800);
    const away = { ...fx.layout, rect: { x0: -500, y0: -500, x1: -400, y1: -400 } };
    expect(zonesOf(def('car-passes'), away)).toEqual(NO_ZONES);
    expect(zonePoly(footprintOf(def('car-passes'))[0]!, fx.layout)).not.toBeNull();
  });
});

describe('the zones cover what is drawn (any seed, mirrored or not)', () => {
  const rng = createRng(2026);
  for (const [w, h, n] of [
    [1280, 800, 1],
    [1440, 900, 3],
    [1920, 1080, 6],
    [1280, 800, 8],
  ] as const) {
    it(`${w}x${h}, ${n} agents: every actor that is on the window stands inside its stage's zone`, () => {
      const fx = homeFixture(n, w, h);
      const r = fx.layout.rect;
      const out = { x: 0, y: 0, z: 0, heading: 0 };
      const st = newActorState();
      let sampled = 0;
      for (const d of CATALOG) {
        const c = compile(d);
        const boxes = footprintOf(d);
        for (const mirror of d.mirror ? [false, true] : [false]) {
          void rng;
          for (let t = 0; t <= d.duration; t += 0.5) {
            d.actors.forEach((a, i) => {
              evalActor(c, i, t, st);
              const stage = a.stage ?? d.stage;
              lanePoint(fx.lanes[stage], st.x, st.lat, st.y, mirror, out, st.along);
              // an actor that has shrunk away (a pop in or out) or is off the window is nothing to
              // check
              if (st.s < 0.4) return;
              const p = fx.layout.project(out.x, out.y, out.z);
              if (p.x < r.x0 + 2 || p.x > r.x1 - 2 || p.y < r.y0 + 2 || p.y > r.y1 - 2) return;
              const poly = zonePoly(
                boxes.find((b) => b.stage === stage)!,
                fx.layout,
              )!;
              sampled++;
              expect(
                containsPoint(poly, p, 3),
                `${d.id}/${a.id} at ${t}s (${mirror ? 'mirrored' : 'forward'}) is at ${p.x | 0},${p.y | 0}`,
              ).toBe(true);
            });
          }
        }
      }
      expect(sampled).toBeGreaterThan(2000);
    });
  }
});

describe('stages and surfaces', () => {
  it('has a surface for every stage, and every stage is used by something', () => {
    for (const s of STAGES) expect(STAGE_SURFACE[s]).toBeDefined();
    for (const s of STAGES) expect(CATALOG.some((d) => d.stage === s)).toBe(true);
  });
});

describe('the ambient flock', () => {
  const rect = { x0: 0, y0: 64, x1: 1440, y1: 900 };
  const cfg = { duration: 24, size: 26, spacing: 38 };
  const flock = (slot: number, y = 200, progress = 0.1) => ({ slot, y, progress });
  const book = () => {
    const held: unknown[] = [];
    return {
      held,
      holdZones: (_owner: string, zones: unknown) => {
        held.push(zones);
        return {};
      },
    };
  };

  it('flies when the sky is free and holds the decision for its whole crossing', () => {
    const g = new FlockGate();
    const b = book();
    expect(g.mayFly(flock(5), cfg, 900, 1, rect, b)).toBe(true);
    // later frames of the same crossing do not ask again
    expect(g.mayFly(flock(5, 210, 0.5), cfg, 900, 1, rect, b)).toBe(true);
    expect(b.held).toHaveLength(1);
    expect(g.mayFly(flock(6), cfg, 900, 1, rect, b)).toBe(true);
    expect(b.held).toHaveLength(2);
  });

  it('skips a crossing when the ledger refuses it, and stays skipped until the next slot', () => {
    const g = new FlockGate();
    let free = false;
    const b = { holdZones: () => (free ? {} : null) };
    expect(g.mayFly(flock(9), cfg, 900, 1, rect, b)).toBe(false);
    free = true;
    expect(g.mayFly(flock(9, 200, 0.4), cfg, 900, 1, rect, b)).toBe(false);
    expect(g.mayFly(flock(10), cfg, 900, 1, rect, b)).toBe(true);
    g.reset();
    free = false;
    expect(g.mayFly(flock(10), cfg, 900, 1, rect, b)).toBe(false);
  });
});
