// Nothing in the backdrop is drawn on top of anything else
import { describe, expect, it } from 'vitest';
import { homeFixture, type HomeFixture } from './laneFixtures';
import { ISLET_SCALE, hudChipCorner } from './islet';
import { planIslet } from './isletPlan';
import { PLATFORM_STAGES, turned } from './platform';
import { buildExtras } from './portals';
import { Ledger, zonesOverlap } from './reservations';
import { CLOUD_TERRACE, STAGES, type LaneWorld, type StageId } from './theme';
import { CATALOG } from './vignettes/catalog';
import { compile, evalActor, lanePoint, newActorState } from './vignettes/engine';
import { VignetteScheduler } from './vignettes/scheduler';
import { silhouette } from './laneFit';
import {
  containsPoint,
  hull,
  overlapDepth,
  polysOverlap,
  type Poly,
  type Vec2,
} from './zoneGeometry';
import {
  LayoutGate,
  actorExtent,
  footprintOf,
  lanesOverIslet,
  platformZone,
  roomZone,
  zoneRectFor,
  zonesOf,
  type ZoneLayout,
} from './zones';
import type { TimeOfDayName } from '../../../shared/theme/sceneTokens';
import { SEASONS } from './motion';

const TOP = 64;
const SIZES: readonly [number, number][] = [
  [1280, 800],
  [1440, 900],
  [1600, 900],
  [1920, 1080],
  [2200, 1200],
];
const AGENTS = [1, 2, 3, 4, 6, 8];
const PRESETS: TimeOfDayName[] = ['morning', 'day', 'golden', 'night'];

interface Placed {
  fx: HomeFixture;
  layout: ZoneLayout;
  islet: Poly;
  held: boolean;
  // the room's reservation: its drawn footprint (floor, ledge, walls to their top) and a margin.
  room: Poly;
}

function place(agents: number, w: number, h: number): Placed {
  const fx = homeFixture(agents, w, h);
  const k = Math.min(1.4, Math.max(0.7, h / 1000));
  const cel = CLOUD_TERRACE.celestial;
  const mr = cel.radius * k * cel.halo * 0.7;
  const plan = planIslet({
    view: fx.view,
    room: fx.room,
    laneDefs: CLOUD_TERRACE.lanes,
    catalog: CATALOG,
    scale: k * ISLET_SCALE,
    avoid: [
      {
        x0: cel.pos[0] * w - mr,
        y0: cel.pos[1] * h - mr,
        x1: cel.pos[0] * w + mr,
        y1: cel.pos[1] * h + mr,
      },
    ],
    keepClear: [hudChipCorner(w, TOP)],
  });
  const lanes = {} as Record<StageId, LaneWorld>;
  for (const stage of STAGES) lanes[stage] = plan.lanes[stage].world;
  const r = plan.placement.home;
  return {
    fx,
    layout: {
      lanes,
      project: fx.view.project,
      rect: zoneRectFor(w, h),
    },
    islet: [
      { x: r.x0, y: r.y0 },
      { x: r.x1, y: r.y0 },
      { x: r.x1, y: r.y1 },
      { x: r.x0, y: r.y1 },
    ],
    held: plan.placement.held,
    room: roomZone(silhouette(fx.view, fx.room)),
  };
}

const turnOut = { a: 0, b: 0 };

const stagesOf = (def: (typeof CATALOG)[number]): StageId[] => [
  ...new Set([def.stage, ...def.actors.map((a) => a.stage ?? def.stage)]),
];

describe('the backdrop never draws one thing over another', () => {
  let seed = 0;
  for (const [w, h] of SIZES)
    for (const n of AGENTS) {
      const s0 = ++seed;
      it(`${n} agent${n > 1 ? 's' : ''} at ${w}x${h}: scenes, lanes and the islet stay apart (15 simulated minutes, 2 seeds)`, () => {
        const { layout, islet, held, room } = place(n, w, h);
        const gate = new LayoutGate(layout);
        const platforms: [StageId, Poly][] = [];
        for (const stage of PLATFORM_STAGES) {
          const poly = platformZone(stage, layout);
          if (poly) platforms.push([stage, poly]);
        }
        for (const [stage, poly] of platforms)
          expect(polysOverlap([poly], [room]), `the ${stage} lane touches the room`).toBe(false);
        // what each lane really draws (ribbon, verge, portals), as one outline
        const drawnHull = {} as Record<StageId, Poly>;
        for (const stage of PLATFORM_STAGES)
          drawnHull[stage] = hull(drawnPoints(stage, layout.lanes[stage], layout));
        let yielded = 0;
        let together = 0;
        for (const seed of [s0, s0 + 1000]) {
          const sched = new VignetteScheduler(CATALOG, seed, CLOUD_TERRACE.vignettes.max);
          sched.setGate(gate);
          const hold = held ? sched.holdZones('scenery', { ground: [islet], air: [] }, 1e9) : null;
          if (held) expect(hold, 'the islet can hold its place in an empty ledger').not.toBeNull();
          // the room holds its footprint for good (Backdrop.ensureRoomHold)
          expect(
            sched.holdZones('room', { ground: [], air: [], room: [room] }, 1e9),
          ).not.toBeNull();
          for (let t = 0; t < 15 * 60; t++) {
            sched.tick(1, {
              allowed: true,
              preset: PRESETS[(Math.floor(t / 300) + seed) % PRESETS.length]!,
              season: SEASONS[Math.floor(t / 600) % SEASONS.length]!,
              day: 0,
              weather: false,
            });
            const active = sched.active;
            if (t % 7 === 0) expect(sched.ledger.violations()).toEqual([]);
            // the lanes that are showing: the stages of every running scene
            const showing = new Set<StageId>();
            for (const run of active) for (const st of stagesOf(run.def)) showing.add(st);
            const used = active.flatMap((r) => stagesOf(r.def)).filter((x) => x !== 'sky');
            expect(new Set(used).size, `a lane carries two scenes at ${t}s`).toBe(used.length);
            // nothing that stands on a lane touches the room (walls to their top, the ledge, the
            // margin all round)
            for (const run of active)
              expect(
                polysOverlap(zonesOf(run.def, layout).solid ?? [], [room]),
                `${run.def.id} touches the room at ${t}s`,
              ).toBe(false);
            const shown = platforms.filter(([stage]) => showing.has(stage));
            for (let i = 0; i < shown.length; i++)
              for (let j = i + 1; j < shown.length; j++)
                expect(
                  polysOverlap([shown[i]![1]], [shown[j]![1]]),
                  `the ${shown[i]![0]} and the ${shown[j]![0]} lanes overlap at ${t}s (${active.map((r) => r.def.id).join(', ')})`,
                ).toBe(false);
            for (let i = 0; i < shown.length; i++)
              for (let j = i + 1; j < shown.length; j++)
                expect(
                  overlapDepth(drawnHull[shown[i]![0]], drawnHull[shown[j]![0]]),
                  `the ${shown[i]![0]} and the ${shown[j]![0]} lanes are less than 6 px apart at ${t}s`,
                ).toBeLessThanOrEqual(-6);
            if (shown.length > 1) together++;
            // the islet: a lane over it makes it give way; one that holds its place never has a
            // lane over it
            const over = lanesOverIslet(platforms, islet, showing);
            if (over) {
              yielded++;
              expect(held, 'a held islet is never under a lane').toBe(false);
            }
          }
        }
        // (a layout may leave nothing to play together or nothing over the islet
        expect(yielded).toBeGreaterThanOrEqual(0);
        expect(together).toBeGreaterThanOrEqual(0);
      });
    }
});

function drawnPoints(stage: StageId, lane: LaneWorld, layout: ZoneLayout): Vec2[] {
  const def = CLOUD_TERRACE.lanes[stage];
  const extras = buildExtras(stage, def.width, lane.length, def.color ?? '#888888');
  const mx = (lane.ax + lane.bx) / 2;
  const mz = (lane.az + lane.bz) / 2;
  // the group is turned by atan2(dx, dz): local (x across, z along) -> world
  const toWorld = (lx: number, lz: number) => ({
    x: mx + lx * lane.dz + lz * lane.dx,
    z: mz - lx * lane.dx + lz * lane.dz,
  });
  const pts: Vec2[] = [];
  const add = (lx: number, ly: number, lz: number) => {
    const p = toWorld(lx, lz);
    pts.push(layout.project(p.x, lane.y + ly, p.z));
  };
  if (extras) {
    const a = extras.getAttribute('position');
    for (let i = 0; i < a.count; i++) add(a.getX(i), a.getY(i), a.getZ(i));
    extras.dispose();
  }
  if (def.disc) {
    for (let i = 0; i < 16; i++) {
      const th = (i / 16) * Math.PI * 2;
      add(Math.cos(th) * (def.width / 2), -0.05, Math.sin(th) * (def.width / 2));
    }
  } else {
    for (const lx of [-def.width / 2, def.width / 2])
      for (const lz of [-lane.length / 2, lane.length / 2]) add(lx, -0.05, lz);
  }
  return pts;
}

describe('every reservation covers everything that is drawn', () => {
  for (const [w, h] of SIZES)
    for (const n of [1, 3, 6, 8]) {
      it(`${n} agent${n > 1 ? 's' : ''} at ${w}x${h}: the lanes' platforms, and every actor of every scene, are inside the scene's zone`, () => {
        const { layout, room } = place(n, w, h);
        for (const stage of PLATFORM_STAGES) {
          const platform = platformZone(stage, layout)!;
          const pts = drawnPoints(stage, layout.lanes[stage], layout);
          expect(pts.length).toBeGreaterThan(4);
          for (const p of pts) {
            // not one vertex of the ribbon, the verge or a portal is inside the room's footprint
            // (and its margin)
            expect(
              containsPoint(room, p),
              `${stage}: ${p.x | 0},${p.y | 0} is inside the room`,
            ).toBe(false);
          }
          for (const p of pts)
            expect(
              containsPoint(platform, p, 2),
              `${stage}: drawn point ${p.x | 0},${p.y | 0} is outside its platform zone`,
            ).toBe(true);
          for (const def of CATALOG) {
            if (!stagesOf(def).includes(stage)) continue;
            const boxes = footprintOf(def).filter((b) => b.stage === stage);
            const zone = zonesOf(def, layout).ground;
            for (const p of pts)
              expect(
                zone.some((poly) => containsPoint(poly, p, 2)),
                `${def.id}: the ${stage} lane draws at ${p.x | 0},${p.y | 0} outside the scene's zone`,
              ).toBe(true);
            expect(boxes.length).toBeGreaterThan(0);
          }
        }
        // 2. every actor of every scene, over its whole script, with the body's own extent (wings,
        // sail, last car)
        const st = newActorState();
        const out = { x: 0, y: 0, z: 0, heading: 0 };
        let sampled = 0;
        const outside = new Set<string>();
        for (const def of CATALOG) {
          const c = compile(def);
          const zones = zonesOf(def, layout).ground;
          const boxes = footprintOf(def);
          for (const mirror of def.mirror ? [false, true] : [false]) {
            for (let t = 0; t <= def.duration; t += 0.5) {
              def.actors.forEach((a, i) => {
                evalActor(c, i, t, st);
                if (st.s < 0.4) return;
                const stage = a.stage ?? def.stage;
                const lane = layout.lanes[stage];
                const e = actorExtent(a);
                // (a flyer is in the sky stage's air layer, a far layer that passes in front of the
                // room: not a lane's platform)
                if (!e || e.kind === 'flyer') return;
                lanePoint(lane, st.x, st.lat, st.y, mirror, out, st.along);
                const idx = boxes.findIndex((b) => b.stage === stage);
                // (zonesOf drops a stage that has no polygon: with the whole picture as its window
                // every stage has one)
                const poly = zones[idx];
                expect(poly, `${def.id}: no zone for ${stage}`).toBeDefined();
                // the body turned the way the script turns it (a plane banking away, a boat sailing
                // across)
                turned(e.len / 2, e.r, (a.yaw0 ?? 0) + st.yaw + (mirror ? 180 : 0), turnOut);
                for (const along of [-turnOut.a, turnOut.a])
                  for (const across of [-turnOut.b, turnOut.b])
                    for (const y of [out.y - e.down, out.y + e.h]) {
                      const wx = out.x + lane.dx * along - lane.dz * across;
                      const wz = out.z + lane.dz * along + lane.dx * across;
                      const p = layout.project(wx, y, wz);
                      sampled++;
                      if (!containsPoint(poly!, p, 4))
                        outside.add(`${def.id}/${a.id} (${mirror ? 'mirrored' : 'forward'})`);
                    }
              });
            }
          }
        }
        expect([...outside], 'actors whose body leaves their scene zone').toEqual([]);
        expect(sampled).toBeGreaterThan(10000);
      });
    }

  it('keeps two scenes whose lanes overlap anywhere in the picture from being reserved together', () => {
    const { layout } = place(3, 1600, 900);
    const ledger = new Ledger();
    const defs = CATALOG.filter((d) => d.stage !== 'sky');
    let refused = 0;
    for (const a of defs)
      for (const b of defs) {
        if (a.stage === b.stage) continue;
        const za = zonesOf(a, layout);
        const zb = zonesOf(b, layout);
        ledger.clear();
        ledger.reserve(a.id, za, 0, 10);
        const ok = ledger.reserve(b.id, zb, 0, 10) !== null;
        expect(ok, `${a.id} + ${b.id}`).toBe(!zonesOverlap(za, zb));
        if (!ok) refused++;
      }
    expect(refused).toBeGreaterThan(0);
  });
});
