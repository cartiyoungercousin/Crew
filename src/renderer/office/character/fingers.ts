import { Euler, Quaternion, Vector3, type Object3D } from 'three';
import type { HandShape } from './pose';

const FINGERS = ['Index', 'Middle', 'Ring', 'Little'] as const;
const FINGER_JOINTS = [
  ['Proximal', 1.15],
  ['Intermediate', 1.35],
  ['Distal', 0.85],
] as const;
const FINGER_SCALE: Record<(typeof FINGERS)[number], number> = {
  Index: 0.85,
  Middle: 1,
  Ring: 1.05,
  Little: 1.12,
};

const AXIS_Z = new Vector3(0, 0, 1);
const _q = new Quaternion();
const _e = new Euler();

export class FingerRig {
  private readonly bones: {
    left: Object3D[][];
    right: Object3D[][];
    thumb: { left: Object3D[]; right: Object3D[] };
  };
  readonly present: boolean;

  constructor(
    bone: (name: string) => Object3D | null,
    private readonly flipXZ = false,
  ) {
    const collect = (side: 'left' | 'right'): Object3D[][] =>
      FINGERS.map((finger) =>
        FINGER_JOINTS.map(([joint]) => bone(`${side}${finger}${joint}`)).filter(
          (b): b is Object3D => b !== null,
        ),
      );
    const thumb = (side: 'left' | 'right'): Object3D[] =>
      ['Metacarpal', 'Proximal', 'Distal']
        .map((j) => bone(`${side}Thumb${j}`))
        .filter((b): b is Object3D => b !== null);
    this.bones = {
      left: collect('left'),
      right: collect('right'),
      thumb: { left: thumb('left'), right: thumb('right') },
    };
    this.present = this.bones.left.some((f) => f.length > 0);
  }

  set(left: HandShape, right: HandShape): void {
    if (!this.present) return;
    this.poseHand('left', left);
    this.poseHand('right', right);
  }

  private poseHand(side: 'left' | 'right', shape: HandShape): void {
    // Curling about Z: a left finger (pointing +X) tips down for a negative angle, a right one for
    // a positive
    const s = side === 'left' ? -1 : 1;
    const sx = this.flipXZ ? -1 : 1;
    const fingers = this.bones[side];
    for (let f = 0; f < FINGERS.length; f++) {
      const joints = fingers[f];
      if (!joints) continue;
      const k = FINGER_SCALE[FINGERS[f]!];
      for (let j = 0; j < joints.length; j++) {
        const angle = FINGER_JOINTS[j]![1] * shape.curl * k;
        _q.setFromAxisAngle(AXIS_Z, s * angle * sx);
        joints[j]!.quaternion.copy(_q);
      }
    }
    // The thumb folds across the palm: mostly about Y (toward the fingers) with a little curl.
    const thumb = this.bones.thumb[side];
    const fold = shape.thumb;
    const t = [0.45, 0.5, 0.45];
    for (let j = 0; j < thumb.length; j++) {
      _e.set(
        0,
        -s * 0.55 * fold * (t[j] ?? 0.4) * 2 * sx,
        s * 0.5 * fold * (t[j] ?? 0.4) * sx,
        'XYZ',
      );
      thumb[j]!.quaternion.setFromEuler(_e);
    }
  }
}
