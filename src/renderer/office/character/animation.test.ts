import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { VISUAL_STATES } from '@shared/agent';
import { AnimationPlayer } from './animationPlayer';
import { BlinkController } from './blink';
import { CLIPS, buttonPress, pageFlipAmount } from './clips';
import { Pose, POSE_BONES } from './pose';
import { PlaceholderRig } from './PlaceholderRig';
import { measureRig } from './rigMetrics';

describe('PlaceholderRig', () => {
  it('has every humanoid bone the clips use, named like VRM bones', () => {
    const rig = new PlaceholderRig({ accent: '#4f8cff' });
    for (const bone of POSE_BONES) expect(rig.getBone(bone), bone).not.toBeNull();
    expect(rig.getBone('leftToes')).toBeNull();
    expect(rig.height).toBeGreaterThan(1);
  });

  it('scales for subagent minis', () => {
    const mini = new PlaceholderRig({ accent: '#4f8cff', size: 0.5, helper: true });
    expect(mini.scale).toBe(0.5);
    expect(mini.height).toBeCloseTo(0.625);
  });

  it('blinks without throwing', () => {
    const rig = new PlaceholderRig({ accent: '#ffffff' });
    expect(() => {
      rig.setBlink(1);
      rig.setBlink(0);
    }).not.toThrow();
  });
});

describe('rig metrics', () => {
  it('measures a sensible sit drop and seat height', () => {
    const rig = new PlaceholderRig({ accent: '#ffffff' });
    const m = measureRig(rig);
    expect(m.hipsY).toBeCloseTo(0.5);
    // the seated thigh is a hair below horizontal, so the hips drop a little less than a thigh
    // length.
    expect(m.sitDrop).toBeCloseTo(0.23 * (1 - Math.cos(1.5)), 4);
    expect(m.seatY).toBeGreaterThan(0.1);
    expect(m.seatY).toBeLessThan(m.hipsY - m.sitDrop); // under the seated hips, so under the thighs
  });

  it('puts the feet on the floor when seated (no sinking, no hovering)', () => {
    const rig = new PlaceholderRig({ accent: '#ffffff' });
    const player = new AnimationPlayer(rig, () => 0.5);
    const foot = (): number => {
      rig.root.updateMatrixWorld(true);
      return rig.getBone('leftFoot')!.getWorldPosition(new Vector3()).y;
    };
    player.params.seated = false;
    player.play('idle');
    player.update(0.016);
    const standing = foot();
    player.params.seated = true;
    player.params.sitDrop = measureRig(rig).sitDrop;
    player.play('thinking');
    for (let i = 0; i < 60; i++) player.update(0.016);
    expect(foot()).toBeCloseTo(standing, 2);
  });
});

describe('clips', () => {
  const params = { seated: true, sitDrop: 0.23, walkPhase: 1 };

  it('produce finite, unit-length rotations for every state and time', () => {
    for (const id of [...VISUAL_STATES, 'walk'] as const) {
      for (const t of [0, 0.37, 1.1, 2.9, 8.3]) {
        const pose = new Pose();
        CLIPS[id](pose, t, params);
        for (const q of pose.q) {
          expect(Number.isFinite(q.x + q.y + q.z + q.w), `${id}@${t}`).toBe(true);
          expect(q.length()).toBeCloseTo(1, 5);
        }
        expect(Number.isFinite(pose.hips.y)).toBe(true);
      }
    }
  });

  it('lower the hips when seated and not when standing', () => {
    const seated = new Pose();
    CLIPS.idle(seated, 0, { ...params, seated: true });
    const standing = new Pose();
    CLIPS.idle(standing, 0, { ...params, seated: false });
    expect(seated.hips.y).toBeLessThan(-0.2);
    expect(standing.hips.y).toBe(0);
  });

  it('share their timing with the props', () => {
    expect(buttonPress(0)).toBe(0);
    expect(buttonPress(0.8)).toBeGreaterThan(0.9);
    expect(pageFlipAmount(0)).toBe(0);
    expect(pageFlipAmount(1.4)).toBeGreaterThan(0.9);
  });
});

describe('AnimationPlayer', () => {
  it('writes bone rotations and cross-fades between clips', () => {
    const rig = new PlaceholderRig({ accent: '#ffffff' });
    const player = new AnimationPlayer(rig, () => 0.5);
    player.params.sitDrop = 0.23;
    player.params.seated = true;
    player.play('idle');
    player.update(0.016);
    const arm = rig.getBone('rightUpperArm')!;
    const before = arm.quaternion.clone();
    player.play('needs_approval');
    player.update(0.016);
    // Right after the switch the arm is still close to where it was..
    expect(arm.quaternion.angleTo(before)).toBeLessThan(0.3);
    for (let i = 0; i < 40; i++) player.update(0.016);
    // ...and 0.6s later it has moved to the raised-hand pose
    expect(arm.quaternion.angleTo(before)).toBeGreaterThan(1);
    expect(player.current).toBe('needs_approval');
  });

  it('lowers the hips when seated', () => {
    const rig = new PlaceholderRig({ accent: '#ffffff' });
    const player = new AnimationPlayer(rig, () => 0.5);
    player.params.sitDrop = 0.23;
    player.params.seated = true;
    player.play('thinking');
    player.update(0.016);
    expect(rig.getBone('hips')!.position.y).toBeLessThan(0.5 - 0.2);
  });

  it('flips X and Z for VRM 0.x style rigs', () => {
    const a = new PlaceholderRig({ accent: '#ffffff' });
    const b = new PlaceholderRig({ accent: '#ffffff' });
    Object.defineProperty(b, 'flipXZ', { value: true });
    const pa = new AnimationPlayer(a, () => 0.5);
    const pb = new AnimationPlayer(b, () => 0.5);
    pa.params.seated = pb.params.seated = false;
    pa.play('needs_approval');
    pb.play('needs_approval');
    pa.update(0.016);
    pb.update(0.016);
    const qa = a.getBone('rightUpperArm')!.quaternion;
    const qb = b.getBone('rightUpperArm')!.quaternion;
    expect(qb.x).toBeCloseTo(-qa.x, 4);
    expect(qb.z).toBeCloseTo(-qa.z, 4);
    expect(qb.y).toBeCloseTo(qa.y, 4);
  });
});

describe('BlinkController', () => {
  it('blinks every 2-6 seconds for about 140ms', () => {
    const blink = new BlinkController(() => 0); // always the shortest interval: 2s
    for (let t = 0; t < 1.9; t += 0.01) expect(blink.update(0.01)).toBe(0);
    let max = 0;
    let blinkFrames = 0;
    for (let t = 0; t < 0.5; t += 0.01) {
      const v = blink.update(0.01);
      max = Math.max(max, v);
      if (v > 0) blinkFrames++;
    }
    expect(max).toBeGreaterThan(0.8);
    expect(blinkFrames).toBeGreaterThan(8);
    expect(blinkFrames).toBeLessThan(20);
  });

  it('waits longer with a larger random draw', () => {
    const blink = new BlinkController(() => 1);
    for (let t = 0; t < 5.9; t += 0.1) expect(blink.update(0.1)).toBe(0);
  });
});
