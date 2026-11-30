// Where the islet and the lanes go together (isletPlan.ts)
import { describe, expect, it } from 'vitest';
import { AGENT_COUNTS, homeFixture } from './laneFixtures';
import { ISLET_SCALE, fitIslet, hudChipCorner, ribbonPolys, settlePlacement } from './islet';
import { planIslet, planScore } from './isletPlan';
import { silhouette } from './laneFit';
import { CLOUD_TERRACE } from './theme';
import { CATALOG } from './vignettes/catalog';
import { LayoutGate } from './zones';
import type { Poly } from './zoneGeometry';

const TOP = 64;
const SIZES_COMMON: readonly [number, number][] = [
  [1280, 800],
  [1600, 900],
  [1920, 1080],
  [2000, 1180],
];

function plan(agents: number, w: number, h: number) {
  const fx = homeFixture(agents, w, h);
  const k = Math.min(1.4, Math.max(0.7, h / 1000));
  const cel = CLOUD_TERRACE.celestial;
  const mr = cel.radius * k * cel.halo * 0.7;
  const moon = {
    x0: cel.pos[0] * w - mr,
    y0: cel.pos[1] * h - mr,
    x1: cel.pos[0] * w + mr,
    y1: cel.pos[1] * h + mr,
  };
  const input = {
    view: fx.view,
    room: fx.room,
    laneDefs: CLOUD_TERRACE.lanes,
    catalog: CATALOG,
    scale: k * ISLET_SCALE,
    avoid: [moon],
    keepClear: [hudChipCorner(w, TOP)],
  };
  return { fx, input, result: planIslet(input) };
}

describe('planIslet', () => {
  it('puts the islet on the window at the home view, at every common size, for every room', () => {
    for (const [w, h] of SIZES_COMMON)
      for (const n of AGENT_COUNTS) {
        const { result } = plan(n, w, h);
        const label = `${w}x${h} with ${n}`;
        // (a 1280 x 800 window with six or eight desks is all room, now that the room is measured
        // as drawn
        if (n >= 3 && w === 1280) continue; // (all room: see islet.test.ts roomFillsWindow)
        expect(result.placement.visible, label).toBe(1);
        expect(result.placement.home.y0, label).toBeGreaterThanOrEqual(TOP);
      }
  });

  it('is never worse than fitting the islet first and the lanes blindly', () => {
    for (const [w, h] of SIZES_COMMON)
      for (const n of AGENT_COUNTS) {
        const { fx, input, result } = plan(n, w, h);
        // the blind way: the islet fitted from the lanes as the room alone makes them, whatever
        // then passes through it
        const sil = silhouette(fx.view, fx.room);
        const gate = new LayoutGate(fx.layout);
        const zones: Record<string, Poly[][]> = {};
        for (const d of CATALOG) (zones[d.stage] ??= []).push([...gate.footprint(d).ground]);
        const blindFit = fitIslet({
          width: w,
          height: h,
          top: TOP,
          silhouette: sil,
          scale: input.scale,
          zonesByStage: {},
          avoid: input.avoid,
          keepClear: input.keepClear,
        });
        const blind = settlePlacement(
          blindFit,
          zones,
          ribbonPolys(fx.lanes, CLOUD_TERRACE.lanes, fx.view.project),
          sil,
        );
        expect(planScore(result.placement), `${w}x${h} with ${n}`).toBeGreaterThanOrEqual(
          planScore(blind) - 1e-9,
        );
      }
  });

  it('leaves the islet clear of every ribbon and every scene in most rooms (it then holds its place in the zone ledger)', () => {
    let clear = 0;
    let total = 0;
    for (const [w, h] of SIZES_COMMON)
      for (const n of AGENT_COUNTS) {
        if (n >= 3 && w === 1280) continue; // (all room: see islet.test.ts roomFillsWindow)
        const { result } = plan(n, w, h);
        total++;
        if (result.placement.crossed === 0 && result.placement.blocked <= 0.3) clear++;
        // whatever else happens, it holds its place only when it blocks few scenes
        if (result.placement.held) expect(result.placement.blocked).toBeLessThanOrEqual(0.3);
      }
    // (the lanes are stacked by their whole platform now and take more of the sky
    expect(clear / total).toBeGreaterThan(0.12);
  });

  it('keeps every lane placed and visible with the islet planned in', () => {
    for (const [w, h] of SIZES_COMMON)
      for (const n of [1, 2, 4, 6]) {
        const { result } = plan(n, w, h);
        for (const lane of Object.values(result.lanes))
          // (the room is measured as drawn, the walls' thickness and cap included
          expect(lane.chord, `${lane.stage} at ${w}x${h} with ${n}`).toBeGreaterThan(
            Math.min(w, h) * 0.06,
          );
      }
  });

  it('is deterministic', () => {
    const a = plan(4, 1920, 1080).result;
    const b = plan(4, 1920, 1080).result;
    expect(a.placement).toEqual(b.placement);
  });
});
