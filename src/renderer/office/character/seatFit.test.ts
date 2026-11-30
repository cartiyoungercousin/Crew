import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DESK_SIZE, DESK_TOP_Y, DESK_TEMPLATE_CENTER, layoutOffice } from '../scene/deskLayout';
import { CHARACTER_SCALE } from '../scene/layout';
import { REACH_GOALS, SEAT_LEG_WORLD_YAW, SEAT_PULL_BACK, seatedLegYaw } from './seatFit';
import { HEAD_BONE_FRACTION, STANDARD_CHARACTER_HEIGHT } from './scale';
import { TYPING_HIPS_FORWARD } from './clips';
import { bonePositions } from './vrmFile.testutil';
import { SPOT } from '../scene/furniture';

// The seated fit, checked against the real six models

const root = resolve(import.meta.dirname, '../../../../assets/characters');
const IDS = ['shino', 'fumiriya', 'victoria', 'vivi', 'shibu', 'vita'];

const SEATED_FLEX = 1.5;

const REACH_SLACK = { type: 0.04, read: 0.075, runCommand: 0.075, note: 0.075 } as const;

const layout = layoutOffice(1);
const slot = layout.slots[0]!;
/** How far in front of the seat (along its facing) the desk's chair-side face is */
const DESK_FACE = slot.center.x - slot.seat.x - DESK_SIZE.w / 2;

interface Fit {
  scale: number;
  thigh: number;
  shin: number;
  upperArm: number;
  foreArm: number;
  height: number;
  hipsStanding: number;
  shoulderAboveHips: number;
  shoulderHalfWidth: number;
}

function fitOf(id: string): Fit {
  const b = bonePositions(`${root}/${id}/${id}.vrm`);
  const headY = b.head!.y;
  const scale = (STANDARD_CHARACTER_HEIGHT * HEAD_BONE_FRACTION) / headY;
  const len = (a: string, c: string) => b[a]!.distanceTo(b[c]!) * scale;
  return {
    scale,
    thigh: len('leftUpperLeg', 'leftLowerLeg'),
    shin: len('leftLowerLeg', 'leftFoot'),
    upperArm: len('leftUpperArm', 'leftLowerArm'),
    foreArm: len('leftLowerArm', 'leftHand'),
    height: STANDARD_CHARACTER_HEIGHT,
    hipsStanding: b.hips!.y * scale,
    shoulderAboveHips: (b.leftUpperArm!.y - b.hips!.y) * scale,
    shoulderHalfWidth: Math.abs(b.leftUpperArm!.x - b.rightUpperArm!.x) * scale * 0.5,
  };
}

describe('the desk and the seat (the numbers this fit is built on)', () => {
  it('the desk is a 0.9 deep closed box whose chair-side face is 0.2 in front of the seat', () => {
    expect(slot.center.x - slot.seat.x).toBeCloseTo(0.65);
    expect(DESK_SIZE.w).toBeCloseTo(0.9);
    expect(DESK_FACE).toBeCloseTo(0.2, 5);
    expect(DESK_TOP_Y).toBeCloseTo(0.6);
  });

  it('CHARACTER_SCALE is the one number: the standard height follows it', () => {
    expect(STANDARD_CHARACTER_HEIGHT).toBeCloseTo(1.25 * CHARACTER_SCALE);
  });

  it('the chair, pulled back, still leaves a lane a person can walk through along the wall', () => {
    const chairHalf = 0.26;
    const lane = slot.seat.x - SEAT_PULL_BACK - chairHalf;
    expect(lane).toBeGreaterThanOrEqual(1.1);
  });

  it('the legs turn off the desk only as much as needed: none while facing the camera side', () => {
    expect(seatedLegYaw(Math.PI / 4)).toBeCloseTo(Math.PI / 4 - SEAT_LEG_WORLD_YAW);
    expect(seatedLegYaw(0.3)).toBe(0);
    expect(seatedLegYaw(Math.PI / 2)).toBeCloseTo(Math.PI / 2 - SEAT_LEG_WORLD_YAW);
    // the torso never has to twist more than ~60 degrees against the hips
    expect(seatedLegYaw(Math.PI / 2)).toBeLessThan(1.1);
  });
});

for (const id of IDS) {
  describe(`${id} seated`, () => {
    const fit = fitOf(id);

    it('feet reach the floor: the seated shin ends where the standing one does (chair height follows)', () => {
      // flex 1.5 / knee 1.5: thigh points 1.5 rad forward of down, the shin hangs vertical
      const ankleAbove = fit.shin; // knee height above the ankle
      const hipsSeated = fit.hipsStanding - fit.thigh * (1 - Math.cos(SEATED_FLEX));
      const kneeY = hipsSeated - fit.thigh * Math.cos(SEATED_FLEX);
      const ankleY = kneeY - ankleAbove;
      const standingAnkle = fit.hipsStanding - fit.thigh - fit.shin;
      expect(ankleY).toBeCloseTo(standingAnkle, 2);
    });

    it('thighs stay out of the solid desk, typing: knees end before its chair-side face', () => {
      const legYaw = Math.min(Math.PI / 2, SEAT_LEG_WORLD_YAW);
      const hipsAlong = -SEAT_PULL_BACK + TYPING_HIPS_FORWARD;
      const kneeAlong = hipsAlong + fit.thigh * Math.sin(SEATED_FLEX) * Math.sin(legYaw);
      const kneeRadius = 0.045 * fit.height;
      expect(kneeAlong + kneeRadius, `knee at ${kneeAlong.toFixed(3)}`).toBeLessThanOrEqual(
        DESK_FACE - 0.01,
      );
    });

    it('thighs stay out of the desk facing the camera (idle) too', () => {
      const legYaw = Math.min(Math.PI / 4, SEAT_LEG_WORLD_YAW);
      const kneeAlong = -SEAT_PULL_BACK + fit.thigh * Math.sin(SEATED_FLEX) * Math.sin(legYaw);
      expect(kneeAlong + 0.045 * fit.height).toBeLessThanOrEqual(DESK_FACE - 0.01);
    });

    it('every hand goal (keys, papers, button) is within an arm of the shoulder (plus a little give)', () => {
      const armLength = fit.upperArm + fit.foreArm;
      const k = fit.height / 1.625;
      const hipsAlong = -SEAT_PULL_BACK + TYPING_HIPS_FORWARD;
      const sitDrop = fit.thigh * (1 - Math.cos(SEATED_FLEX));
      // the typing lean (spine 0.08 + chest 0.22 rad) swings the shoulders forward and down a
      // little
      const lean = 0.3;
      const shoulderY = fit.hipsStanding - sitDrop + fit.shoulderAboveHips * Math.cos(lean);
      const shoulderAlong = hipsAlong + fit.shoulderAboveHips * Math.sin(lean);
      // Where each prop is in the seat's frame: f = in front of the seat, s = to the character's
      // left
      const seat = DESK_TEMPLATE_CENTER.x + 0.65; // the chair, in the desk template frame
      const anchors = {
        keyboard: { f: seat - SPOT.keyboard.x, s: 0, y: DESK_TOP_Y + 0.016 },
        papers: { f: seat - SPOT.papers.x, s: 0.32, y: DESK_TOP_Y },
        button: { f: seat - SPOT.papers.x, s: 0.32, y: DESK_TOP_Y + 0.035 },
      };
      for (const [state, spec] of Object.entries(REACH_GOALS)) {
        for (const [side, goal] of Object.entries(spec)) {
          const a = anchors[goal.anchor];
          const target = {
            f: a.f + goal.forward * k,
            s: a.s + goal.lateral * k,
            y: a.y + goal.lift * k,
          };
          const shoulderS = (side === 'left' ? 1 : -1) * fit.shoulderHalfWidth;
          const reach = Math.hypot(
            target.f - shoulderAlong,
            target.s - shoulderS,
            target.y - shoulderY,
          );
          expect(
            reach,
            `${state} ${side}: ${reach.toFixed(3)} of ${armLength.toFixed(3)}`,
          ).toBeLessThanOrEqual(armLength + REACH_SLACK[state as keyof typeof REACH_SLACK]);
        }
      }
    });
  });
}
