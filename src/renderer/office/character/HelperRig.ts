import {
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ExtrudeGeometry,
  Group,
  Material,
  Mesh,
  type MeshToonMaterial,
  Object3D,
  Shape,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from 'three';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { addOutline, CHARACTER_OUTLINE } from '../scene/style/outline';
import { toonMaterial } from '../scene/style/toon';
import type { CharacterRig } from './CharacterRig';

export interface HelperRigOptions {
  accent: string;
  size?: number;
}

export const HELPER_RIG_HEIGHT = 1.08;

const SKINS = ['#f6d3b3', '#efbf96', '#d79d6f', '#b9794e', '#8d5a3a'] as const;
const HAIRS = [
  '#4a3426',
  '#2b2b3a',
  '#8a5a3a',
  '#c9954a',
  '#6d3b4f',
  '#31556b',
  '#d9d2c3',
] as const;
const PANTS = '#4a5878';
const SHOES = '#2e2e3c';
const DARK = '#2a2433';

export function helperSeed(accent: string): number {
  let h = 2166136261;
  for (let i = 0; i < accent.length; i++) h = Math.imul(h ^ accent.charCodeAt(i), 16777619) >>> 0;
  return h;
}

export type HelperHair = 'crop' | 'bob' | 'bun' | 'tuft';
const HAIR_STYLES: readonly HelperHair[] = ['crop', 'bob', 'bun', 'tuft'];

function apart(a: string, b: string): number {
  const x = new Color(a);
  const y = new Color(b);
  return Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b);
}

function pick(list: readonly string[], start: number, ok: (c: string) => boolean): string {
  for (let i = 0; i < list.length; i++) {
    const c = list[(start + i) % list.length]!;
    if (ok(c)) return c;
  }
  return list[start % list.length]!;
}

export function helperLook(accent: string): { skin: string; hair: string; style: HelperHair } {
  const h = helperSeed(accent);
  const skin = pick(SKINS, h, (c) => apart(c, accent) >= 0.17);
  const hair = pick(HAIRS, h >>> 4, (c) => apart(c, accent) >= 0.2 && apart(c, skin) >= 0.17);
  return { skin, hair, style: HAIR_STYLES[(h >>> 9) % HAIR_STYLES.length]! };
}

function kerchiefColor(accent: string): string {
  return `#${new Color(accent).lerp(new Color('#fff4ea'), 0.62).getHexString()}`;
}

export class HelperRig implements CharacterRig {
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

  constructor(options: HelperRigOptions) {
    const size = options.size ?? 1;
    this.scale = size;
    this.height = HELPER_RIG_HEIGHT * size;
    this.root.name = 'HelperRig';
    this.root.scale.setScalar(size);
    const look = helperLook(options.accent);

    const shirt = this.mat(options.accent);
    const skin = this.mat(look.skin);
    const pants = this.mat(PANTS);
    const shoes = this.mat(SHOES);
    const hair = this.mat(look.hair);
    const dark = this.mat(DARK);
    const cream = this.mat('#ffffff');
    const kerchief = this.mat(kerchiefColor(options.accent));
    const blush = this.mat('#f29a9a');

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

    // Spine: a short, round body (the head is about 40 percent of the whole).
    const hips = joint('hips', this.root, 0, 0.4, 0);
    const spine = joint('spine', hips, 0, 0.03, 0);
    const chest = joint('chest', spine, 0, 0.1, 0);
    const neck = joint('neck', chest, 0, 0.14, 0);
    const head = joint('head', neck, 0, 0.04, 0);

    mesh(new SphereGeometry(0.115, 14, 10), pants, hips, 0, 0, 0).scale.set(1.05, 0.78, 0.88);
    mesh(new CapsuleGeometry(0.105, 0.05, 4, 12), shirt, spine, 0, 0.06, 0).scale.z = 0.88;
    mesh(new CapsuleGeometry(0.113, 0.05, 4, 12), shirt, chest, 0, 0.045, 0).scale.z = 0.88;
    mesh(new SphereGeometry(0.04, 8, 6), skin, neck, 0, -0.005, 0).scale.set(1, 1.1, 1);

    const HY = 0.17;
    mesh(new SphereGeometry(0.2, 22, 16), skin, head, 0, HY, 0).scale.set(1.06, 0.97, 1);
    for (const sx of [-1, 1]) {
      mesh(new SphereGeometry(0.035, 8, 6), skin, head, sx * 0.205, HY - 0.015, 0.0).scale.set(
        0.55,
        1,
        0.8,
      );
    }
    this.hairFor(look.style, mesh, head, hair, HY);

    for (const sx of [-1, 1]) {
      const eye = mesh(new SphereGeometry(0.036, 12, 10), dark, head, sx * 0.08, HY - 0.012, 0.186);
      eye.scale.set(1, 1.28, 0.45);
      eye.userData.noOutline = true;
      this.eyes.push(eye);
      const shine = mesh(new SphereGeometry(0.0125, 8, 6), cream, eye, 0.009, 0.014, 0.032);
      shine.userData.noOutline = true;
      const shine2 = mesh(new SphereGeometry(0.0065, 6, 5), cream, eye, -0.008, -0.014, 0.034);
      shine2.userData.noOutline = true;
      const cheek = mesh(new CircleGeometry(0.034, 14), blush, head, sx * 0.128, HY - 0.07, 0.15);
      cheek.rotation.y = sx * 0.62;
      cheek.userData.noOutline = true;
    }
    const mouth = mesh(
      new TorusGeometry(0.03, 0.0065, 6, 14, Math.PI),
      dark,
      head,
      0,
      HY - 0.085,
      0.195,
    );
    mouth.rotation.z = Math.PI;
    mouth.userData.noOutline = true;

    // The neckerchief: a ring at the neck and a knotted triangle on the chest.
    const ring = mesh(new TorusGeometry(0.075, 0.02, 8, 18), kerchief, neck, 0, 0.008, 0);
    ring.rotation.x = Math.PI / 2;
    ring.scale.set(1, 0.92, 1);
    const tri = new Shape();
    tri.moveTo(-0.085, 0);
    tri.lineTo(0.085, 0);
    tri.lineTo(0, -0.12);
    tri.closePath();
    const flap = mesh(
      new ExtrudeGeometry(tri, { depth: 0.012, bevelEnabled: false }),
      kerchief,
      chest,
      0,
      0.155,
      0.085,
    );
    flap.rotation.x = 0.32;
    flap.userData.noOutline = true;

    // ---- arms (left = +X) and legs.
    for (const [side, sx] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      const upper = joint(`${side}UpperArm` as VRMHumanBoneName, chest, sx * 0.135, 0.115, 0);
      mesh(new SphereGeometry(0.052, 10, 8), shirt, upper, 0, 0, 0);
      const arm = mesh(new CapsuleGeometry(0.04, 0.07, 4, 8), shirt, upper, sx * 0.075, 0, 0);
      arm.rotation.z = Math.PI / 2;
      const lower = joint(`${side}LowerArm` as VRMHumanBoneName, upper, sx * 0.15, 0, 0);
      mesh(new SphereGeometry(0.039, 8, 6), skin, lower, 0, 0, 0);
      const fore = mesh(new CapsuleGeometry(0.034, 0.07, 4, 8), skin, lower, sx * 0.07, 0, 0);
      fore.rotation.z = Math.PI / 2;
      // the mitten starts inside the forearm's end and is a little fuller than it
      const hand = joint(`${side}Hand` as VRMHumanBoneName, lower, sx * 0.14, 0, 0);
      mesh(new SphereGeometry(0.047, 12, 9), skin, hand, sx * 0.022, 0, 0).scale.set(
        1.25,
        0.95,
        0.85,
      );
      mesh(new SphereGeometry(0.02, 8, 6), skin, hand, sx * 0.012, 0.012, 0.036);

      const upperLeg = joint(`${side}UpperLeg` as VRMHumanBoneName, hips, sx * 0.07, -0.02, 0);
      mesh(new CapsuleGeometry(0.056, 0.07, 4, 8), pants, upperLeg, 0, -0.085, 0);
      const lowerLeg = joint(`${side}LowerLeg` as VRMHumanBoneName, upperLeg, 0, -0.17, 0);
      mesh(new SphereGeometry(0.055, 8, 6), pants, lowerLeg, 0, 0, 0);
      mesh(new CapsuleGeometry(0.05, 0.06, 4, 8), pants, lowerLeg, 0, -0.08, 0);
      const foot = joint(`${side}Foot` as VRMHumanBoneName, lowerLeg, 0, -0.16, 0);
      mesh(new SphereGeometry(1, 12, 8), shoes, foot, 0, -0.012, 0.034).scale.set(
        0.07,
        0.05,
        0.105,
      );
    }

    addOutline(this.root, CHARACTER_OUTLINE);
  }

  private hairFor(
    style: HelperHair,
    mesh: (g: BufferGeometry, m: Material, p: Object3D, x: number, y: number, z: number) => Mesh,
    head: Object3D,
    hair: Material,
    hy: number,
  ): void {
    // the cap over the crown, tipped back so its front edge clears the eyes, and the back of the
    // head
    const cap = mesh(
      new SphereGeometry(0.214, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      hair,
      head,
      0,
      hy + 0.005,
      -0.012,
    );
    cap.rotation.x = -0.4;
    cap.scale.set(1.06, 0.99, 1.02);
    mesh(
      new SphereGeometry(0.212, 16, 10, Math.PI, Math.PI, 0.25, Math.PI * 0.5),
      hair,
      head,
      0,
      hy + 0.01,
      -0.012,
    );
    // the fringe: soft locks along the front edge, above the eyes
    const locks = style === 'bob' ? 7 : 5;
    for (let i = 0; i < locks; i++) {
      const a = ((i / (locks - 1)) * 2 - 1) * (style === 'bob' ? 1.05 : 0.85);
      const lock = mesh(
        new SphereGeometry(0.05, 9, 7),
        hair,
        head,
        Math.sin(a) * 0.19,
        hy + 0.105 - Math.abs(a) * 0.02,
        Math.cos(a) * 0.15,
      );
      lock.scale.set(1.05, 0.8, 0.8);
      lock.rotation.y = a;
    }
    if (style === 'bob') {
      // a rounded bob: hair down past the ears at the sides and back
      for (const sx of [-1, 1]) {
        const side = mesh(
          new SphereGeometry(0.075, 10, 8),
          hair,
          head,
          sx * 0.17,
          hy - 0.04,
          -0.02,
        );
        side.scale.set(0.8, 1.7, 1.25);
      }
      mesh(new SphereGeometry(0.19, 14, 10), hair, head, 0, hy - 0.04, -0.07).scale.set(
        1,
        0.85,
        0.8,
      );
    } else if (style === 'bun') {
      mesh(new SphereGeometry(0.075, 12, 9), hair, head, 0, hy + 0.2, -0.05);
    } else if (style === 'tuft') {
      const tuft = mesh(new SphereGeometry(0.04, 8, 6), hair, head, 0.02, hy + 0.235, 0.03);
      tuft.scale.set(0.8, 1.7, 0.8);
      tuft.rotation.z = -0.4;
    }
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
    const y = 1.28 * Math.max(0.08, 1 - amount);
    for (const eye of this.eyes) eye.scale.y = y;
  }

  update(): void {
    // Rigid meshes follow their bones automatically; nothing to simulate.
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }
}
