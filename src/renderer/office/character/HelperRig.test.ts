import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AnimationPlayer } from './animationPlayer';
import { HELPER_CLIPS } from './helperClips';
import { HELPER_RIG_HEIGHT, HelperRig, helperLook, helperSeed } from './HelperRig';
import { POSE_BONES } from './pose';

const ACCENTS = [
  '#f28b82',
  '#74b9e8',
  '#7cc9a2',
  '#f6b26b',
  '#c19be0',
  '#e8c547',
  '#ee8fb8',
  '#6fa582',
];

describe('HelperRig (the code-built helper)', () => {
  it('has every humanoid bone the clips use, named like VRM bones', () => {
    const rig = new HelperRig({ accent: '#4f8cff' });
    for (const bone of POSE_BONES) expect(rig.getBone(bone), bone).not.toBeNull();
    expect(rig.height).toBeCloseTo(HELPER_RIG_HEIGHT);
    expect(rig.flipXZ).toBe(false);
    rig.dispose();
  });

  it('scales to the helper size', () => {
    const rig = new HelperRig({ accent: '#4f8cff', size: 0.86 });
    expect(rig.scale).toBe(0.86);
    expect(rig.height).toBeCloseTo(HELPER_RIG_HEIGHT * 0.86);
    rig.root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(rig.root);
    // it stands on the floor under its origin
    expect(box.min.y).toBeGreaterThan(-0.06);
    expect(box.min.y).toBeLessThan(0.02);
    expect(box.max.y).toBeGreaterThan(rig.height * 0.95);
    expect(box.max.y).toBeLessThan(rig.height * 1.15);
    rig.dispose();
  });

  it('is a big-headed little person: the head is about two-fifths of the height', () => {
    const rig = new HelperRig({ accent: '#7cc9a2' });
    rig.root.updateMatrixWorld(true);
    const head = rig.getBone('head')!.getWorldPosition(new Vector3());
    // the head joint is under the head sphere (radius 0.2), so the head is 0.37 of the height or so
    const headHeight = rig.height - head.y;
    expect(headHeight / rig.height).toBeGreaterThan(0.33);
    expect(headHeight / rig.height).toBeLessThan(0.46);
    rig.dispose();
  });

  it('keeps the hands where the forearms end: a mitten starts inside the wrist, so no gap opens', () => {
    const rig = new HelperRig({ accent: '#74b9e8' });
    rig.root.updateMatrixWorld(true);
    for (const side of ['left', 'right'] as const) {
      const wrist = rig.getBone(`${side}Hand`)!;
      const wristAt = wrist.getWorldPosition(new Vector3());
      const mitten = wrist.children.find((c) => (c as Mesh).isMesh) as Mesh;
      const box = new Box3().setFromObject(mitten);
      // the wrist joint is inside the mitten's box (or touching it): the hand is attached
      expect(box.distanceToPoint(wristAt)).toBeLessThan(0.03);
    }
    rig.dispose();
  });

  it('plays every helper clip and the walk on it without a bad number', () => {
    const rig = new HelperRig({ accent: '#c19be0', size: 0.86 });
    const player = new AnimationPlayer(rig, () => 0.5, HELPER_CLIPS);
    for (const id of ['idle', 'editing', 'reading', 'thinking', 'running', 'web', 'walk', 'run']) {
      player.play(id);
      for (let i = 0; i < 20; i++) player.update(1 / 30);
    }
    rig.root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(rig.root);
    expect(Number.isFinite(box.max.y) && Number.isFinite(box.min.y)).toBe(true);
    rig.dispose();
  });

  it('blinks without throwing', () => {
    const rig = new HelperRig({ accent: '#ffffff' });
    expect(() => {
      rig.setBlink(1);
      rig.setBlink(0);
    }).not.toThrow();
    rig.dispose();
  });
});

describe('helperLook', () => {
  it('is the same every time for the same accent', () => {
    for (const accent of ACCENTS) expect(helperLook(accent)).toEqual(helperLook(accent));
    expect(helperSeed('#ff0000')).toBe(helperSeed('#ff0000'));
  });

  it('varies between agents: two helpers of two agents are two different people', () => {
    const looks = ACCENTS.map((a) => helperLook(a));
    expect(new Set(looks.map((l) => l.skin)).size).toBeGreaterThan(2);
    expect(new Set(looks.map((l) => l.hair)).size).toBeGreaterThan(3);
    expect(new Set(looks.map((l) => l.style)).size).toBeGreaterThan(1);
  });

  it('never dresses a helper in its own shirt colour: skin and hair stand out from the shirt and each other', () => {
    for (const accent of [...ACCENTS, '#d79d6f', '#c9954a', '#4a3426', '#f6d3b3']) {
      const look = helperLook(accent);
      expect(look.skin.toLowerCase(), accent).not.toBe(accent.toLowerCase());
      expect(look.hair, accent).not.toBe(look.skin);
    }
  });
});
