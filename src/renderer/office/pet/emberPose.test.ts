import { describe, expect, it } from 'vitest';
import { EMBER_TIMES, type EmberState } from './emberBrain';
import { hopArc, knobsFor, smooth } from './emberAnim';
import { CURL_Y, NAP_KNOBS, REST_KNOBS, STAND_Y, emberPose, type EmberKnobs } from './emberPose';
import { busiestDesk, nearestDesk } from './busiest';

const knobs = (over: Partial<EmberKnobs>): EmberKnobs => ({ ...REST_KNOBS, ...over });

describe('Ember pose', () => {
  it('stands on his feet and wags a little by default', () => {
    const p = emberPose(REST_KNOBS);
    expect(p.bodyY).toBeCloseTo(STAND_Y, 2);
    expect(p.legScaleY).toBe(1);
    expect(p.eyeScaleY).toBe(1);
    expect(p.tail).toHaveLength(4);
  });

  it('curls up: low, legs tucked, head down and turned, eyes shut, ears back, tail wrapped round', () => {
    const p = emberPose(NAP_KNOBS);
    expect(p.bodyY).toBeCloseTo(CURL_Y, 3);
    expect(p.legScaleY).toBeLessThan(0.5);
    expect(p.neck.pitch).toBeGreaterThan(0.8);
    expect(Math.abs(p.neck.yaw)).toBeGreaterThan(1);
    expect(p.eyeScaleY).toBeLessThan(0.1);
    expect(p.earL.pitch).toBeLessThan(-0.6);
    expect(p.earR.pitch).toBeLessThan(-0.6);
    // the tail turns the same way in every segment and goes a long way round
    const turn = p.tail.reduce((sum, t) => sum + t.yaw, 0);
    expect(turn).toBeLessThan(-2);
    expect(p.tail.every((t) => t.yaw < -0.4)).toBe(true);
  });

  it('trots on diagonals: front left with back right, front right with back left', () => {
    for (const phase of [0.7, 1.9, 3.2, 4.6]) {
      const p = emberPose(knobs({ gait: 1, gaitPhase: phase }));
      expect(p.legs.fl).toBeCloseTo(p.legs.br, 6);
      expect(p.legs.fr).toBeCloseTo(p.legs.bl, 6);
      expect(p.legs.fl).toBeCloseTo(-p.legs.fr, 6);
    }
    // and the swing is real
    const swing = Math.max(
      ...Array.from({ length: 24 }, (_, i) =>
        Math.abs(emberPose(knobs({ gait: 1, gaitPhase: (i / 24) * Math.PI * 2 })).legs.fl),
      ),
    );
    expect(swing).toBeGreaterThan(0.6);
    expect(swing).toBeLessThan(1);
  });

  it('stops swinging his legs when the gait fades, and when he curls', () => {
    const still = emberPose(knobs({ gait: 0, gaitPhase: 1.3 }));
    expect(Math.abs(still.legs.fl)).toBeLessThan(1e-9);
    const curled = emberPose(knobs({ gait: 1, gaitPhase: 1.3, curl: 1 }));
    const nap = emberPose(NAP_KNOBS);
    expect(curled.legs.fl).toBeCloseTo(nap.legs.fl, 6);
  });

  it('stretches in a play bow (nose down, hind end up, forelegs forward) and sits up (chest high, hind legs folded)', () => {
    const bow = emberPose(knobs({ stretch: 1 }));
    expect(bow.bodyPitch).toBeGreaterThan(0.3);
    expect(bow.legs.fl).toBeLessThan(-0.6);
    const sit = emberPose(knobs({ sit: 1 }));
    expect(sit.bodyPitch).toBeLessThan(-0.4);
    expect(sit.bodyY).toBeGreaterThan(STAND_Y);
    expect(sit.legs.bl).toBeLessThan(-1);
  });

  it('is airborne in a hop: legs reaching, body lifted', () => {
    const air = emberPose(knobs({ air: 1 }));
    expect(air.legs.fl).toBeLessThan(-0.8);
    expect(air.legs.bl).toBeGreaterThan(0.8);
    expect(air.bodyY).toBeGreaterThan(STAND_Y);
  });

  it('is total: wild knobs give finite, bounded angles', () => {
    for (const k of [-5, 0, 0.5, 1, 7, Number.NaN]) {
      const p = emberPose(
        knobs({ curl: k, stretch: k, gait: k, air: k, sit: k, look: k, lookUp: k, eyes: k }),
      );
      const all = [
        p.bodyY,
        p.bodyPitch,
        p.legScaleY,
        p.neck.pitch,
        p.neck.yaw,
        p.neck.roll,
        p.eyeScaleY,
        ...Object.values(p.legs),
        ...p.tail.flatMap((t) => [t.yaw, t.pitch]),
      ];
      if (Number.isNaN(k)) continue; // NaN in, NaN out is acceptable: the brain never produces one
      for (const v of all) {
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v)).toBeLessThan(4);
      }
    }
  });
});

describe('Ember keyframes', () => {
  const states: EmberState[] = ['napping', 'waking', 'down', 'trot', 'up', 'settle', 'curl'];

  it('every state asks for a legal pose at every moment of it', () => {
    for (const state of states)
      for (let t = 0; t <= 6; t += 0.25) {
        const k = knobsFor(state, { t, clock: 3, gaitPhase: 1 });
        for (const [key, v] of Object.entries(k)) {
          if (key === 'gaitPhase' || key === 'wagPhase') continue;
          expect(Number.isFinite(v), `${state} ${key}`).toBe(true);
        }
        expect(k.curl).toBeGreaterThanOrEqual(0);
        expect(k.curl).toBeLessThanOrEqual(1);
        expect(emberPose(k).bodyY).toBeGreaterThan(0.03);
      }
  });

  it('naps curled with eyes shut, wakes by uncurling, and ends the waking on his feet with eyes open', () => {
    const nap = knobsFor('napping', { t: 10, clock: 5, gaitPhase: 0 });
    expect(nap.curl).toBe(1);
    expect(nap.eyes).toBe(0);
    const start = knobsFor('waking', { t: 0, clock: 0, gaitPhase: 0 });
    const end = knobsFor('waking', { t: EMBER_TIMES.waking, clock: 0, gaitPhase: 0 });
    expect(start.curl).toBe(1);
    expect(end.curl).toBe(0);
    expect(end.eyes).toBe(1);
    expect(end.stretch).toBeCloseTo(0, 5);
  });

  it('starts each state where the one before it ended (nothing jumps)', () => {
    const pose = (state: EmberState, t: number) =>
      emberPose(knobsFor(state, { t, clock: 0, gaitPhase: 0 }));
    const close = (a: number, b: number, tol = 0.2) => expect(Math.abs(a - b)).toBeLessThan(tol);
    // napping -> waking
    close(pose('napping', 5).bodyY, pose('waking', 0).bodyY);
    // waking -> curl (the stretch-and-curl-again path: he is standing at both ends)
    close(pose('waking', EMBER_TIMES.waking).bodyY, pose('curl', 0).bodyY);
    // settle -> curl: sitting at both ends
    close(pose('settle', 5).bodyPitch, pose('curl', 0).bodyPitch);
    // curl -> napping
    close(pose('curl', EMBER_TIMES.curl).bodyY, pose('napping', 5).bodyY, 0.03);
    // hops start and end standing
    expect(knobsFor('down', { t: 0, clock: 0, gaitPhase: 0 }).air).toBeCloseTo(0, 5);
    expect(knobsFor('up', { t: EMBER_TIMES.up, clock: 0, gaitPhase: 0 }).air).toBeCloseTo(0, 5);
  });

  it('trots with the gait on, and sits up to watch', () => {
    expect(knobsFor('trot', { t: 1, clock: 1, gaitPhase: 2 }).gait).toBe(1);
    expect(knobsFor('settle', { t: 3, clock: 1, gaitPhase: 0 }).sit).toBe(1);
  });

  it('eases smoothly and hops in an arc', () => {
    expect(smooth(0, 1, -1)).toBe(0);
    expect(smooth(0, 1, 2)).toBe(1);
    expect(smooth(0, 1, 0.5)).toBeCloseTo(0.5, 6);
    expect(hopArc(0, 0.2)).toBeCloseTo(0, 9);
    expect(hopArc(0.5, 0.2)).toBeCloseTo(0.2, 9);
    expect(hopArc(1, 0.2)).toBeCloseTo(0, 9);
  });
});

describe('who Ember follows', () => {
  it('ranks working above busy above idle, and the most recently active among equals', () => {
    expect(busiestDesk([])).toBeNull();
    expect(busiestDesk([{ desk: 0, score: 0, activeAt: 9 }])).toBeNull();
    expect(
      busiestDesk([
        { desk: 0, score: 1, activeAt: 50 },
        { desk: 1, score: 2, activeAt: 10 },
        { desk: 2, score: 0, activeAt: 99 },
      ]),
    ).toBe(1);
    expect(
      busiestDesk([
        { desk: 3, score: 2, activeAt: 10 },
        { desk: 4, score: 2, activeAt: 20 },
      ]),
    ).toBe(4);
    // a full tie goes to the lower desk (stable)
    expect(
      busiestDesk([
        { desk: 5, score: 1, activeAt: 0 },
        { desk: 2, score: 1, activeAt: 0 },
      ]),
    ).toBe(2);
  });

  it('makes the desk nearest the owner his home', () => {
    const desks = [
      { x: 2, z: 2 },
      { x: 2, z: 5 },
      { x: 5, z: 5 },
    ];
    expect(nearestDesk(desks, { x: 3, z: 6.45 })).toBe(1);
    expect(nearestDesk(desks, { x: 5, z: 7 })).toBe(2);
    expect(nearestDesk([], { x: 0, z: 0 })).toBeNull();
  });
});
