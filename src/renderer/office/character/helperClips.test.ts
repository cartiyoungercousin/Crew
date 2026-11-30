import { Euler } from 'three';
import { describe, expect, it } from 'vitest';
import { CLIPS } from './clips';
import { HELPER_CLIPS, TABLET_STATES } from './helperClips';
import { POSE_BONES, Pose } from './pose';

const params = { seated: false, sitDrop: 0, walkPhase: 0 };
const WORKING = ['idle', 'editing', 'reading', 'thinking', 'running', 'web'] as const;

const times = Array.from({ length: 60 }, (_, i) => i * 0.37);

describe('helper clips (a standing helper at its spot)', () => {
  it('replaces the working states and keeps every other clip of the shared table', () => {
    for (const id of Object.keys(CLIPS)) expect(HELPER_CLIPS[id], id).toBeTypeOf('function');
    for (const id of WORKING) expect(HELPER_CLIPS[id], id).not.toBe(CLIPS[id]);
    // the walk, the run and the reactions are the shared ones
    expect(HELPER_CLIPS.walk).toBe(CLIPS.walk);
    expect(HELPER_CLIPS.run).toBe(CLIPS.run);
    expect(HELPER_CLIPS.error).toBe(CLIPS.error);
  });

  it('holds the tablet exactly in the states it has its own clip for', () => {
    expect([...TABLET_STATES].sort()).toEqual([...WORKING].sort());
    expect(TABLET_STATES.has('error')).toBe(false);
    expect(TABLET_STATES.has('needs_approval')).toBe(false);
  });

  it('never writes a bad number, whatever the time', () => {
    const pose = new Pose();
    for (const id of WORKING) {
      for (const t of times) {
        pose.reset();
        HELPER_CLIPS[id]!(pose, t, params);
        for (const q of pose.q)
          expect(
            [q.x, q.y, q.z, q.w].every((v) => Number.isFinite(v)),
            `${id} ${t}`,
          ).toBe(true);
        expect(Number.isFinite(pose.hips.y)).toBe(true);
      }
    }
  });

  it('keeps the head up and the body upright: the camera looks down, so a bowed head shows only hair', () => {
    const pose = new Pose();
    const euler = new Euler();
    for (const id of WORKING) {
      for (const t of times) {
        pose.reset();
        HELPER_CLIPS[id]!(pose, t, params);
        // x is the pitch: positive bows the head forward
        expect(euler.setFromQuaternion(pose.get('head'), 'XYZ').x, `${id} head ${t}`).toBeLessThan(
          0,
        );
        expect(
          euler.setFromQuaternion(pose.get('spine'), 'XYZ').x,
          `${id} spine ${t}`,
        ).toBeLessThan(0.02);
        expect(
          euler.setFromQuaternion(pose.get('chest'), 'XYZ').x,
          `${id} chest ${t}`,
        ).toBeLessThan(0.02);
      }
    }
  });

  it('holds the work tablet with both arms in every working state (the hands come in front of the chest)', () => {
    const pose = new Pose();
    const rest = new Pose().reset();
    for (const id of WORKING) {
      pose.reset();
      HELPER_CLIPS[id]!(pose, 1.3, params);
      for (const bone of [
        'leftUpperArm',
        'rightUpperArm',
        'leftLowerArm',
        'rightLowerArm',
      ] as const)
        expect(pose.get(bone).angleTo(rest.get(bone)), `${id} ${bone}`).toBeGreaterThan(0.3);
      // the same hold on both sides (mirror images), so the tablet is level
      const l = pose.get('leftUpperArm');
      const r = pose.get('rightUpperArm');
      expect(Math.abs(l.w - r.w)).toBeLessThan(1e-6);
    }
    expect(POSE_BONES.length).toBeGreaterThan(10);
  });

  it('is deterministic: the same time gives the same pose', () => {
    const a = new Pose();
    const b = new Pose();
    for (const id of WORKING) {
      HELPER_CLIPS[id]!(a.reset(), 2.2, params);
      HELPER_CLIPS[id]!(b.reset(), 2.2, params);
      for (let i = 0; i < a.q.length; i++) expect(a.q[i]!.equals(b.q[i]!)).toBe(true);
    }
  });
});
