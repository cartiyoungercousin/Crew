import { Group, Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { LoungeKind } from '../scene/deskLayout';
import type { CharacterRig } from './CharacterRig';
import { LoungeSitter, SEAT_SHAPES, restWeight, seatedYaw } from './loungeFit';
import { measureRig } from './rigMetrics';

// The fit on the lounge's furniture, on bodies of the cast's proportions

const KINDS = Object.keys(SEAT_SHAPES) as LoungeKind[];

function body(height: number, legs = 0.44): CharacterRig {
  const root = new Object3D();
  const bones = new Map<string, Object3D>();
  const add = (name: string, parent: Object3D, x: number, y: number, z = 0): Object3D => {
    const o = new Object3D();
    o.position.set(x * height, y * height, z * height);
    parent.add(o);
    bones.set(name, o);
    return o;
  };
  const hips = add('hips', root, 0, legs + 0.05 + 0.02);
  const chest = add('chest', hips, 0, 0.15);
  add('head', chest, 0, 0.18);
  for (const [side, s] of [
    ['left', 1],
    ['right', -1],
  ] as const) {
    const thigh = add(`${side}UpperLeg`, hips, 0.05 * s, -0.02);
    const shin = add(`${side}LowerLeg`, thigh, 0, -legs * 0.5);
    add(`${side}Foot`, shin, 0, -legs * 0.5);
    const arm = add(`${side}UpperArm`, chest, 0.1 * s, 0.12);
    const fore = add(`${side}LowerArm`, arm, 0.02 * s, -0.16);
    add(`${side}Hand`, fore, 0, -0.14, 0.02);
  }
  return {
    root,
    height,
    scale: 1,
    flipXZ: false,
    getBone: (name: string) => bones.get(name) ?? null,
    setBlink: () => {},
    update: () => {},
    dispose: () => {},
  } as unknown as CharacterRig;
}

// Sits `rig` on a seat at the origin facing `yaw`, the way the actor does it.
function sit(rig: CharacterRig, kind: LoungeKind, yaw: number) {
  const shape = SEAT_SHAPES[kind];
  const metrics = measureRig(rig);
  const sitter = new LoungeSitter(rig, metrics);
  const at = sitter.offset(shape);
  const group = new Group();
  group.add(rig.root);
  group.position.set(Math.sin(yaw) * at.forward, at.up, Math.cos(yaw) * at.forward);
  group.rotation.y = yaw;
  // the clip's own sitting: hips down, thighs forward, shins hanging
  rig.getBone('hips')!.position.y -= metrics.sitDrop;
  for (const side of ['left', 'right'] as const) {
    rig.getBone(`${side}UpperLeg`)!.rotation.x = -1.5;
    rig.getBone(`${side}LowerLeg`)!.rotation.x = 1.5;
  }
  group.updateMatrixWorld(true);
  sitter.placeLegs(shape, { x: 0, z: 0, yaw }, 1);
  for (let i = 0; i < 60; i++) sitter.restHands(1 / 30, yaw, 1);
  const p = (name: Parameters<CharacterRig['getBone']>[0]) => {
    const v = rig.getBone(name)!.getWorldPosition(new Vector3());
    // along the way the seat faces, and to the sitter's left
    return {
      y: v.y,
      f: v.x * Math.sin(yaw) + v.z * Math.cos(yaw),
      s: v.x * Math.cos(yaw) - v.z * Math.sin(yaw),
    };
  };
  return { shape, p, sitter };
}

describe('sitting on the lounge furniture', () => {
  for (const kind of KINDS) {
    for (const height of [1.37, 1.44, 1.52]) {
      for (const yaw of [0, Math.PI / 4, Math.PI / 2]) {
        it(`${kind}, ${height} tall, facing ${yaw.toFixed(2)}: on the cushion, knees past its edge, feet down, hands on the lap`, () => {
          const { shape, p } = sit(body(height), kind, yaw);
          const hips = p('leftUpperLeg');
          expect(hips.y).toBeGreaterThan(shape.top - shape.sink);
          expect(hips.y).toBeLessThan(shape.top + 0.1);
          expect(hips.f).toBeLessThan(shape.front);
          for (const side of ['left', 'right'] as const) {
            const knee = p(`${side}LowerLeg`);
            const foot = p(`${side}Foot`);
            expect(knee.f, 'the knee clears the edge').toBeGreaterThan(shape.front);
            expect(knee.y).toBeGreaterThan(shape.top - 0.12);
            expect(foot.f, 'the shin is outside the seat').toBeGreaterThan(shape.front);
            expect(foot.y).toBeGreaterThan(shape.footrest);
            expect(foot.y).toBeLessThan(shape.footrest + 0.14);
            const hand = p(`${side}Hand`);
            expect(hand.y, 'the hand lies on the thigh').toBeGreaterThan(Math.min(hips.y, knee.y));
            expect(hand.y).toBeLessThan(Math.max(hips.y, knee.y) + 0.14);
            expect(hand.f).toBeGreaterThan(hips.f);
            expect(hand.f).toBeLessThan(knee.f + 0.03);
            expect(Math.abs(hand.s), 'not out to the side').toBeLessThan(0.16);
          }
        });
      }
    }
    it(`${kind}: a buddy with stubby legs sits on top, its feet over the edge`, () => {
      const rig = body(1.05, 0.16);
      const { shape, p, sitter } = sit(rig, kind, 0);
      expect(sitter.canReachFloor).toBe(false);
      expect(p('hips').y).toBeGreaterThan(shape.top);
      expect(p('hips').y).toBeLessThan(shape.top + 0.12);
      expect(p('leftFoot').y).toBeGreaterThan(0);
    });
  }

  it('turns toward the camera only a little: the legs belong to the seat', () => {
    expect(seatedYaw(Math.PI / 4, 0)).toBeLessThan(0.4);
    expect(seatedYaw(Math.PI / 4, 0)).toBeGreaterThan(0.2);
    expect(seatedYaw(Math.PI / 4, Math.PI / 4)).toBeCloseTo(Math.PI / 4);
    expect(seatedYaw(-3, 3)).toBeCloseTo(3 + Math.atan2(Math.sin(-6), Math.cos(-6)));
  });

  it('lays low hands down and leaves a raised one to its clip', () => {
    expect(restWeight(0.5, 0.45, 0.9)).toBe(1);
    expect(restWeight(0.64, 0.45, 0.9)).toBe(1);
    expect(restWeight(0.95, 0.45, 0.9)).toBe(0);
  });
});
