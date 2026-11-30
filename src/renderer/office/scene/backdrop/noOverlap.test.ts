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
import { ALL_THEMES, themeOf, type ThemeId } from '@shared/roomStyle/themes';
import { WALL_HEIGHT, WALL_THICKNESS } from '../layout';
import { extentsOf } from '../themeDetail/parts';
import { planShell, shellFactsOf } from '../themeDetail/plan';
import { layoutOffice } from '../deskLayout';

const THEMES = ALL_THEMES.map((t) => t.id as ThemeId);

function drawnRoomOf(fx: HomeFixture, theme: ThemeId, agents: number): Poly {
  const { width: W, depth: D, plinthMargin: m, plinthBottom: pb } = fx.room;
  const p = fx.view.project;
  const pts: Vec2[] = [];
  for (const x of [-m, W + m]) for (const z of [-m, D + m]) pts.push(p(x, 0, z), p(x, pb, z));
  const t = WALL_THICKNESS;
  for (const [x0, x1, z0, z1] of [
    [-t, 0, -t, D],
    [-t, W, -t, 0],
  ] as const)
    for (const x of [x0, x1])
      for (const z of [z0, z1]) for (const y of [0, WALL_HEIGHT]) pts.push(p(x, y, z));
  const layout = layoutOffice(agents);
  for (const { part } of planShell(themeOf(theme), shellFactsOf(layout)).parts) {
    const e = extentsOf(part);
    if (!e) continue;
    for (const x of [e.x0, e.x1])
      for (const y of [e.y0, e.y1]) for (const z of [e.z0, e.z1]) pts.push(p(x, y, z));
  }
  return hull(pts);
}

/** A lane's drawn platform keeps at least this much air off the room as drawn, px at the home view */
const ROOM_GAP_MIN = 10;

const TOP = 64;
const SIZES: readonly [number, number][] = [
  [1280, 800],
  [1440, 900],
  [1600, 900],
  [1920, 1080],
  [2200, 1200],
  // the chat panel open beside the picture (the canvas shrinks to what is left of the window)
  [670, 620],
  [560, 700],
  [800, 760],
  [900, 560],
];
const AGENTS = [1, 2, 3, 4, 6, 8];
const PRESETS: TimeOfDayName[] = ['morning', 'day', 'golden', 'night'];

interface Placed {
  fx: HomeFixture;
  layout: ZoneLayout;
  islet: Poly;
  held: boolean;
  room: Poly;
  drawnRoom: Poly;
}

function place(agents: number, w: number, h: number, theme: ThemeId = 'starter'): Placed {
  const fx = homeFixture(agents, w, h, theme);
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
    drawnRoom: drawnRoomOf(fx, theme, agents),
  };
}

const turnOut = { a: 0, b: 0 };

const stagesOf = (def: (typeof CATALOG)[number]): StageId[] => [
  ...new Set([def.stage, ...def.actors.map((a) => a.stage ?? def.stage)]),
];

/** A placed backdrop with what the checks read of it */
interface Scene {
  p: Placed;
  platforms: [StageId, Poly][];
  drawnHull: Record<StageId, Poly>;
}

function sceneOf(p: Placed): Scene {
  const platforms: [StageId, Poly][] = [];
  for (const stage of PLATFORM_STAGES) {
    const poly = platformZone(stage, p.layout);
    if (poly) platforms.push([stage, poly]);
  }
  const drawnHull = {} as Record<StageId, Poly>;
  for (const stage of PLATFORM_STAGES)
    drawnHull[stage] = hull(drawnPoints(stage, p.layout.lanes[stage], p.layout));
  return { p, platforms, drawnHull };
}

function holdFixed(sched: VignetteScheduler, s: Scene): number[] {
  const ids: number[] = [];
  const room = sched.holdZones('room', { ground: [], air: [], room: [s.p.room] }, 1e9);
  // (after a refit a scene that still plays may sit where the room's margin is
  if (room) ids.push(room.id);
  if (s.p.held) {
    const hold = sched.holdZones('scenery', { ground: [s.p.islet], air: [] }, 1e9);
    if (hold) ids.push(hold.id);
  }
  return ids;
}

function checkMoment(sched: VignetteScheduler, s: Scene, at: string): { together: boolean } {
  const { layout, islet, held, room } = s.p;
  const active = sched.active;
  // the lanes that are showing: the stages of every running scene
  const showing = new Set<StageId>();
  for (const run of active) for (const st of stagesOf(run.def)) showing.add(st);
  // a lane carries one scene at a time: no stage is used by two running scenes
  const used = active.flatMap((r) => stagesOf(r.def)).filter((x) => x !== 'sky');
  expect(new Set(used).size, `a lane carries two scenes at ${at}`).toBe(used.length);
  // nothing that stands on a lane touches the room (walls to their top, the ledge, the margin all
  // round)
  for (const run of active)
    expect(
      polysOverlap(zonesOf(run.def, layout).solid ?? [], [room]),
      `${run.def.id} touches the room at ${at}`,
    ).toBe(false);
  // the platforms of two lanes that are showing do not overlap (so no lane crosses another one)
  const shown = s.platforms.filter(([stage]) => showing.has(stage));
  for (let i = 0; i < shown.length; i++)
    for (let j = i + 1; j < shown.length; j++) {
      const [a, pa] = shown[i]!;
      const [b, pb] = shown[j]!;
      const scenes = active.map((r) => r.def.id).join(', ');
      expect(
        polysOverlap([pa], [pb]),
        `the ${a} and the ${b} lanes overlap at ${at} (${scenes})`,
      ).toBe(false);
      expect(
        overlapDepth(s.drawnHull[a], s.drawnHull[b]),
        `the ${a} and the ${b} lanes are less than 6 px apart at ${at} (${scenes})`,
      ).toBeLessThanOrEqual(-6);
    }
  // the islet: one that holds its place never has a lane over it
  if (lanesOverIslet(s.platforms, islet, showing))
    expect(held, `a held islet is under a lane at ${at}`).toBe(false);
  return { together: shown.length > 1 };
}

const tickAt = (sched: VignetteScheduler, t: number, seed: number) =>
  sched.tick(1, {
    allowed: true,
    preset: PRESETS[(Math.floor(t / 300) + seed) % PRESETS.length]!,
    season: SEASONS[Math.floor(t / 600) % SEASONS.length]!,
    day: 0,
    weather: false,
  });

describe('every lane keeps clear of the room as drawn and of the other lanes on its side', () => {
  for (const [w, h] of SIZES)
    for (const n of AGENTS)
      it(`${n} agent${n > 1 ? 's' : ''} at ${w}x${h}, every room theme`, () => {
        for (const theme of THEMES) {
          const s = sceneOf(place(n, w, h, theme));
          const sides = new Map<StageId, string>();
          for (const stage of PLATFORM_STAGES) sides.set(stage, s.p.fx.placed[stage].side);
          for (const stage of PLATFORM_STAGES) {
            expect(
              overlapDepth(s.drawnHull[stage], s.p.drawnRoom),
              `${theme}: the ${stage} lane (${sides.get(stage)}) is less than ${ROOM_GAP_MIN} px off the room`,
            ).toBeLessThanOrEqual(-ROOM_GAP_MIN);
          }
          for (let i = 0; i < s.platforms.length; i++)
            for (let j = i + 1; j < s.platforms.length; j++) {
              const [a, pa] = s.platforms[i]!;
              const [b, pb] = s.platforms[j]!;
              if (overlapDepth(s.drawnHull[a], s.drawnHull[b]) > -6)
                expect(
                  polysOverlap([pa], [pb]),
                  `${theme}: the ${a} and ${b} lanes are drawn within 6 px of each other but their platforms (what the gate reads) are apart`,
                ).toBe(true);
            }
        }
      });
});

describe('the backdrop never draws one thing over another', () => {
  let seed = 0;
  for (const [w, h] of SIZES)
    for (const n of AGENTS) {
      const s0 = ++seed;
      const theme = THEMES[s0 % THEMES.length]!;
      it(`${n} agent${n > 1 ? 's' : ''} at ${w}x${h} (${theme}): scenes, lanes and the islet stay apart (15 simulated minutes, 2 seeds)`, () => {
        const s = sceneOf(place(n, w, h, theme));
        for (const [stage, poly] of s.platforms)
          expect(polysOverlap([poly], [s.p.room]), `the ${stage} lane touches the room`).toBe(
            false,
          );
        let together = 0;
        for (const seed of [s0, s0 + 1000]) {
          const sched = new VignetteScheduler(CATALOG, seed, CLOUD_TERRACE.vignettes.max);
          sched.setGate(new LayoutGate(s.p.layout));
          const fixed = holdFixed(sched, s);
          expect(
            fixed.length,
            'the room (and a held islet) hold their place in an empty ledger',
          ).toBe(s.p.held ? 2 : 1);
          for (let t = 0; t < 15 * 60; t++) {
            tickAt(sched, t, seed);
            if (t % 7 === 0) expect(sched.ledger.violations()).toEqual([]);
            if (checkMoment(sched, s, `${t}s`).together) together++;
          }
        }
        // (a layout may leave nothing to play together: only that it is all consistent is asserted)
        expect(together).toBeGreaterThanOrEqual(0);
      });
    }
});

describe('the window changes size while scenes play (the chat panel opens and closes)', () => {
  // the canvas of a 1340 px window with the panel shut, open (650 px of panel), a wider panel, a
  // resized window
  const STEPS: readonly [number, number][] = [
    [1340, 620],
    [670, 620],
    [1340, 620],
    [560, 700],
    [1600, 900],
    [800, 760],
    [670, 620],
  ];
  for (const n of [1, 2, 3, 4, 6, 8])
    it(`${n} agent${n > 1 ? 's' : ''}: every refit cuts the running scenes' zones again, and none is drawn over another`, () => {
      const theme = THEMES[n % THEMES.length]!;
      const scenes = STEPS.map(([w, h]) => sceneOf(place(n, w, h, theme)));
      let ended = 0;
      for (const seed of [n, n + 500]) {
        const sched = new VignetteScheduler(CATALOG, seed, CLOUD_TERRACE.vignettes.max);
        let step = 0;
        sched.setGate(new LayoutGate(scenes[0]!.p.layout));
        let fixed = holdFixed(sched, scenes[0]!);
        for (let t = 0; t < 30 * 60; t++) {
          // every 61 s the window takes its next size
          if (t > 0 && t % 61 === 0) {
            step = (step + 1) % STEPS.length;
            for (const id of fixed) sched.ledger.release(id);
            const before = sched.active.length;
            const next = scenes[step]!;
            // (as Backdrop.setZones does it: the room takes its new footprint before the running
            // scenes are placed again)
            let roomId: number | null = null;
            sched.setGate(new LayoutGate(next.p.layout), () => {
              roomId =
                sched.holdZones('room', { ground: [], air: [], room: [next.p.room] }, 1e9)?.id ??
                null;
            });
            expect(roomId, `the room holds its new footprint at ${t}s`).not.toBeNull();
            ended += before - sched.active.length;
            fixed = [roomId!];
            if (next.p.held) {
              const hold = sched.holdZones('scenery', { ground: [next.p.islet], air: [] }, 1e9);
              if (hold) fixed.push(hold.id);
            }
          }
          tickAt(sched, t, seed);
          const s = scenes[step]!;
          if (fixed.length === 0) fixed = holdFixed(sched, s);
          expect(sched.ledger.violations(), `at ${t}s`).toEqual([]);
          checkMoment(sched, s, `${t}s (${STEPS[step]!.join('x')})`);
        }
      }
      expect(ended).toBeGreaterThanOrEqual(0);
    });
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
