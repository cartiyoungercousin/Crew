import { describe, expect, it } from 'vitest';
import { cycleRate, gaitFrame, gaitParams, legIk, type LegDims } from './gait';

// Roughly the chibi rig: thigh 0.184, shin 0.176 (legs scaled to 0.8), ankle 0.028.
const DIMS: LegDims = { thigh: 0.184, shin: 0.176, ankle: 0.028 };
const L = DIMS.thigh + DIMS.shin;

describe('legIk', () => {
  it('puts the ankle where it was asked to (forward kinematics round trip)', () => {
    for (const [fx, drop] of [
      [0, 0.34],
      [0.1, 0.3],
      [-0.12, 0.32],
      [0.15, 0.25],
    ] as const) {
      const a = legIk(DIMS, fx, drop);
      // thigh points down rotated forward by flex; shin is rotated back by the knee bend
      const kneeX = Math.sin(a.flex) * DIMS.thigh;
      const kneeY = Math.cos(a.flex) * DIMS.thigh;
      const ankleX = kneeX + Math.sin(a.flex - a.knee) * DIMS.shin;
      const ankleY = kneeY + Math.cos(a.flex - a.knee) * DIMS.shin;
      expect(ankleX).toBeCloseTo(fx, 4);
      expect(ankleY).toBeCloseTo(drop, 4);
    }
  });

  it('keeps the sole flat to the ground (foot pitch = thigh flex - knee bend)', () => {
    const a = legIk(DIMS, 0.1, 0.3);
    expect(a.foot).toBeCloseTo(a.flex - a.knee, 6);
  });

  it('never asks for a leg longer than it is (clamps the reach)', () => {
    const a = legIk(DIMS, 0.5, 0.5);
    expect(Number.isFinite(a.flex) && Number.isFinite(a.knee)).toBe(true);
    expect(a.knee).toBeGreaterThanOrEqual(0);
  });
});

describe('gaitParams', () => {
  it('walks at walking speed, runs at running speed, and the stride grows with speed', () => {
    const walk = gaitParams(DIMS, 2.4 * L);
    const run = gaitParams(DIMS, 8.4 * L);
    expect(walk.run).toBeLessThan(0.05);
    expect(run.run).toBeGreaterThan(0.95);
    expect(run.stride).toBeGreaterThan(walk.stride);
    expect(run.duty).toBeLessThan(0.5); // a flight phase
    expect(walk.duty).toBeGreaterThan(0.5); // double support
  });

  it('shrinks the stride to (nearly) nothing as the mini stops, but keeps a finite cadence', () => {
    const tiny = gaitParams(DIMS, 0.01 * L);
    expect(tiny.stride).toBeLessThan(0.2 * L);
    expect(cycleRate(DIMS, 0.01 * L)).toBeLessThan(2.5);
    expect(cycleRate(DIMS, 0.01 * L)).toBeGreaterThan(0.05);
  });
});

describe('planted feet (no sliding)', () => {
  // Walk the hips along at speed v; a foot in stance must stay at the same world x.
  function worstSlide(v: number): { slide: number; stanceSamples: number } {
    const dt = 1 / 240;
    let phase = 0.13;
    let hipX = 0;
    let worst = 0;
    let n = 0;
    const anchor: { left: number | null; right: number | null } = { left: null, right: null };
    for (let i = 0; i < 4 * 240; i++) {
      const f = gaitFrame(DIMS, phase, v);
      for (const side of ['left', 'right'] as const) {
        const foot = side === 'left' ? f.leftFoot : f.rightFoot;
        if (foot.ground) {
          const wx = hipX + foot.x;
          if (anchor[side] === null) anchor[side] = wx;
          worst = Math.max(worst, Math.abs(wx - anchor[side]!));
          n++;
        } else anchor[side] = null;
      }
      phase += cycleRate(DIMS, v) * dt;
      hipX += v * dt;
    }
    return { slide: worst, stanceSamples: n };
  }

  it('walking: the planted foot moves less than 2% of a stride', () => {
    const v = 2.4 * L;
    const { slide, stanceSamples } = worstSlide(v);
    expect(stanceSamples).toBeGreaterThan(500);
    expect(slide).toBeLessThan(0.02 * gaitParams(DIMS, v).stride + 1e-3);
  });

  it('running: the planted foot moves less than 2% of a stride', () => {
    const v = 8.4 * L;
    const { slide } = worstSlide(v);
    expect(slide).toBeLessThan(0.02 * gaitParams(DIMS, v).stride + 1e-3);
  });

  it('a slow start: still no sliding while the speed ramps up', () => {
    const dt = 1 / 240;
    let phase = 0;
    let hipX = 0;
    let v = 0;
    let anchor: number | null = null;
    let worst = 0;
    for (let i = 0; i < 3 * 240; i++) {
      v = Math.min(2.4 * L, v + 3 * L * dt);
      const f = gaitFrame(DIMS, phase, Math.max(v, 0.02));
      if (f.leftFoot.ground) {
        const wx = hipX + f.leftFoot.x;
        anchor ??= wx;
        worst = Math.max(worst, Math.abs(wx - anchor));
      } else anchor = null;
      phase += cycleRate(DIMS, Math.max(v, 0.02)) * dt;
      hipX += v * dt;
    }
    expect(worst).toBeLessThan(0.14 * L);
  });
});

describe('the legs stay legal', () => {
  it('hips never drop through the floor and knees never bend backwards, walking or running', () => {
    for (const vl of [0.3, 1, 2.4, 5, 8.4]) {
      for (let phase = 0; phase < 1; phase += 0.02) {
        const f = gaitFrame(DIMS, phase, vl * L);
        expect(f.hipsY).toBeLessThanOrEqual(0.2 * L);
        expect(f.hipsY).toBeGreaterThan(-0.6 * L);
        expect(f.left.knee).toBeGreaterThanOrEqual(-1e-6);
        expect(f.right.knee).toBeGreaterThanOrEqual(-1e-6);
        expect(Math.abs(f.armSwing)).toBeLessThanOrEqual(1.0001);
      }
    }
  });

  it('a run has flight phases (both feet up) and a walk does not', () => {
    let runFlight = 0;
    let walkFlight = 0;
    for (let phase = 0; phase < 1; phase += 0.01) {
      if (gaitFrame(DIMS, phase, 8.4 * L).flight) runFlight++;
      if (gaitFrame(DIMS, phase, 2.4 * L).flight) walkFlight++;
    }
    expect(runFlight).toBeGreaterThan(10);
    expect(walkFlight).toBe(0);
  });
});
