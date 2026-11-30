// The default character

import {
  BoxGeometry,
  CapsuleGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  Material,
  Mesh,
  type MeshToonMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from 'three';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { addOutline, CHARACTER_OUTLINE } from '../scene/style/outline';
import { toonMaterial } from '../scene/style/toon';
import type { CharacterRig } from './CharacterRig';

export interface PlaceholderOptions {
  accent: string;
  size?: number;
  helper?: boolean;
  outline?: boolean;
}

const SKIN = 0xf3cba8;
const PANTS = 0x3c4663;
const SHOES = 0x2a2a34;
const HAIR_COLORS = [0x4a3426, 0x2b2b3a, 0x8a5a3a, 0xc9954a, 0x6d3b4f, 0x31556b];

const BASE_HEIGHT = 1.25;

function hairFor(accent: string): number {
  let h = 0;
  for (let i = 0; i < accent.length; i++) h = (h * 31 + accent.charCodeAt(i)) >>> 0;
  return HAIR_COLORS[h % HAIR_COLORS.length];
}

export class PlaceholderRig implements CharacterRig {
  readonly root = new Group();
  readonly height: number;
  readonly scale: number;
  readonly flipXZ = false;
  get boneRoot(): Group {
    return this.root;
  }

  private readonly bones = new Map<string, Object3D>();
  private readonly eyes: Mesh[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];

  constructor(options: PlaceholderOptions) {
    const size = options.size ?? 1;
    this.scale = size;
    this.height = BASE_HEIGHT * size;
    this.root.name = 'PlaceholderRig';
    this.root.scale.setScalar(size);

    const shirt = this.mat(options.accent);
    const skin = this.mat(SKIN);
    const pants = this.mat(PANTS);
    const shoes = this.mat(SHOES);
    const hair = this.mat(hairFor(options.accent));
    const dark = this.mat(0x23232e);

    const joint = (
      name: VRMHumanBoneName,
      parent: Object3D,
      x: number,
      y: number,
      z: number,
    ): Object3D => {
      const o = new Object3D();
      o.name = name;
      o.position.set(x, y, z);
      parent.add(o);
      this.bones.set(name, o);
      return o;
    };
    const mesh = (
      geo: BufferGeometry,
      m: Material,
      parent: Object3D,
      x: number,
      y: number,
      z: number,
    ): Mesh => {
      this.geometries.push(geo);
      const me = new Mesh(geo, m);
      me.position.set(x, y, z);
      parent.add(me);
      return me;
    };

    // spine chain
    const hips = joint('hips', this.root, 0, 0.5, 0);
    const spine = joint('spine', hips, 0, 0.04, 0);
    const chest = joint('chest', spine, 0, 0.13, 0);
    const neck = joint('neck', chest, 0, 0.18, 0);
    const head = joint('head', neck, 0, 0.05, 0);

    const pelvis = mesh(new SphereGeometry(0.125, 14, 10), pants, hips, 0, 0, 0);
    pelvis.scale.set(1, 0.8, 0.85);
    const belly = mesh(new CapsuleGeometry(0.11, 0.05, 4, 12), shirt, spine, 0, 0.065, 0);
    belly.scale.z = 0.85;
    const torso = mesh(new CapsuleGeometry(0.12, 0.1, 4, 12), shirt, chest, 0, 0.06, 0);
    torso.scale.z = 0.85;
    mesh(new CylinderGeometry(0.04, 0.045, 0.07, 10), skin, neck, 0, 0.0, 0);

    // Head: a big round chibi head with hair, eyes, cheeks and a smile
    mesh(new SphereGeometry(0.19, 20, 16), skin, head, 0, 0.15, 0);
    const hairCap = mesh(
      new SphereGeometry(0.205, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hair,
      head,
      0,
      0.15,
      -0.012,
    );
    hairCap.rotation.x = -0.32;
    mesh(
      new SphereGeometry(0.2, 14, 10, Math.PI, Math.PI, 0, Math.PI * 0.72),
      hair,
      head,
      0,
      0.15,
      -0.01,
    );
    const bangs = mesh(new SphereGeometry(0.075, 10, 8), hair, head, 0.07, 0.3, 0.1);
    bangs.scale.set(1.5, 0.7, 0.8);
    for (const sx of [-1, 1]) {
      const eye = mesh(new SphereGeometry(0.03, 10, 8), dark, head, sx * 0.075, 0.15, 0.172);
      eye.scale.set(1, 1.35, 0.5);
      eye.userData.noOutline = true;
      this.eyes.push(eye);
      const shine = mesh(
        new SphereGeometry(0.009, 6, 5),
        this.mat(0xffffff),
        eye,
        0.007,
        0.012,
        0.03,
      );
      shine.scale.set(1, 0.75, 1);
      shine.userData.noOutline = true;
      const cheek = mesh(
        new CircleGeometry(0.03, 12),
        this.mat(0xf29a9a),
        head,
        sx * 0.12,
        0.105,
        0.15,
      );
      cheek.rotation.y = sx * 0.6;
      cheek.userData.noOutline = true;
    }
    const mouth = mesh(
      new TorusGeometry(0.028, 0.006, 6, 12, Math.PI),
      dark,
      head,
      0,
      0.115,
      0.183,
    );
    mouth.rotation.z = Math.PI;
    mouth.userData.noOutline = true;

    if (options.helper) {
      const hat = mesh(
        new SphereGeometry(0.21, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
        this.mat(0xffc93c),
        head,
        0,
        0.17,
        0,
      );
      hat.rotation.x = -0.08;
      mesh(new BoxGeometry(0.2, 0.02, 0.13), this.mat(0xffc93c), head, 0, 0.17, 0.17);
    }

    // Arms (left = +X). Joints sit at shoulder, elbow and wrist.
    for (const [side, sx] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      const upper = joint(`${side}UpperArm` as VRMHumanBoneName, chest, sx * 0.15, 0.15, 0);
      const arm = mesh(new CapsuleGeometry(0.043, 0.11, 4, 8), shirt, upper, sx * 0.1, 0, 0);
      arm.rotation.z = Math.PI / 2;
      const lower = joint(`${side}LowerArm` as VRMHumanBoneName, upper, sx * 0.2, 0, 0);
      const fore = mesh(new CapsuleGeometry(0.036, 0.11, 4, 8), skin, lower, sx * 0.095, 0, 0);
      fore.rotation.z = Math.PI / 2;
      const hand = joint(`${side}Hand` as VRMHumanBoneName, lower, sx * 0.19, 0, 0);
      mesh(new SphereGeometry(0.047, 10, 8), skin, hand, sx * 0.02, 0, 0);

      const upperLeg = joint(`${side}UpperLeg` as VRMHumanBoneName, hips, sx * 0.07, -0.02, 0);
      mesh(new CapsuleGeometry(0.056, 0.12, 4, 8), pants, upperLeg, 0, -0.115, 0);
      const lowerLeg = joint(`${side}LowerLeg` as VRMHumanBoneName, upperLeg, 0, -0.23, 0);
      mesh(new CapsuleGeometry(0.05, 0.11, 4, 8), pants, lowerLeg, 0, -0.11, 0);
      const foot = joint(`${side}Foot` as VRMHumanBoneName, lowerLeg, 0, -0.22, 0);
      mesh(new BoxGeometry(0.1, 0.06, 0.17), shoes, foot, 0, -0.005, 0.04);
    }

    // Soft ink outline on the body (the face details stay clean)
    if (options.outline ?? true) addOutline(this.root, CHARACTER_OUTLINE);
  }

  private mat(color: number | string): MeshToonMaterial {
    const m = toonMaterial(color, { unique: true });
    this.materials.push(m);
    return m;
  }

  getBone(name: VRMHumanBoneName): Object3D | null {
    return this.bones.get(name) ?? null;
  }

  setBlink(amount: number): void {
    const y = 1.35 * Math.max(0.08, 1 - amount);
    for (const eye of this.eyes) eye.scale.y = y;
  }

  update(): void {
    // Rigid meshes follow their bones automatically; nothing to simulate
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }
}
