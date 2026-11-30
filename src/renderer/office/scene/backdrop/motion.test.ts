import { describe, expect, it } from 'vitest';
import {
  PARALLAX_CLAMP,
  ambientAlphas,
  ambientClock,
  cloudPosition,
  contrailAt,
  dayKey,
  driftPosition,
  flockAt,
  flockBird,
  layoutClouds,
  layoutDrifters,
  layoutMotes,
  layoutStars,
  motePosition,
  panFromCamera,
  parallaxFor,
  ridgeY,
  seasonOf,
  twinkle,
  type BirdOut,
  type DriftOut,
  type Flock,
  type Offset2,
} from './motion';
import { CLOUD_TERRACE, DAY_AMBIENT_MAX, ambientBudget } from './theme';

describe('parallax', () => {
  it('moves a layer against the pan by the factor, clamped to 40 px', () => {
    expect(parallaxFor(0.1, { x: 100, y: -50 }, 1)).toEqual({ dx: -10, dy: 5, scale: 1 });
    expect(parallaxFor(0.2, { x: 1000, y: 0 }, 1).dx).toBe(-PARALLAX_CLAMP);
    expect(parallaxFor(0.2, { x: -1000, y: 1000 }, 1)).toMatchObject({
      dx: PARALLAX_CLAMP,
      dy: -PARALLAX_CLAMP,
    });
  });

  it('scales a layer by 1 + (zoom - 1) x factor', () => {
    expect(parallaxFor(0.2, { x: 0, y: 0 }, 2).scale).toBeCloseTo(1.2);
    expect(parallaxFor(0.05, { x: 0, y: 0 }, 0.5).scale).toBeCloseTo(0.975);
    expect(parallaxFor(0, { x: 50, y: 50 }, 3).scale).toBe(1);
  });

  it('reads the pan off the camera axes', () => {
    expect(panFromCamera([2, 0, 0], [1, 0, 0], [0, 1, 0], 100).x).toBe(200);
    expect(panFromCamera([0, 1, 0], [1, 0, 0], [0, 1, 0], 50).y).toBe(-50);
  });
});

describe('stars and motes', () => {
  const cfg = {
    count: 60,
    twinkling: 6,
    period: [3, 7] as [number, number],
    size: [3, 8] as [number, number],
    band: [0.05, 0.5] as [number, number],
  };

  it('lays out 60 stars, 6 of them twinkling on a 3-7 s period, the same every time', () => {
    const stars = layoutStars(cfg);
    expect(stars).toHaveLength(60);
    expect(stars.filter((s) => s.twinkles)).toHaveLength(6);
    for (const s of stars) {
      expect(s.y).toBeGreaterThanOrEqual(0.05);
      expect(s.y).toBeLessThanOrEqual(0.5);
      expect(s.period).toBeGreaterThanOrEqual(3);
      expect(s.period).toBeLessThanOrEqual(7);
    }
    expect(layoutStars(cfg)).toEqual(stars);
  });

  it('twinkle stays between 0.25 and 1', () => {
    for (let t = 0; t < 20; t += 0.37) {
      const v = twinkle(t, 5, 1.2);
      expect(v).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(v).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('motes rise, wrap and sway', () => {
    const motes = layoutMotes({ count: 24, size: [2, 4], rise: 6, sway: 8 });
    expect(motes).toHaveLength(24);
    const m = motes[0]!;
    const a = motePosition(m, 0, 1000, 800);
    const b = motePosition(m, 10, 1000, 800);
    expect(b.y).not.toBe(a.y);
    for (let t = 0; t < 500; t += 7) {
      const p = motePosition(m, t, 1000, 800);
      expect(p.y).toBeGreaterThanOrEqual(-12);
      expect(p.y).toBeLessThanOrEqual(812);
    }
  });
});

describe('hills and seasons', () => {
  it('keeps a ridge within its amplitude of the base', () => {
    const ridge = {
      base: 0.7,
      amp: 0.05,
      waves: [
        [1.3, 0.4, 1],
        [2.9, 2.1, 0.55],
      ] as [number, number, number][],
    };
    for (let x = 0; x <= 1; x += 0.05) {
      expect(Math.abs(ridgeY(ridge, x) - 0.7)).toBeLessThanOrEqual(0.05 + 1e-9);
    }
  });

  it('knows the seasons (northern hemisphere)', () => {
    expect(seasonOf(new Date(2026, 0, 15))).toBe('winter');
    expect(seasonOf(new Date(2026, 2, 1))).toBe('spring');
    expect(seasonOf(new Date(2026, 6, 4))).toBe('summer');
    expect(seasonOf(new Date(2026, 10, 18))).toBe('autumn');
    expect(seasonOf(new Date(2026, 11, 1))).toBe('winter');
  });

  it('numbers local days', () => {
    expect(dayKey(new Date(2026, 5, 1, 1))).toBe(dayKey(new Date(2026, 5, 1, 23)));
    expect(dayKey(new Date(2026, 5, 2))).toBe(dayKey(new Date(2026, 5, 1)) + 1);
  });
});

describe('the daytime ambient layer', () => {
  const cfg = CLOUD_TERRACE.dayAmbient!;
  const W = 1280;
  const H = 800;
  const PAD = 160;

  it('is part of the shipped theme and stays within its sprite budget', () => {
    expect(cfg).toBeDefined();
    expect(ambientBudget(cfg)).toBeLessThanOrEqual(DAY_AMBIENT_MAX);
    expect(ambientBudget(cfg)).toBeGreaterThanOrEqual(10);
    expect(ambientBudget(undefined)).toBe(0);
  });

  describe('clouds', () => {
    const clouds = layoutClouds(cfg.clouds);

    it('lays out the configured number of clouds in two depth bands, the same every time', () => {
      expect(clouds).toHaveLength(cfg.clouds.count);
      expect(layoutClouds(cfg.clouds)).toEqual(clouds);
      const parallaxes = new Set(clouds.map((c) => c.parallax));
      expect([...parallaxes].sort()).toEqual([cfg.clouds.far.parallax, cfg.clouds.near.parallax]);
      for (const c of clouds) {
        expect(c.y).toBeGreaterThanOrEqual(cfg.clouds.band[0]);
        expect(c.y).toBeLessThanOrEqual(cfg.clouds.band[1]);
        expect(c.tile).toBeGreaterThanOrEqual(0);
        expect(c.tile).toBeLessThan(cfg.clouds.tiles.length);
        expect(c.speed).toBeGreaterThan(0);
        expect(c.speed).toBeLessThanOrEqual(cfg.clouds.near.speed[1]);
      }
      // the far band is the slower, smaller one
      const far = clouds.filter((c) => c.parallax === cfg.clouds.far.parallax);
      const near = clouds.filter((c) => c.parallax === cfg.clouds.near.parallax);
      expect(far.length).toBeGreaterThan(0);
      expect(near.length).toBeGreaterThan(0);
      expect(Math.max(...far.map((c) => c.speed))).toBeLessThanOrEqual(cfg.clouds.far.speed[1]);
      expect(Math.min(...near.map((c) => c.speed))).toBeGreaterThanOrEqual(
        cfg.clouds.near.speed[0],
      );
    });

    it('drifts to the right and wraps beyond the screen edge, never leaving its bounds', () => {
      const p: Offset2 = { x: 0, y: 0 };
      for (const c of clouds) {
        let sawOff = false;
        let wrapped = 0;
        let last = Number.NaN;
        for (let t = 0; t < 4000; t += 5) {
          cloudPosition(c, t, W, H, PAD, p);
          expect(p.x).toBeGreaterThanOrEqual(-PAD);
          expect(p.x).toBeLessThan(W + PAD);
          expect(p.y).toBe(c.y * H);
          if (p.x < 0 || p.x > W) sawOff = true;
          if (!Number.isNaN(last)) {
            if (p.x < last) wrapped++;
            else expect(p.x - last).toBeCloseTo(c.speed * 5, 6);
          }
          last = p.x;
        }
        expect(sawOff).toBe(true);
        expect(wrapped).toBeGreaterThan(0);
      }
    });

    it('is a pure function of the clock: same time, same place; frozen clock, frozen cloud', () => {
      const a: Offset2 = { x: 0, y: 0 };
      const b: Offset2 = { x: 0, y: 0 };
      cloudPosition(clouds[0]!, 123.4, W, H, PAD, a);
      cloudPosition(clouds[0]!, 123.4, W, H, PAD, b);
      expect(a).toEqual(b);
      // at the calm 5 fps a cloud moves a couple of px a frame, not a jump
      cloudPosition(clouds[0]!, 123.6, W, H, PAD, b);
      expect(Math.abs(b.x - a.x)).toBeLessThan(3);
    });
  });

  describe('drifters', () => {
    const seeds = layoutDrifters(cfg.drift);
    const out: DriftOut = { x: 0, y: 0, rot: 0, flip: 1 };

    it('lays out the configured number, the same every time', () => {
      expect(seeds).toHaveLength(cfg.drift.count);
      expect(layoutDrifters(cfg.drift)).toEqual(seeds);
    });

    it('wraps within the screen plus its padding, in every season (also when they rise)', () => {
      for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
        const s = cfg.drift.seasons[season];
        for (const d of seeds) {
          for (let t = 0; t < 3000; t += 7) {
            driftPosition(d, t, W, H, PAD, s, out);
            expect(out.x).toBeGreaterThanOrEqual(-PAD - d.sway - 1e-9);
            expect(out.x).toBeLessThan(W + PAD + d.sway);
            expect(out.y).toBeGreaterThanOrEqual(-PAD);
            expect(out.y).toBeLessThan(H + PAD);
            expect(Math.abs(out.rot)).toBeLessThanOrEqual(s.tumble + 1e-9);
            expect(out.flip).toBeGreaterThanOrEqual(1 - s.flip - 1e-9);
            expect(out.flip).toBeLessThanOrEqual(1 + 1e-9);
          }
        }
      }
    });

    it('falls (or, for a dandelion seed, rises) and drifts with the wind', () => {
      const d = seeds[0]!;
      const a: DriftOut = { x: 0, y: 0, rot: 0, flip: 1 };
      const b: DriftOut = { x: 0, y: 0, rot: 0, flip: 1 };
      const fall = { fall: 20, wind: 0, tumble: 0, flip: 0 };
      driftPosition(d, 10, W, H, PAD, fall, a);
      driftPosition(d, 11, W, H, PAD, fall, b);
      expect(b.y - a.y).toBeCloseTo(20 * d.speedK, 6);
      const rise = { fall: -20, wind: 0, tumble: 0, flip: 0 };
      driftPosition(d, 10, W, H, PAD, rise, a);
      driftPosition(d, 11, W, H, PAD, rise, b);
      expect(b.y - a.y).toBeCloseTo(-20 * d.speedK, 6);
    });

    it('is deterministic', () => {
      const a: DriftOut = { x: 0, y: 0, rot: 0, flip: 1 };
      const b: DriftOut = { x: 0, y: 0, rot: 0, flip: 1 };
      const s = cfg.drift.seasons.autumn;
      driftPosition(seeds[3]!, 321.5, W, H, PAD, s, a);
      driftPosition(seeds[3]!, 321.5, W, H, PAD, s, b);
      expect(a).toEqual(b);
    });
  });

  describe('birds', () => {
    const flock: Flock = { slot: 0, count: 0, dir: 1, progress: 0, x: 0, y: 0, alpha: 0 };
    const STEP = 0.5;
    const crossings = (seconds: number): [number, number][] => {
      const runs: [number, number][] = [];
      let from = -1;
      for (let t = 0; t <= seconds; t += STEP) {
        const on = flockAt(t, cfg.birds, W, H, PAD, flock);
        if (on && from < 0) from = t;
        if (!on && from >= 0) {
          runs.push([from, t - STEP]);
          from = -1;
        }
      }
      return runs;
    };

    it('lets a flock cross now and then, each taking `duration` seconds, never closer than minGap', () => {
      const runs = crossings(20_000);
      // about one a slot, a fifth of the slots empty
      expect(runs.length).toBeGreaterThan((20_000 / cfg.birds.slot) * 0.5);
      expect(runs.length).toBeLessThan((20_000 / cfg.birds.slot) * 1.01);
      for (const [a, b] of runs)
        expect(b - a).toBeGreaterThanOrEqual(cfg.birds.duration - 2 * STEP);
      for (let i = 1; i < runs.length; i++) {
        expect(runs[i]![0] - runs[i - 1]![1]).toBeGreaterThanOrEqual(cfg.birds.minGap - 2 * STEP);
      }
    });

    it('is the same sky for the same clock', () => {
      const a = crossings(1500);
      const b = crossings(1500);
      expect(a).toEqual(b);
      expect(a.length).toBeGreaterThan(0);
    });

    it('crosses from beyond one edge to beyond the other, fading in and out, with 3 to 5 birds', () => {
      const [start, end] = crossings(2000)[0]!;
      const probe: Flock = { slot: 0, count: 0, dir: 1, progress: 0, x: 0, y: 0, alpha: 0 };
      flockAt(start + STEP, cfg.birds, W, H, PAD, probe);
      const dir = probe.dir;
      expect(probe.alpha).toBeLessThan(0.5);
      expect(dir === 1 ? probe.x < 0 : probe.x > W).toBe(true);
      flockAt(end - STEP, cfg.birds, W, H, PAD, probe);
      expect(dir === 1 ? probe.x > W - 100 : probe.x < 100).toBe(true);
      flockAt((start + end) / 2, cfg.birds, W, H, PAD, probe);
      expect(probe.alpha).toBe(1);
      expect(probe.x).toBeGreaterThan(0);
      expect(probe.x).toBeLessThan(W);
      expect(probe.y).toBeGreaterThanOrEqual((cfg.birds.band[0] - 0.06) * H);
      expect(probe.y).toBeLessThanOrEqual((cfg.birds.band[1] + 0.06) * H);
      for (let t = 0; t < 6000; t += 3) {
        if (flockAt(t, cfg.birds, W, H, PAD, probe)) {
          expect(probe.count).toBeGreaterThanOrEqual(cfg.birds.flock[0]);
          expect(probe.count).toBeLessThanOrEqual(cfg.birds.flock[1]);
        }
      }
    });

    it('flies its birds in a V behind the leader with two wing frames', () => {
      const [start, end] = crossings(2000)[0]!;
      const t = (start + end) / 2;
      expect(flockAt(t, cfg.birds, W, H, PAD, flock)).toBe(true);
      const leader: BirdOut = { x: 0, y: 0, frame: 0, scale: 1 };
      const bird: BirdOut = { x: 0, y: 0, frame: 0, scale: 1 };
      flockBird(flock, 0, t, cfg.birds, 1, leader);
      const frames = new Set<number>();
      for (let i = 1; i < flock.count; i++) {
        flockBird(flock, i, t, cfg.birds, 1, bird);
        // behind: against the direction of flight
        expect((leader.x - bird.x) * flock.dir).toBeGreaterThan(0);
        expect(bird.scale).toBeGreaterThanOrEqual(0.9);
        expect(bird.scale).toBeLessThanOrEqual(1.1);
      }
      for (let i = 0; i < flock.count; i++) {
        for (let s = 0; s < 4; s += 0.1) {
          flockBird(flock, i, t + s, cfg.birds, 1, bird);
          frames.add(bird.frame);
        }
      }
      expect([...frames].sort()).toEqual([0, 1]);
    });
  });

  it('never puts more sprites on screen than the budget', () => {
    const clouds = layoutClouds(cfg.clouds);
    const drifters = layoutDrifters(cfg.drift);
    const flock: Flock = { slot: 0, count: 0, dir: 1, progress: 0, x: 0, y: 0, alpha: 0 };
    let most = 0;
    for (let t = 0; t < 8000; t += 1) {
      const birds = flockAt(t, cfg.birds, W, H, PAD, flock) ? flock.count : 0;
      most = Math.max(most, clouds.length + drifters.length + birds);
    }
    expect(most).toBeLessThanOrEqual(ambientBudget(cfg));
    expect(most).toBeLessThanOrEqual(DAY_AMBIENT_MAX);
  });

  describe('time of day and reduced motion', () => {
    it('is on by day and fades out entirely at night', () => {
      for (const preset of ['morning', 'day', 'golden'] as const) {
        const a = ambientAlphas(CLOUD_TERRACE.palettes[preset], false);
        expect(a.cloud, preset).toBeGreaterThan(0);
        expect(a.drift, preset).toBeGreaterThan(0);
        expect(a.bird, preset).toBeGreaterThan(0);
        // low contrast: it never becomes the main thing in the picture
        expect(a.cloud * cfg.clouds.near.alpha).toBeLessThan(0.8);
      }
      expect(ambientAlphas(CLOUD_TERRACE.palettes.night, false)).toEqual({
        cloud: 0,
        drift: 0,
        bird: 0,
      });
    });

    it('with reduced motion the drifters and birds are gone and the clouds stand perfectly still', () => {
      const day = CLOUD_TERRACE.palettes.day;
      const a = ambientAlphas(day, true);
      expect(a.drift).toBe(0);
      expect(a.bird).toBe(0);
      expect(a.cloud).toBe(day.cloudAlpha);
      expect(ambientClock(987.6, true)).toBe(0);
      expect(ambientClock(987.6, false)).toBe(987.6);
      const c = layoutClouds(cfg.clouds)[2]!;
      const p: Offset2 = { x: 0, y: 0 };
      const q: Offset2 = { x: 0, y: 0 };
      cloudPosition(c, ambientClock(5, true), W, H, PAD, p);
      cloudPosition(c, ambientClock(5000, true), W, H, PAD, q);
      expect(q).toEqual(p);
    });

    it('a theme without the palette keys has no layer', () => {
      expect(ambientAlphas({}, false)).toEqual({ cloud: 0, drift: 0, bird: 0 });
    });
  });
});

describe('the contrail', () => {
  const cfg = CLOUD_TERRACE.contrail!;
  const out = { x0: 0, y0: 0, x1: 0, y1: 0, alpha: 0 };

  it('shows up now and then, never more than one per slot, high in the sky', () => {
    let seen = 0;
    let slots = 0;
    for (let slot = 0; slot < 60; slot++) {
      let inSlot = false;
      for (let t = slot * cfg.slot; t < (slot + 1) * cfg.slot; t += 2) {
        if (!contrailAt(t, cfg, 1440, 900, out)) continue;
        inSlot = true;
        expect(out.alpha).toBeGreaterThanOrEqual(0);
        expect(out.alpha).toBeLessThanOrEqual(1);
        expect(Math.min(out.y0, out.y1)).toBeGreaterThan(900 * (cfg.band[0] - 0.08));
        expect(Math.max(out.y0, out.y1)).toBeLessThan(900 * (cfg.band[1] + 0.08));
      }
      if (inSlot) slots++;
      seen += inSlot ? 1 : 0;
    }
    // about half the slots are empty, and none is crowded
    expect(slots).toBeGreaterThan(15);
    expect(slots).toBeLessThan(50);
    expect(seen).toBe(slots);
  });

  it('draws its head across steadily and lets the tail follow', () => {
    let start = -1;
    for (let t = 0; t < 3600 && start < 0; t += 1)
      if (contrailAt(t, cfg, 1440, 900, out)) start = t;
    expect(start).toBeGreaterThanOrEqual(0);
    const dir = Math.sign(out.x1 - out.x0 || 1);
    let lastHead = -Infinity;
    let lastTail = -Infinity;
    for (let t = start; contrailAt(t, cfg, 1440, 900, out); t += 1) {
      expect(out.x1 * dir).toBeGreaterThanOrEqual(lastHead - 1e-9);
      expect(out.x0 * dir).toBeGreaterThanOrEqual(lastTail - 1e-9);
      lastHead = out.x1 * dir;
      lastTail = out.x0 * dir;
    }
  });

  it('is gone before t = 0 and is a pure function of the clock', () => {
    expect(contrailAt(-1, cfg, 1440, 900, out)).toBe(false);
    const a = { ...out };
    const b = { ...out };
    contrailAt(1234.5, cfg, 1440, 900, a);
    contrailAt(1234.5, cfg, 1440, 900, b);
    expect(a).toEqual(b);
  });
});
