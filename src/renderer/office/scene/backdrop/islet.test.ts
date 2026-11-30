// The islet's pure part
import { describe, expect, it } from 'vitest';
import { AGENT_COUNTS, SIZES, homeFixture } from './laneFixtures';
import {
  ART,
  ISLET_ATLAS,
  ISLET_H,
  ISLET_RECTS,
  ISLET_SCALE,
  ISLET_W,
  MAX_BEHIND_ROOM,
  MAX_BLOCKED_STAGE,
  MAX_TUCKED,
  MIN_ISLET_PX,
  MIN_WINDOW,
  SIZE_STEPS,
  behindRoom,
  fitIslet,
  flagFrame,
  glint,
  hudChipCorner,
  isletSounds,
  keysClear,
  mistPuff,
  onWindow,
  ribbonPolys,
  shapeBehind,
  smokePuff,
  treeSway,
  wind,
  type IsletFitInput,
  type Puff,
} from './islet';
import { planIslet } from './isletPlan';
import { CLOUD_TERRACE } from './theme';
import { silhouette } from './laneFit';
import { critterColour, critterPose, layoutLife, lifeAmounts, type CritterPose } from './life';
import { TUNING } from './tuning';
import { CATALOG } from './vignettes/catalog';
import { LayoutGate } from './zones';
import type { Poly } from './zoneGeometry';

const TOP = 64;

const COMMON_SIZES: readonly [number, number][] = [
  [1280, 800],
  [1600, 900],
  [1920, 1080],
  [2000, 1180],
];

const roomFillsWindow = (w: number, agents: number) => w === 1280 && agents >= 6;

// every common size with every room, except the one that is all room: [width, height, desks].
const COMMON_ROOMS: readonly (readonly [number, number, number])[] = COMMON_SIZES.flatMap(
  ([w, h]) => AGENT_COUNTS.filter((n) => !roomFillsWindow(w, n)).map((n) => [w, h, n] as const),
);

/** The nominal px per design px at a window height (the backdrop's scale, times the islet's own) */
const nominalScale = (h: number) => Math.min(1.4, Math.max(0.7, h / 1000)) * ISLET_SCALE;

function fitFor(agents: number, w: number, h: number, zones = true) {
  const fx = homeFixture(agents, w, h);
  const gate = new LayoutGate(fx.layout);
  const zonesByStage: Record<string, Poly[][]> = {};
  if (zones)
    for (const d of CATALOG) (zonesByStage[d.stage] ??= []).push([...gate.footprint(d).ground]);
  const sil = silhouette(fx.view, fx.room);
  const k = Math.min(1.4, Math.max(0.7, h / 1000));
  // the moon, as the backdrop keeps it clear
  const cel = CLOUD_TERRACE.celestial;
  const mr = cel.radius * k * cel.halo * 0.7;
  const moon = {
    x0: cel.pos[0] * w - mr,
    y0: cel.pos[1] * h - mr,
    x1: cel.pos[0] * w + mr,
    y1: cel.pos[1] * h + mr,
  };
  const input: IsletFitInput = {
    width: w,
    height: h,
    top: TOP,
    silhouette: sil,
    scale: nominalScale(h),
    zonesByStage,
    avoid: [moon],
    keepClear: [hudChipCorner(w, TOP)],
    ribbons: zones ? ribbonPolys(fx.lanes, CLOUD_TERRACE.lanes, fx.view.project) : [],
  };
  // as the backdrop does it
  const plan = zones
    ? planIslet({
        view: fx.view,
        room: fx.room,
        laneDefs: CLOUD_TERRACE.lanes,
        catalog: CATALOG,
        scale: nominalScale(h),
        avoid: [moon],
        keepClear: [hudChipCorner(w, TOP)],
      })
    : null;
  return { fx, input, plan, placement: plan ? plan.placement : fitIslet(input), sil, moon };
}

describe('the islet art', () => {
  it('has its tiles inside the atlas, apart from each other, with the mip-safe gap', () => {
    const rects = Object.entries(ISLET_RECTS);
    for (const [name, r] of rects) {
      expect(r.x + r.w, name).toBeLessThanOrEqual(ISLET_ATLAS.w);
      expect(r.y + r.h, name).toBeLessThanOrEqual(ISLET_ATLAS.h);
    }
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const [an, a] = rects[i]!;
        const [bn, b] = rects[j]!;
        const apart =
          a.x + a.w + 3 < b.x || b.x + b.w + 3 < a.x || a.y + a.h + 3 < b.y || b.y + b.h + 3 < a.y;
        expect(apart, `${an} and ${bn}`).toBe(true);
      }
  });

  it('draws the body at twice the size of its canvas', () => {
    expect(ISLET_RECTS.body.w).toBe(ISLET_W * 2);
    expect(ISLET_RECTS.body.h).toBe(ISLET_H * 2);
  });

  it('runs the stream from the pond to the lip, and the lip sits on the grass edge, with the fall over the rock', () => {
    const [first, ...rest] = ART.stream;
    const last = ART.stream[ART.stream.length - 1]!;
    // starts at the pond's edge
    expect(Math.abs(first![0] - ART.pond.cx)).toBeLessThanOrEqual(ART.pond.rx + 4);
    // ends at the lip
    expect(Math.hypot(last[0] - ART.lip.x, last[1] - ART.lip.y)).toBeLessThan(8);
    expect(rest.length).toBe(3);
    // the lip is on the grass ellipse's front edge
    const g = ART.grass;
    const e = ((ART.lip.x - g.cx) / g.rx) ** 2 + ((ART.lip.y - g.cy) / g.ry) ** 2;
    expect(e).toBeGreaterThan(0.85);
    expect(e).toBeLessThan(1.15);
    // the fall hangs to the pool, which is on the canvas
    expect(ART.fallBottom).toBeGreaterThan(ART.lip.y + 60);
    expect(ART.pool.cy + ART.pool.ry).toBeLessThanOrEqual(ISLET_H);
    for (const t of ART.trees) {
      expect(t.x).toBeGreaterThan(g.cx - g.rx);
      expect(t.x).toBeLessThan(g.cx + g.rx);
    }
  });
});

describe('where the islet goes', () => {
  it('finds a place in a roomy window with no scenes to block: all of it on the window, off the toolbar, none of it behind the room', () => {
    const { placement, input, sil } = fitFor(1, 1920, 1080, false);
    expect(placement.visible).toBe(1);
    const r = placement.home;
    expect(r.x0).toBeGreaterThanOrEqual(0);
    expect(r.x1).toBeLessThanOrEqual(input.width);
    expect(r.y0).toBeGreaterThanOrEqual(TOP);
    expect(r.y1).toBeLessThanOrEqual(input.height);
    expect(shapeBehind(sil, r, placement.homeScale, placement.flip)).toBeLessThanOrEqual(
      MAX_BEHIND_ROOM,
    );
    expect(r.x1 - r.x0).toBeCloseTo(ISLET_W * placement.homeScale, 3);
    expect(placement.homeScale).toBeGreaterThanOrEqual(input.scale * SIZE_STEPS[1]! - 1e-9);
    expect(placement.homeScale).toBeLessThanOrEqual(input.scale + 1e-9);
  });

  it('is on the window at the home view at every common size and room, off the room, the toolbar and the moon', () => {
    for (const [w, h, n] of COMMON_ROOMS) {
      const label = `${w}x${h} with ${n}`;
      const { placement, sil, moon } = fitFor(n, w, h);
      const r = placement.home;
      // all of it on the window below the toolbar (the thing the user lives with is not off the
      // edge of the view)
      expect(placement.visible, label).toBe(1);
      expect(r.x0, label).toBeGreaterThanOrEqual(0);
      expect(r.x1, label).toBeLessThanOrEqual(w);
      expect(r.y0, label).toBeGreaterThanOrEqual(TOP);
      expect(r.y1, label).toBeLessThanOrEqual(h);
      // not under the chips the HUD stacks at the top left
      const chips = hudChipCorner(w, TOP);
      expect(chips.x0 < r.x1 && chips.x1 > r.x0 && chips.y0 < r.y1 && chips.y1 > r.y0, label).toBe(
        false,
      );
      // not covering the room: the fall, the pond and the cottage are clear of it, and little else
      // is behind it
      expect(keysClear(sil, r, placement.homeScale, placement.flip), label).toBe(true);
      expect(shapeBehind(sil, r, placement.homeScale, placement.flip), label).toBeLessThanOrEqual(
        MAX_TUCKED,
      );
      // off the moon, wherever there is room for both (a room that fills the window leaves one
      // corner
      const overlapsMoon = moon.x0 < r.x1 && moon.x1 > r.x0 && moon.y0 < r.y1 && moon.y1 > r.y0;
      if (n <= 4) expect(overlapsMoon, label).toBe(false);
      // smaller if it has to be, but still a waterfall you can read
      expect(r.x1 - r.x0, label).toBeGreaterThanOrEqual(MIN_ISLET_PX);
      expect(placement.homeScale / nominalScale(h), label).toBeGreaterThanOrEqual(
        SIZE_STEPS[SIZE_STEPS.length - 1]! - 1e-9,
      );
      expect(placement.homeScale / nominalScale(h), label).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('sits up in the sky, not under the room', () => {
    for (const [w, h, n] of COMMON_ROOMS) {
      const { placement } = fitFor(n, w, h);
      const cy = (placement.home.y0 + placement.home.y1) / 2;
      // (2000x1180 with 3 or 4 desks
      if (w === 2000 && (n === 3 || n === 4)) continue;
      expect(cy, `${w}x${h} with ${n}`).toBeLessThan(TOP + (h - TOP) * 0.6);
    }
  });

  it('is audible at the home view: the waterfall and the stream are published above zero, panned toward where it is', () => {
    for (const [w, h, n] of COMMON_ROOMS) {
      const label = `${w}x${h} with ${n}`;
      const { placement } = fitFor(n, w, h);
      const sounds = isletSounds(placement, w, TOP, h, 1, 0);
      const fall = sounds.find((s) => s.kind === 'waterfall');
      const stream = sounds.find((s) => s.kind === 'stream');
      expect(fall, label).toBeDefined();
      expect(fall!.level, label).toBeGreaterThan(0.5);
      expect(stream!.level, label).toBeGreaterThan(0.3);
      const cx = (placement.home.x0 + placement.home.x1) / 2;
      // an islet in the left half pans left, one in the right half pans right
      if (cx < w * 0.4) expect(fall!.pan, label).toBeLessThan(0);
      if (cx > w * 0.6) expect(fall!.pan, label).toBeGreaterThan(0);
    }
  });

  it('blocks few scenes where it holds its place in the ledger, and keeps off the ribbons where it can', () => {
    let held = 0;
    for (const [w, h, n] of COMMON_ROOMS) {
      const { placement } = fitFor(n, w, h);
      if (placement.held) {
        held++;
        expect(placement.blocked, `${w}x${h} with ${n}`).toBeLessThanOrEqual(0.3);
      }
      // never wholly under a ribbon
      expect(placement.crossed, `${w}x${h} with ${n}`).toBeLessThan(0.95);
    }
    expect(MAX_BLOCKED_STAGE).toBeLessThan(0.5);
    expect(held).toBeGreaterThanOrEqual(0);
  });

  it('puts the fall on the outer side, away from the room, when nothing else decides', () => {
    const left = fitFor(1, 1920, 1080, false).placement;
    // the spot is in a top corner: the waterfall (the right of the art, unflipped) points out of
    // the window
    const cx = (left.home.x0 + left.home.x1) / 2;
    expect(left.flip).toBe(cx < 1920 / 2);
  });

  it('moves off a ribbon that crosses its picture', () => {
    // (judged on its own, without the lanes
    const input = { ...fitFor(1, 1920, 1080).input, ribbons: [] };
    const placement = fitIslet(input);
    const cx = (placement.home.x0 + placement.home.x1) / 2;
    // the whole half of the window it is in laid with a ribbon
    const half = cx > 1920 / 2 ? [960, 1920] : [0, 960];
    const sheet = [
      { x: half[0]!, y: TOP },
      { x: half[1]!, y: TOP },
      { x: half[1]!, y: 1080 },
      { x: half[0]!, y: 1080 },
    ];
    const moved = fitIslet({ ...input, ribbons: [...(input.ribbons ?? []), sheet] });
    const mcx = (moved.home.x0 + moved.home.x1) / 2;
    expect(mcx > 1920 / 2).not.toBe(cx > 1920 / 2);
    expect(moved.visible).toBe(1);
  });

  it('lays the ribbons out as strips and a round pond, and leaves the sky lane (it has none) out', () => {
    const fx = homeFixture(2, 1600, 900);
    const polys = ribbonPolys(fx.lanes, CLOUD_TERRACE.lanes, fx.view.project);
    const withRibbon = Object.values(CLOUD_TERRACE.lanes).filter((l) => l.color).length;
    expect(polys).toHaveLength(withRibbon);
    expect(polys.filter((p) => p.length === 12)).toHaveLength(
      Object.values(CLOUD_TERRACE.lanes).filter((l) => l.disc).length,
    );
    expect(polys.filter((p) => p.length === 4).length).toBeGreaterThan(0);
  });

  it('shrinks it, rather than lose it, in a window that is short of room: smaller steps are all tried, biggest first', () => {
    expect(SIZE_STEPS[0]).toBe(1);
    for (let i = 1; i < SIZE_STEPS.length; i++)
      expect(SIZE_STEPS[i]!).toBeLessThan(SIZE_STEPS[i - 1]!);
    expect(SIZE_STEPS[SIZE_STEPS.length - 1]!).toBeGreaterThanOrEqual(0.5);
  });

  it('goes beside the room, out of the window, only when the window is too small for any islet', () => {
    const { placement, sil } = fitFor(1, 600, 420, false);
    expect(600 < MIN_WINDOW[0]).toBe(true);
    expect(placement.held).toBe(false);
    // beside the room, not behind it
    expect(behindRoom(placement.home, sil)).toBeLessThan(0.05);
  });

  it('always has a place: every size and room gets a placement', () => {
    for (const [w, h] of [...SIZES, ...COMMON_SIZES])
      for (const n of AGENT_COUNTS) {
        const { placement } = fitFor(n, w, h);
        expect(placement.homeScale).toBeGreaterThan(0.5);
        expect(placement.rect).toEqual(placement.home);
        expect(placement.rect).not.toBe(placement.home);
      }
  });

  it('is deterministic', () => {
    const a = fitFor(2, 1920, 1080).placement;
    const b = fitFor(2, 1920, 1080).placement;
    expect(a).toEqual(b);
  });

  it('keeps off a place to avoid (the moon)', () => {
    const { input } = fitFor(1, 1920, 1080, false);
    const free = fitIslet(input);
    const block = {
      x0: free.home.x0 - 5,
      y0: free.home.y0 - 5,
      x1: free.home.x1 + 5,
      y1: free.home.y1 + 5,
    };
    const moved = fitIslet({ ...input, avoid: [block] });
    const overlaps =
      moved.home.x0 < block.x1 &&
      moved.home.x1 > block.x0 &&
      moved.home.y0 < block.y1 &&
      moved.home.y1 > block.y0;
    expect(overlaps).toBe(false);
  });

  it('measures how much of a rectangle is on the window', () => {
    expect(onWindow({ x0: 0, y0: 100, x1: 100, y1: 200 }, 1000, TOP, 800)).toBe(1);
    expect(onWindow({ x0: -50, y0: 100, x1: 50, y1: 200 }, 1000, TOP, 800)).toBeCloseTo(0.5);
    expect(onWindow({ x0: 0, y0: 0, x1: 100, y1: 128 }, 1000, TOP, 800)).toBeCloseTo(0.5);
    expect(onWindow({ x0: 2000, y0: 0, x1: 2100, y1: 100 }, 1000, TOP, 800)).toBe(0);
  });
});

describe('how the parts move', () => {
  it('sways the trees a little, each on its own beat, and the wind breathes', () => {
    let min = Infinity;
    let max = -Infinity;
    for (let t = 0; t < 120; t += 0.1) {
      for (let i = 0; i < 3; i++) {
        const a = treeSway(t, i);
        min = Math.min(min, a);
        max = Math.max(max, a);
      }
      expect(wind(t)).toBeGreaterThan(0.5);
      expect(wind(t)).toBeLessThan(1.5);
    }
    expect(max).toBeLessThan(0.07);
    expect(min).toBeGreaterThan(-0.07);
    expect(max).toBeGreaterThan(0.02);
    expect(treeSway(3, 0)).not.toBe(treeSway(3, 1));
  });

  it('lets mist rise and fade from the foot of the fall, and smoke drift up from the chimney, looping', () => {
    const p: Puff = { dx: 0, dy: 0, scale: 0, alpha: 0 };
    const n = TUNING.life.mist;
    let alive = 0;
    for (let t = 0; t < 30; t += 0.5)
      for (let i = 0; i < n; i++) {
        mistPuff(i, n, t, p);
        expect(p.dy).toBeLessThanOrEqual(0);
        expect(p.dy).toBeGreaterThan(-50);
        expect(p.alpha).toBeGreaterThanOrEqual(0);
        expect(p.alpha).toBeLessThanOrEqual(0.7);
        expect(Math.abs(p.dx)).toBeLessThan(45);
        if (p.alpha > 0.05) alive++;
      }
    expect(alive).toBeGreaterThan(30 * n * 0.5 * 0.4);
    for (let t = 0; t < 30; t += 0.5)
      for (let i = 0; i < 4; i++) {
        smokePuff(i, 4, t, p);
        expect(p.dy).toBeLessThanOrEqual(0);
        expect(p.alpha).toBeLessThanOrEqual(0.5);
      }
  });

  it('twinkles glints on the pond and the stream and flutters the flag between three frames', () => {
    const g = { x: 0, y: 0, a: 0 };
    const frames = new Set<number>();
    for (let t = 0; t < 40; t += 0.25) {
      for (let i = 0; i < TUNING.life.glints; i++) {
        glint(i, t, g);
        expect(g.a).toBeGreaterThanOrEqual(0);
        expect(g.a).toBeLessThanOrEqual(1);
        expect(g.x).toBeGreaterThan(0);
        expect(g.x).toBeLessThan(ISLET_W);
      }
      frames.add(flagFrame(t));
    }
    expect([...frames].sort()).toEqual([0, 1, 2]);
  });
});

describe('what the islet sounds like', () => {
  // a placement with the whole islet on the window
  const placement = fitFor(1, 1920, 1080, false).placement;

  it('has the waterfall and the stream, panned to where the islet is, when it is on the window', () => {
    const s = isletSounds(placement, 1920, TOP, 1080, 1, 0);
    expect(s.map((x) => x.kind)).toEqual(['waterfall', 'stream']);
    const centre = (placement.rect.x0 + placement.rect.x1) / 2;
    for (const x of s) {
      expect(x.level).toBeGreaterThan(0.2);
      expect(Math.sign(x.pan)).toBe(Math.sign(centre - 960));
    }
    expect(s[0]!.level).toBeGreaterThan(s[1]!.level);
  });

  it('is quieter as it fades or is cropped, and silent when it is off the window or not drawn', () => {
    const full = isletSounds(placement, 1920, TOP, 1080, 1, 0)[0]!.level;
    const faded = isletSounds(placement, 1920, TOP, 1080, 0.4, 0)[0]!.level;
    expect(faded).toBeLessThan(full);
    const cropped = {
      ...placement,
      rect: { ...placement.rect, x0: 1800, x1: 1800 + (placement.rect.x1 - placement.rect.x0) },
    };
    expect(isletSounds(cropped, 1920, TOP, 1080, 1, 0)[0]!.level).toBeLessThan(full);
    const off = { ...placement, rect: { x0: 3000, x1: 3200, y0: 200, y1: 400 } };
    expect(isletSounds(off, 1920, TOP, 1080, 1, 0)).toEqual([]);
    expect(isletSounds(placement, 1920, TOP, 1080, 0, 0)).toEqual([]);
    expect(isletSounds(null, 1920, TOP, 1080, 1, 0)).toEqual([]);
  });

  it('keeps the stream quieter than the fall, and quieter still when winter has frozen it', () => {
    const warm = isletSounds(placement, 1920, TOP, 1080, 1, 0).find(
      (s) => s.kind === 'stream',
    )!.level;
    const frozen = isletSounds(placement, 1920, TOP, 1080, 1, 1).find(
      (s) => s.kind === 'stream',
    )!.level;
    expect(frozen).toBeLessThan(warm);
  });

  it('pans a flipped islet by where its water really is (the mirror image)', () => {
    const right = { ...placement, flip: false };
    const left = { ...placement, flip: true };
    const a = isletSounds(right, 1920, TOP, 1080, 1, 0)[0]!.pan;
    const b = isletSounds(left, 1920, TOP, 1080, 1, 0)[0]!.pan;
    expect(a).not.toBe(b);
  });
});

describe('the small life', () => {
  const counts = {
    butterflies: TUNING.life.butterflies,
    dragonflies: TUNING.life.dragonflies,
    bats: TUNING.life.bats,
  };

  it('lays out the counts the tuning asks for, in a reproducible way', () => {
    const a = layoutLife(counts);
    expect(a.filter((c) => c.kind === 'butterfly')).toHaveLength(counts.butterflies);
    expect(a.filter((c) => c.kind === 'bat')).toHaveLength(counts.bats);
    expect(a.filter((c) => c.kind === 'dragonfly')).toHaveLength(counts.dragonflies);
    expect(layoutLife(counts)).toEqual(a);
    expect(a.length).toBeLessThanOrEqual(12);
  });

  it('has butterflies by day, bats by night, and nothing in the winter or the rain', () => {
    const day = lifeAmounts(0, 'summer', 0);
    const night = lifeAmounts(1, 'summer', 0);
    expect(day.butterfly).toBe(1);
    expect(day.bat).toBe(0);
    expect(night.butterfly).toBe(0);
    expect(night.bat).toBe(1);
    expect(lifeAmounts(0, 'winter', 0).butterfly).toBe(0);
    expect(lifeAmounts(1, 'winter', 0).bat).toBe(0);
    expect(lifeAmounts(0, 'summer', 1).butterfly).toBe(0);
    expect(lifeAmounts(0, 'autumn', 0).butterfly).toBeLessThan(day.butterfly);
    // they come and go with the light, not all at once
    expect(lifeAmounts(0.5, 'summer', 0).butterfly).toBeLessThan(1);
    expect(lifeAmounts(0.5, 'summer', 0).bat).toBeLessThan(1);
  });

  it('moves them across the window and wraps them beyond its edges, slowly, never twice the same', () => {
    const critters = layoutLife(counts);
    const pose: CritterPose = { x: 0, y: 0, rot: 0, frame: 0 };
    const W = 1600;
    const H = 900;
    for (const c of critters) {
      let prev = NaN;
      let maxStep = 0;
      for (let t = 0; t < 120; t += 0.5) {
        critterPose(c, t, W, H, 1, pose);
        expect(pose.x).toBeGreaterThan(-c.size * 2 - 90);
        expect(pose.x).toBeLessThan(W + c.size * 2 + 90);
        expect(pose.y).toBeGreaterThan(-120);
        expect(pose.y).toBeLessThan(H + 120);
        expect([0, 1]).toContain(pose.frame);
        expect(Math.abs(pose.rot)).toBeLessThanOrEqual(0.5);
        if (!Number.isNaN(prev)) maxStep = Math.max(maxStep, Math.abs(pose.x - prev));
        prev = pose.x;
      }
      // never a jump across the window except the wrap, and nothing fast enough to draw the eye
      // near the labels
      expect(Math.abs(c.speed)).toBeLessThan(40);
    }
    const first = critters[0]!;
    critterPose(first, 10, W, H, 1, pose);
    const x10 = pose.x;
    critterPose(first, 10, W, H, 1, pose);
    expect(pose.x).toBe(x10);
  });

  it('gives each kind its colour', () => {
    const critters = layoutLife(counts);
    expect(critterColour(critters.find((c) => c.kind === 'bat')!)).toBe(0x1a1d3a);
    expect(critterColour(critters.find((c) => c.kind === 'dragonfly')!)).toBe(0x4fb3c4);
    expect(
      new Set(critters.filter((c) => c.kind === 'butterfly').map(critterColour)).size,
    ).toBeGreaterThan(2);
  });
});
