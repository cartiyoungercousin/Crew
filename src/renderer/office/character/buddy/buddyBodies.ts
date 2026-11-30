import {
  CapsuleGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  type Material,
  type Mesh,
  type MeshToonMaterial,
  Object3D,
  RingGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import type { BuddyPalette, BuddySpecies } from './buddyLooks';

/** The centre of the head above the head joint (rig units) */
export const BUDDY_HEAD_Y = 0.2;
const HY = BUDDY_HEAD_Y;

const Z = new Vector3(0, 0, 1);
const _v = new Vector3();
const _n = new Vector3();

export type Surface = (x: number, y: number, out: Vector3, normal: Vector3) => void;

export function ellipsoidFront(cy: number, ax: number, ay: number, az: number, cx = 0, cz = 0): Surface {
  return (x, y, out, normal) => {
    const u = (x - cx) / ax;
    const w = (y - cy) / ay;
    const z = az * Math.sqrt(Math.max(0.02, 1 - u * u - w * w));
    out.set(x, y, cz + z);
    normal.set((x - cx) / (ax * ax), (y - cy) / (ay * ay), z / (az * az)).normalize();
  };
}

export function flatFront(z: number): Surface {
  return (x, y, out, normal) => {
    out.set(x, y, z);
    normal.copy(Z);
  };
}

export function onFace(node: Object3D, surface: Surface, x: number, y: number, lift: number): void {
  surface(x, y, _v, _n);
  node.position.copy(_v).addScaledVector(_n, lift);
  node.quaternion.setFromUnitVectors(Z, _n);
}

function faceDecal(surface: Surface, cx: number, cy: number, rx: number, ry: number, lift: number): BufferGeometry {
  const geo = new RingGeometry(0.0001, 1, 40, 8);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    surface(cx + pos.getX(i) * rx, cy + pos.getY(i) * ry, _v, _n);
    _v.addScaledVector(_n, lift);
    pos.setXYZ(i, _v.x, _v.y, _v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// What a builder may use
export interface BuddyKit {
  readonly palette: BuddyPalette;
  /** On the head bone: carries the head and the face (squash, bounce, float) */
  readonly head: Object3D;
  readonly body: Object3D;
  bone(name: VRMHumanBoneName): Object3D;
  mat(color: string, vertexColors?: boolean): MeshToonMaterial;
  mesh(geo: BufferGeometry, m: Material, parent: Object3D, x: number, y: number, z: number, name?: string): Mesh;
  /** A face detail: no ink outline (it would double every line on the face) */
  detail(geo: BufferGeometry, m: Material, parent: Object3D, x: number, y: number, z: number): Mesh;
}

export interface BuiltBody {
  /** The things that wobble on springs (ears), left first */
  ears: { pivot: Object3D; side: number }[];
  /** Things that drift on their own (Nimbus's puffs, Toffee's curl, a scarf end, a hat) */
  floaters: Object3D[];
  tails: Object3D[];
  swells: Object3D[];
  nose: Object3D | null;
  face: {
    surface: Surface;
    /** Where the eyes sit, when not on `surface` (Puddle's eyes are up on two bumps) */
    eyeSurface?: Surface;
    eyeX: number;
    eyeY: number;
    eyeR: number;
    eyeShape: readonly [number, number];
    mouthY: number;
    mouthR: number;
    mouthLift: number;
    cheekX: number;
    cheekY: number;
    browsAlways: boolean;
  };
  gradient: Mesh[];
}

interface LimbShape {
  armR: number;
  legR: number;
  footBox?: boolean;
  // The round foot's size (x, y, z radii), when it is not the usual little bean: wide and flat, or
  // long
  foot?: readonly [number, number, number];
  flipper?: boolean;
}

function limbs(k: BuddyKit, arm: Material, hand: Material, leg: Material, foot: Material, shape: LimbShape): void {
  for (const [side, sx] of [
    ['left', 1],
    ['right', -1],
  ] as const) {
    const upper = k.bone(`${side}UpperArm`);
    const lower = k.bone(`${side}LowerArm`);
    const hand0 = k.bone(`${side}Hand`);
    const s0 = k.mesh(new SphereGeometry(shape.armR * 1.15, 10, 8), arm, upper, 0, 0, 0);
    const a = k.mesh(new CapsuleGeometry(shape.armR, 0.06, 4, 10), arm, upper, sx * 0.05, 0, 0);
    a.rotation.z = Math.PI / 2;
    const s1 = k.mesh(new SphereGeometry(shape.armR * 0.95, 10, 8), arm, lower, 0, 0, 0);
    const f = k.mesh(new CapsuleGeometry(shape.armR * 0.9, 0.05, 4, 10), arm, lower, sx * 0.045, 0, 0);
    f.rotation.z = Math.PI / 2;
    if (shape.flipper) {
      // flat and broad, like a flipper
      for (const ball of [s0, s1]) ball.scale.set(1, 1.3, 0.62);
      for (const bar of [a, f]) bar.scale.set(1.3, 1, 0.62);
    }
    // the mitten starts inside the forearm's end and is a little fuller than it
    k.mesh(new SphereGeometry(0.05, 12, 10), hand, hand0, sx * 0.018, 0, 0).scale.set(1.15, 1, 0.9);
    k.mesh(new SphereGeometry(0.02, 8, 6), hand, hand0, sx * 0.005, 0.016, 0.034);

    const upperLeg = k.bone(`${side}UpperLeg`);
    const lowerLeg = k.bone(`${side}LowerLeg`);
    const foot0 = k.bone(`${side}Foot`);
    k.mesh(new CapsuleGeometry(shape.legR, 0.03, 4, 10), leg, upperLeg, 0, -0.04, 0);
    k.mesh(new SphereGeometry(shape.legR * 0.95, 10, 8), leg, lowerLeg, 0, 0, 0);
    k.mesh(new CapsuleGeometry(shape.legR * 0.92, 0.03, 4, 10), leg, lowerLeg, 0, -0.04, 0);
    if (shape.footBox) {
      k.mesh(new RoundedBoxGeometry(0.11, 0.07, 0.15, 3, 0.03), foot, foot0, 0, -0.004, 0.025);
    } else {
      const [fx, fy, fz] = shape.foot ?? [0.062, 0.042, 0.085];
      // (the sole stays on the floor whatever the size: the bean's bottom sits where the usual
      // one's does)
      k.mesh(new SphereGeometry(1, 14, 10), foot, foot0, 0, fy - 0.044, 0.026 + (fz - 0.085) * 0.5).scale.set(fx, fy, fz);
    }
  }
}

function tailPivot(k: BuddyKit, y: number, z: number, lift: number): Object3D {
  const pivot = new Object3D();
  pivot.position.set(0, y, z);
  pivot.rotation.x = -lift;
  k.bone('hips').add(pivot);
  return pivot;
}

function buildToffee(k: BuddyKit): BuiltBody {
  const p = k.palette;
  const body = k.mat(p.body);
  const soft = k.mat(p.soft);
  const accent = k.mat(p.accent);
  const paw = k.mat(p.paw);
  const ink = k.mat(p.ink);

  // a plump pear of a body with a cream tummy
  k.mesh(new SphereGeometry(0.16, 28, 20), body, k.body, 0, 0.055, 0, 'toffee:body').scale.set(1, 1.1, 0.92);
  k.detail(new SphereGeometry(0.105, 24, 18), soft, k.body, 0, 0.03, 0.1).scale.set(1, 1.15, 0.5);
  // the big round head, a little wider than tall
  const ax = 0.27 * 1.08;
  const ay = 0.27 * 0.94;
  const az = 0.27 * 0.98;
  k.mesh(new SphereGeometry(0.27, 28, 20), body, k.head, 0, HY, 0, 'toffee:head').scale.set(1.08, 0.94, 0.98);
  // two round ears, set wide on the crown
  const ears: BuiltBody['ears'] = [];
  for (const sx of [1, -1]) {
    const pivot = new Object3D();
    pivot.position.set(sx * 0.175, HY + 0.18, -0.025);
    pivot.rotation.z = -sx * 0.62;
    k.head.add(pivot);
    k.mesh(new SphereGeometry(0.078, 14, 10), body, pivot, 0, 0.045, 0).scale.set(1, 0.92, 0.62);
    k.detail(new SphereGeometry(0.048, 12, 8), accent, pivot, 0, 0.042, 0.03).scale.set(1, 0.92, 0.45);
    ears.push({ pivot, side: sx });
  }
  // a single soft curl on top (a little tuft that wobbles)
  const curlPivot = new Object3D();
  curlPivot.position.set(0.01, HY + ay - 0.012, 0.03);
  k.head.add(curlPivot);
  const curl = k.mesh(new TorusGeometry(0.034, 0.013, 8, 18, Math.PI * 1.35), body, curlPivot, 0, 0.034, 0);
  // in the side plane: from the front a small tuft, from the side a curl that tips forward
  curl.rotation.set(0, Math.PI / 2, 0);
  // the muzzle: a cream oval with a little button nose
  const muzzle = new Object3D();
  onFace(muzzle, ellipsoidFront(HY, ax, ay, az), 0, HY - 0.075, -0.035);
  k.head.add(muzzle);
  k.detail(new SphereGeometry(0.1, 18, 12), soft, muzzle, 0, 0, 0).scale.set(1.2, 0.78, 0.5);
  k.detail(new SphereGeometry(0.022, 10, 8), ink, muzzle, 0, 0.03, 0.05).scale.set(1.35, 0.9, 0.8);

  limbs(k, body, paw, body, paw, { armR: 0.042, legR: 0.052 });
  return {
    ears,
    floaters: [curlPivot],
    tails: [],
    swells: [],
    nose: null,
    face: {
      surface: ellipsoidFront(HY, ax, ay, az),
      eyeX: 0.098,
      eyeY: HY + 0.025,
      eyeR: 0.043,
      eyeShape: [1, 1.22],
      mouthY: HY - 0.098,
      mouthR: 0.022,
      mouthLift: 0.016,
      cheekX: 0.168,
      cheekY: HY - 0.05,
      browsAlways: true,
    },
    gradient: [],
  };
}

function buildJuniper(k: BuddyKit): BuiltBody {
  const p = k.palette;
  const body = k.mat(p.body);
  const soft = k.mat(p.soft);
  const accent = k.mat(p.accent);
  const paw = k.mat(p.paw);

  // a neat rounded block of a body, with an oval mint shirt-front
  k.mesh(new RoundedBoxGeometry(0.29, 0.3, 0.25, 4, 0.08), body, k.body, 0, 0.06, 0, 'juniper:body');
  k.detail(new CircleGeometry(0.07, 28), soft, k.body, 0, 0.045, 0.1255).scale.set(1, 1.2, 1);
  // the bow tie, on the chest so it follows a lean
  const tie = new Object3D();
  tie.position.set(0, 0.07, 0.125);
  k.bone('chest').add(tie);
  for (const sx of [1, -1]) {
    const wing = k.mesh(new ConeGeometry(0.03, 0.055, 4), accent, tie, sx * 0.03, 0, 0);
    wing.rotation.set(0, Math.PI / 4, (sx * Math.PI) / 2, 'ZYX');
    wing.scale.set(1, 1, 0.55);
  }
  k.mesh(new SphereGeometry(0.016, 10, 8), accent, tie, 0, 0, 0.006);
  // the head: a rounded block, crisp edges softened just enough
  const w = 0.5;
  const h = 0.42;
  const d = 0.42;
  k.mesh(new RoundedBoxGeometry(w, h, d, 5, 0.12), body, k.head, 0, HY, 0, 'juniper:head');
  // the mint face: two round patches round the eyes and one round the mouth (flat, a graphic mask)
  const faceZ = d / 2 + 0.002;
  for (const sx of [1, -1]) {
    k.detail(new CircleGeometry(0.098, 28), soft, k.head, sx * 0.088, HY + 0.012, faceZ);
  }
  k.detail(new CircleGeometry(0.085, 28), soft, k.head, 0, HY - 0.08, faceZ);
  // two neat pointed ears standing straight up
  const ears: BuiltBody['ears'] = [];
  for (const sx of [1, -1]) {
    const pivot = new Object3D();
    pivot.position.set(sx * 0.16, HY + h / 2 - 0.03, -0.01);
    pivot.rotation.z = -sx * 0.14;
    k.head.add(pivot);
    k.mesh(new ConeGeometry(0.075, 0.2, 16), body, pivot, 0, 0.1, 0).scale.set(1, 1, 0.5);
    k.detail(new ConeGeometry(0.045, 0.13, 12), accent, pivot, 0, 0.08, 0.02).scale.set(1, 1, 0.3);
    ears.push({ pivot, side: sx });
  }
  limbs(k, body, paw, body, body, { armR: 0.04, legR: 0.05, footBox: true });
  // teal cuffs at the wrists
  for (const side of ['left', 'right'] as const) {
    const cuff = k.mesh(new TorusGeometry(0.036, 0.011, 6, 16), accent, k.bone(`${side}Hand`), 0, 0, 0);
    cuff.rotation.y = Math.PI / 2;
  }
  return {
    ears,
    floaters: [],
    tails: [],
    swells: [],
    nose: null,
    face: {
      surface: flatFront(faceZ + 0.002),
      eyeX: 0.088,
      eyeY: HY + 0.012,
      eyeR: 0.038,
      eyeShape: [0.82, 1.42],
      mouthY: HY - 0.085,
      mouthR: 0.02,
      mouthLift: 0.002,
      cheekX: 0.15,
      cheekY: HY - 0.05,
      browsAlways: false,
    },
    gradient: [],
  };
}

function buildNimbus(k: BuddyKit): BuiltBody {
  const p = k.palette;
  const grad = k.mat(p.body, true);
  const soft = k.mat(p.soft);
  const paw = k.mat(p.paw);
  const gradient: Mesh[] = [];
  const g = (m: Mesh): Mesh => {
    gradient.push(m);
    return m;
  };

  // a soft drop of a body with a pale tummy and a little puff of a tail
  g(k.mesh(new SphereGeometry(0.15, 20, 14), grad, k.body, 0, 0.055, 0, 'nimbus:body')).scale.set(1, 1.12, 0.92);
  k.detail(new SphereGeometry(0.1, 16, 12), soft, k.body, 0, 0.03, 0.082).scale.set(1, 1.1, 0.55);
  g(k.mesh(new SphereGeometry(0.055, 12, 10), grad, k.body, 0, -0.03, -0.14));
  // the head: a round face with cloud puffs over the top, the sides and the back
  const ax = 0.25 * 1.1;
  const ay = 0.25 * 0.92;
  const az = 0.25 * 0.98;
  g(k.mesh(new SphereGeometry(0.25, 28, 20), grad, k.head, 0, HY, 0, 'nimbus:head')).scale.set(1.1, 0.92, 0.98);
  const floaters: Object3D[] = [];
  const puff = (r: number, x: number, y: number, z: number): void => {
    const pivot = new Object3D();
    pivot.position.set(x, y, z);
    k.head.add(pivot);
    g(k.mesh(new SphereGeometry(r, 18, 14), grad, pivot, 0, 0, 0));
    floaters.push(pivot);
  };
  puff(0.155, 0, HY + 0.17, -0.03);
  puff(0.13, 0.155, HY + 0.12, -0.02);
  puff(0.13, -0.155, HY + 0.12, -0.02);
  puff(0.11, 0.255, HY + 0.0, -0.03);
  puff(0.11, -0.255, HY + 0.0, -0.03);
  puff(0.17, 0, HY + 0.05, -0.12);
  // two small puffs at the sides of the crown that swing like ears
  const ears: BuiltBody['ears'] = [];
  for (const sx of [1, -1]) {
    const pivot = new Object3D();
    pivot.position.set(sx * 0.25, HY + 0.13, -0.05);
    pivot.rotation.z = -sx * 0.5;
    k.head.add(pivot);
    g(k.mesh(new SphereGeometry(0.075, 14, 10), grad, pivot, 0, 0.04, 0));
    ears.push({ pivot, side: sx });
  }
  limbs(k, grad, paw, grad, paw, { armR: 0.04, legR: 0.05 });
  for (const side of ['left', 'right'] as const) {
    for (const bone of [`${side}UpperArm`, `${side}LowerArm`, `${side}UpperLeg`, `${side}LowerLeg`] as const) {
      for (const c of k.bone(bone).children) {
        const m = c as Mesh;
        if (m.isMesh && m.material === grad) gradient.push(m);
      }
    }
  }
  return {
    ears,
    floaters,
    tails: [],
    swells: [],
    nose: null,
    face: {
      surface: ellipsoidFront(HY, ax, ay, az),
      eyeX: 0.095,
      eyeY: HY - 0.005,
      eyeR: 0.046,
      eyeShape: [1, 1.18],
      mouthY: HY - 0.105,
      mouthR: 0.02,
      mouthLift: 0.002,
      cheekX: 0.165,
      cheekY: HY - 0.075,
      browsAlways: false,
    },
    gradient,
  };
}

function buildMaple(k: BuddyKit): BuiltBody {
  const p = k.palette;
  const prop = p.prop!;
  const body = k.mat(p.body);
  const soft = k.mat(p.soft);
  const accent = k.mat(p.accent);
  const paw = k.mat(p.paw);
  const ink = k.mat(p.ink);
  const knit = k.mat(prop.main);
  const stripe = k.mat(prop.trim);

  // a slim pear of a body with a cream bib
  k.mesh(new SphereGeometry(0.15, 28, 20), body, k.body, 0, 0.055, 0, 'maple:body').scale.set(1, 1.12, 0.9);
  k.detail(new SphereGeometry(0.1, 24, 18), soft, k.body, 0, 0.035, 0.083).scale.set(0.95, 1.2, 0.5);
  // the head: wide at the cheeks, with a cream ruff poking out on each side of the jaw
  const R = 0.26;
  const ax = R * 1.1;
  const ay = R * 0.92;
  const az = R * 0.96;
  k.mesh(new SphereGeometry(R, 28, 20), body, k.head, 0, HY, 0, 'maple:head').scale.set(1.1, 0.92, 0.96);
  // (two soft tufts a side, sweeping down and out)
  for (const sx of [1, -1]) {
    for (const [y, r, h, tilt] of [
      [HY - 0.07, 0.055, 0.12, 0.55],
      [HY - 0.12, 0.042, 0.09, 0.95],
    ] as const) {
      const ruff = k.mesh(new ConeGeometry(r, h, 14), soft, k.head, sx * 0.25, y, 0.035);
      ruff.rotation.z = -sx * (Math.PI / 2 + tilt);
      ruff.scale.set(1, 1, 0.7);
    }
  }
  const surface = ellipsoidFront(HY, ax, ay, az);
  // the cream lower face and a little snout with a dark button nose
  const mask = new Object3D();
  onFace(mask, surface, 0, HY - 0.07, -0.04);
  k.head.add(mask);
  k.detail(new SphereGeometry(0.1, 20, 14), soft, mask, 0, 0, 0).scale.set(1.55, 0.95, 0.5);
  const snout = new Object3D();
  onFace(snout, surface, 0, HY - 0.052, -0.012);
  k.head.add(snout);
  k.mesh(new SphereGeometry(0.05, 16, 12), soft, snout, 0, 0, 0).scale.set(1.2, 0.8, 1);
  k.detail(new SphereGeometry(0.02, 10, 8), ink, snout, 0, 0.016, 0.046).scale.set(1.4, 0.9, 0.8);
  // two big pointed ears, splayed, with cream insides and dark tips
  const ears: BuiltBody['ears'] = [];
  for (const sx of [1, -1]) {
    const pivot = new Object3D();
    pivot.position.set(sx * 0.155, HY + ay - 0.055, -0.03);
    pivot.rotation.z = -sx * 0.4;
    k.head.add(pivot);
    k.mesh(new ConeGeometry(0.095, 0.24, 18), body, pivot, 0, 0.11, 0).scale.set(1, 1, 0.45);
    k.detail(new ConeGeometry(0.058, 0.15, 12), accent, pivot, 0, 0.085, 0.024).scale.set(1, 1, 0.3);
    k.mesh(new ConeGeometry(0.03, 0.068, 18), paw, pivot, 0, 0.197, 0).scale.set(1, 1, 0.48);
    ears.push({ pivot, side: sx });
  }
  // the knit scarf: a chunky ring round the neck and one striped end hanging down the front (it
  // swings)
  const chest = k.bone('chest');
  const ring = k.mesh(new TorusGeometry(0.118, 0.045, 10, 28), knit, chest, 0, 0.112, 0.008, 'maple:scarf');
  ring.rotation.x = Math.PI / 2 - 0.12;
  ring.scale.set(1, 0.95, 1);
  const end = new Object3D();
  end.position.set(0.062, 0.1, 0.105);
  end.rotation.z = 0.14;
  chest.add(end);
  k.mesh(new RoundedBoxGeometry(0.068, 0.15, 0.032, 2, 0.014), knit, end, 0, -0.068, 0);
  for (const y of [-0.05, -0.1]) {
    k.detail(new RoundedBoxGeometry(0.071, 0.017, 0.035, 1, 0.006), stripe, end, 0, y, 0);
  }
  // fringe: three little tassels at the bottom of the end
  for (const x of [-0.022, 0, 0.022]) {
    k.detail(new CapsuleGeometry(0.007, 0.018, 2, 6), stripe, end, x, -0.152, 0);
  }
  // the bushy tail, cream at the tip, sweeping up behind
  const tail = tailPivot(k, 0.0, -0.1, 0.95);
  k.mesh(new SphereGeometry(1, 20, 14), body, tail, 0, 0.13, 0).scale.set(0.078, 0.15, 0.082);
  k.mesh(new SphereGeometry(1, 16, 12), soft, tail, 0, 0.255, 0).scale.set(0.058, 0.065, 0.06);

  limbs(k, body, paw, body, paw, { armR: 0.04, legR: 0.048 });
  return {
    ears,
    floaters: [end],
    tails: [tail],
    swells: [],
    nose: null,
    face: {
      surface,
      eyeX: 0.1,
      eyeY: HY + 0.03,
      eyeR: 0.043,
      eyeShape: [1.04, 1.16],
      mouthY: HY - 0.112,
      mouthR: 0.02,
      mouthLift: 0.012,
      cheekX: 0.172,
      cheekY: HY - 0.035,
      browsAlways: false,
    },
    gradient: [],
  };
}

function buildFlurry(k: BuddyKit): BuiltBody {
  const p = k.palette;
  const prop = p.prop!;
  const body = k.mat(p.body);
  const soft = k.mat(p.soft);
  const beak = k.mat(p.accent);
  const mitten = k.mat(p.paw);
  const foot = k.mat(p.foot ?? p.accent);
  const knit = k.mat(prop.main);
  const trim = k.mat(prop.trim);

  // a plump egg of a body with a big cream front
  k.mesh(new SphereGeometry(0.17, 28, 20), body, k.body, 0, 0.05, 0, 'flurry:body').scale.set(1.05, 1.1, 0.95);
  k.detail(new SphereGeometry(0.125, 24, 18), soft, k.body, 0, 0.032, 0.09).scale.set(1, 1.18, 0.55);
  // the head: round, with one big cream oval of a face
  const R = 0.265;
  const ax = R * 1.06;
  const ay = R * 0.97;
  const az = R * 0.98;
  k.mesh(new SphereGeometry(R, 28, 20), body, k.head, 0, HY, 0, 'flurry:head').scale.set(1.06, 0.97, 0.98);
  const surface = ellipsoidFront(HY, ax, ay, az);
  k.detail(faceDecal(surface, 0, HY - 0.022, 0.19, 0.152, 0.0025), soft, k.head, 0, 0, 0);
  // a coral beak (never yellow)
  const beakAt = new Object3D();
  onFace(beakAt, surface, 0, HY - 0.045, -0.006);
  k.head.add(beakAt);
  const tip = k.mesh(new ConeGeometry(0.046, 0.085, 16), beak, beakAt, 0, 0, 0.03);
  tip.rotation.x = Math.PI / 2;
  tip.scale.set(1.25, 1, 0.68);
  // the knit beanie: a raspberry dome pulled down to the brow, a cream turned-up band and a pompom
  // that bobs
  const beanie = new Object3D();
  beanie.position.set(0, HY, 0);
  beanie.rotation.x = -0.14;
  k.head.add(beanie);
  const CAP = 0.4 * Math.PI;
  k.mesh(new SphereGeometry(R, 28, 14, 0, Math.PI * 2, 0, CAP), knit, beanie, 0, 0, 0, 'flurry:beanie').scale.set(
    1.1,
    1.03,
    1.04,
  );
  const band = k.mesh(new TorusGeometry(0.272, 0.03, 10, 40), trim, beanie, 0, Math.cos(CAP) * R * 1.03, 0);
  band.rotation.x = Math.PI / 2;
  band.scale.set(1.03, 0.975, 1.1);
  const pompom = new Object3D();
  pompom.position.set(0, R * 1.03 - 0.01, 0);
  beanie.add(pompom);
  k.mesh(new SphereGeometry(0.072, 18, 14), trim, pompom, 0, 0.055, 0);
  // a short tail that flicks
  const tail = tailPivot(k, -0.015, -0.13, 2.0);
  k.mesh(new ConeGeometry(0.055, 0.1, 12), body, tail, 0, 0.045, 0).scale.set(1.2, 1, 0.5);

  limbs(k, body, mitten, body, foot, { armR: 0.04, legR: 0.046, foot: [0.074, 0.032, 0.1], flipper: true });
  // knit cuffs on the mittens
  for (const side of ['left', 'right'] as const) {
    const cuff = k.mesh(new TorusGeometry(0.036, 0.013, 6, 16), trim, k.bone(`${side}Hand`), 0, 0, 0);
    cuff.rotation.y = Math.PI / 2;
  }
  return {
    ears: [],
    floaters: [pompom],
    tails: [tail],
    swells: [],
    nose: null,
    face: {
      surface,
      eyeX: 0.088,
      eyeY: HY + 0.022,
      eyeR: 0.041,
      eyeShape: [1, 1.2],
      mouthY: HY - 0.1,
      mouthR: 0.017,
      mouthLift: 0.008,
      cheekX: 0.165,
      cheekY: HY - 0.06,
      browsAlways: false,
    },
    gradient: [],
  };
}

function buildPuddle(k: BuddyKit): BuiltBody {
  const p = k.palette;
  const prop = p.prop!;
  const body = k.mat(p.body);
  const soft = k.mat(p.soft);
  const paw = k.mat(p.paw);
  const cap = k.mat(prop.main);
  const spot = k.mat(prop.trim);
  const gills = k.mat(prop.extra ?? prop.trim);

  // a squat round body with a pale tummy
  k.mesh(new SphereGeometry(0.16, 28, 20), body, k.body, 0, 0.045, 0, 'puddle:body').scale.set(1.1, 1.02, 0.95);
  k.detail(new SphereGeometry(0.115, 24, 18), soft, k.body, 0, 0.025, 0.088).scale.set(1.05, 1.1, 0.5);
  // the head: wide and a little flat, with two round bumps on top that carry the eyes
  const R = 0.27;
  const ax = R * 1.16;
  const ay = R * 0.82;
  const az = R * 0.95;
  k.mesh(new SphereGeometry(R, 28, 20), body, k.head, 0, HY, 0, 'puddle:head').scale.set(1.16, 0.82, 0.95);
  const BX = 0.132;
  const BY = HY + 0.145;
  const BZ = 0.07;
  const BR = 0.098;
  for (const sx of [1, -1]) k.mesh(new SphereGeometry(BR, 20, 14), body, k.head, sx * BX, BY, BZ);
  // the eyes sit on the front of their bumps
  const eyeSurface: Surface = (x, y, out, normal) => {
    const cx = x >= 0 ? BX : -BX;
    ellipsoidFront(BY, BR, BR, BR, cx, BZ)(x, y, out, normal);
  };
  // a pale throat under the wide smile that puffs out with each breath
  const throat = new Object3D();
  throat.position.set(0, HY - 0.155, 0.12);
  k.head.add(throat);
  k.mesh(new SphereGeometry(0.075, 18, 14), soft, throat, 0, 0, 0).scale.set(1.35, 0.8, 0.85);
  // the mushroom cap, worn at a jaunty tilt between the eye bumps (it wobbles)
  const CR = 0.152;
  const hat = new Object3D();
  hat.position.set(-0.015, HY + ay - 0.015, -0.035);
  hat.rotation.set(-0.12, 0, 0.2);
  k.head.add(hat);
  k.mesh(new SphereGeometry(CR, 26, 12, 0, Math.PI * 2, 0, Math.PI / 2), cap, hat, 0, 0, 0, 'puddle:cap').scale.set(
    1,
    0.72,
    1,
  );
  k.mesh(new CylinderGeometry(CR - 0.007, 0.075, 0.03, 26), gills, hat, 0, -0.012, 0);
  k.mesh(new CylinderGeometry(0.045, 0.05, 0.05, 14), gills, hat, 0, -0.04, 0);
  // cream spots on the cap
  const spots: [number, number, number][] = [
    [0.0, 0.88, 0.028],
    [1.1, 0.5, 0.022],
    [2.4, 0.62, 0.025],
    [3.6, 0.45, 0.02],
    [4.8, 0.58, 0.024],
    [5.7, 0.3, 0.018],
  ];
  for (const [az0, el, r] of spots) {
    // on the dome: azimuth az0, elevation el (radians above the rim)
    const x = Math.cos(el) * Math.sin(az0) * CR;
    const z = Math.cos(el) * Math.cos(az0) * CR;
    const y = Math.sin(el) * CR * 0.72;
    const s = k.detail(new SphereGeometry(r, 10, 8), spot, hat, x, y, z);
    _n.set(x, y / 0.72, z).normalize();
    s.quaternion.setFromUnitVectors(Z, _n);
    s.scale.set(1, 1, 0.35);
  }

  limbs(k, body, paw, body, paw, { armR: 0.04, legR: 0.05, foot: [0.08, 0.03, 0.092] });
  return {
    ears: [],
    floaters: [hat],
    tails: [],
    swells: [throat],
    nose: null,
    face: {
      surface: ellipsoidFront(HY, ax, ay, az),
      eyeSurface,
      eyeX: BX,
      eyeY: BY - 0.008,
      eyeR: 0.057,
      eyeShape: [1, 1.12],
      mouthY: HY - 0.072,
      mouthR: 0.04,
      mouthLift: 0.004,
      cheekX: 0.205,
      cheekY: HY - 0.035,
      browsAlways: false,
    },
    gradient: [],
  };
}

function buildSmudge(k: BuddyKit): BuiltBody {
  const p = k.palette;
  const prop = p.prop!;
  const body = k.mat(p.body);
  const soft = k.mat(p.soft);
  const accent = k.mat(p.accent);
  const dark = k.mat(p.paw);
  const ink = k.mat(p.ink);
  const cups = k.mat(prop.main);
  const band = k.mat(prop.trim);
  const cushion = k.mat(prop.extra ?? prop.main);

  // a round body with a pale front
  k.mesh(new SphereGeometry(0.155, 28, 20), body, k.body, 0, 0.055, 0, 'smudge:body').scale.set(1.02, 1.1, 0.92);
  k.detail(new SphereGeometry(0.1, 24, 18), soft, k.body, 0, 0.03, 0.088).scale.set(1, 1.15, 0.5);
  // the head
  const R = 0.265;
  const ax = R * 1.1;
  const ay = R * 0.93;
  const az = R * 0.96;
  k.mesh(new SphereGeometry(R, 28, 20), body, k.head, 0, HY, 0, 'smudge:head').scale.set(1.1, 0.93, 0.96);
  const surface = ellipsoidFront(HY, ax, ay, az);
  const patch = (m: Material, x: number, y: number, r: number, sx: number, sy: number, lift: number, roll: number): void => {
    const node = new Object3D();
    onFace(node, surface, x, y, lift);
    node.rotateZ(roll);
    k.head.add(node);
    k.detail(new SphereGeometry(r, 20, 14), m, node, 0, 0, 0).scale.set(sx, sy, 0.36);
  };
  // the soft mask: a dark patch round each eye, drooping outward, pale brows above, a cream muzzle
  // below
  for (const sx of [1, -1]) {
    patch(soft, sx * 0.1, HY + 0.092, 0.046, 1.35, 0.62, -0.012, 0);
    patch(dark, sx * 0.105, HY + 0.008, 0.085, 1.32, 0.9, -0.026, -sx * 0.28);
  }
  const muzzle = new Object3D();
  onFace(muzzle, surface, 0, HY - 0.08, -0.035);
  k.head.add(muzzle);
  k.detail(new SphereGeometry(0.095, 18, 12), soft, muzzle, 0, 0, 0).scale.set(1.25, 0.8, 0.5);
  k.detail(new SphereGeometry(0.022, 10, 8), ink, muzzle, 0, 0.028, 0.048).scale.set(1.35, 0.9, 0.8);
  // rounded pointed ears with pale insides
  const ears: BuiltBody['ears'] = [];
  for (const sx of [1, -1]) {
    const pivot = new Object3D();
    pivot.position.set(sx * 0.17, HY + ay - 0.06, -0.02);
    pivot.rotation.z = -sx * 0.5;
    k.head.add(pivot);
    k.mesh(new SphereGeometry(1, 16, 12), body, pivot, 0, 0.06, 0).scale.set(0.068, 0.085, 0.036);
    k.detail(new SphereGeometry(1, 12, 8), accent, pivot, 0, 0.055, 0.02).scale.set(0.042, 0.058, 0.018);
    ears.push({ pivot, side: sx });
  }
  // big mustard headphones: a band over the crown, behind the ears, and two round cups
  const arc = k.mesh(new TorusGeometry(0.285, 0.022, 8, 36, Math.PI), band, k.head, 0, HY - 0.015, -0.085, 'smudge:headphones');
  arc.scale.set(1.0, 0.92, 1);
  for (const sx of [1, -1]) {
    const cup = k.mesh(new CylinderGeometry(0.085, 0.085, 0.07, 24), cups, k.head, sx * 0.29, HY - 0.025, -0.04);
    cup.rotation.z = Math.PI / 2;
    const rim = k.mesh(new TorusGeometry(0.083, 0.016, 8, 24), cushion, k.head, sx * 0.258, HY - 0.025, -0.04);
    rim.rotation.y = Math.PI / 2;
    const cap0 = k.detail(new CircleGeometry(0.05, 20), band, k.head, sx * 0.3255, HY - 0.025, -0.04);
    cap0.rotation.y = (sx * Math.PI) / 2;
  }
  // the ringed tail, dark at the tip, curling up behind
  const tail = tailPivot(k, 0.0, -0.1, 1.05);
  k.mesh(new CapsuleGeometry(0.058, 0.2, 6, 14), body, tail, 0, 0.14, 0);
  for (const y of [0.09, 0.165]) k.mesh(new CylinderGeometry(0.061, 0.061, 0.035, 16), dark, tail, 0, y, 0);
  k.mesh(new SphereGeometry(0.06, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), dark, tail, 0, 0.24, 0);

  limbs(k, body, dark, body, dark, { armR: 0.04, legR: 0.049 });
  return {
    ears,
    floaters: [],
    tails: [tail],
    swells: [],
    nose: null,
    face: {
      surface,
      eyeX: 0.105,
      eyeY: HY + 0.01,
      eyeR: 0.043,
      eyeShape: [1, 1.15],
      mouthY: HY - 0.105,
      mouthR: 0.02,
      mouthLift: 0.018,
      cheekX: 0.18,
      cheekY: HY - 0.07,
      browsAlways: false,
    },
    gradient: [],
  };
}

function flowerGeometry(r: number): BufferGeometry {
  const shape = new Shape();
  const N = 5;
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const rr = r * (0.45 + 0.55 * Math.abs(Math.cos((a * N) / 2)));
    const x = Math.cos(a + Math.PI / 2) * rr;
    const y = Math.sin(a + Math.PI / 2) * rr;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const geo = new ExtrudeGeometry(shape, {
    depth: 0.006,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.translate(0, 0, -0.003);
  return geo;
}

function buildPosy(k: BuddyKit): BuiltBody {
  const p = k.palette;
  const prop = p.prop!;
  const body = k.mat(p.body);
  const soft = k.mat(p.soft);
  const accent = k.mat(p.accent);
  const paw = k.mat(p.paw);
  const ink = k.mat(p.ink);
  const petal = k.mat(prop.main);
  const petalAlt = k.mat(prop.alt ?? prop.main);
  const centre = k.mat(prop.trim);
  const leaf = k.mat(prop.extra ?? prop.trim);

  // a round body with a cream tummy
  k.mesh(new SphereGeometry(0.155, 28, 20), body, k.body, 0, 0.055, 0, 'posy:body').scale.set(1, 1.12, 0.92);
  k.detail(new SphereGeometry(0.1, 24, 18), soft, k.body, 0, 0.032, 0.088).scale.set(1, 1.15, 0.5);
  // the round head
  const R = 0.26;
  const ax = R * 1.06;
  const ay = R * 0.96;
  const az = R * 0.97;
  k.mesh(new SphereGeometry(R, 28, 20), body, k.head, 0, HY, 0, 'posy:head').scale.set(1.06, 0.96, 0.97);
  const surface = ellipsoidFront(HY, ax, ay, az);
  // two cream muzzle puffs and a pink button nose that wiggles
  for (const sx of [1, -1]) {
    const puff = new Object3D();
    onFace(puff, surface, sx * 0.028, HY - 0.072, -0.012);
    k.head.add(puff);
    k.detail(new SphereGeometry(0.036, 14, 10), soft, puff, 0, 0, 0).scale.set(1.1, 0.9, 0.7);
  }
  const nose = new Object3D();
  onFace(nose, surface, 0, HY - 0.047, 0.008);
  k.head.add(nose);
  k.detail(new SphereGeometry(0.019, 12, 8), accent, nose, 0, 0, 0).scale.set(1.35, 0.95, 0.8);
  k.detail(new SphereGeometry(0.006, 6, 4), ink, nose, 0.006, 0.005, 0.014);
  // two tall ears, each in two parts so the tip can flop: the right one is folded over a little
  const ears: BuiltBody['ears'] = [];
  const floaters: Object3D[] = [];
  for (const sx of [1, -1]) {
    const pivot = new Object3D();
    pivot.position.set(sx * 0.088, HY + ay - 0.04, -0.02);
    pivot.rotation.z = -sx * 0.16;
    k.head.add(pivot);
    k.mesh(new CapsuleGeometry(0.052, 0.09, 6, 14), body, pivot, 0, 0.075, 0).scale.set(1, 1, 0.5);
    k.detail(new CapsuleGeometry(0.028, 0.09, 4, 10), accent, pivot, 0, 0.08, 0.022).scale.set(1, 1, 0.35);
    const tip = new Object3D();
    tip.position.set(0, 0.138, 0);
    tip.rotation.z = sx > 0 ? -0.08 : 0.75;
    tip.rotation.x = sx > 0 ? 0 : -0.25;
    pivot.add(tip);
    k.mesh(new CapsuleGeometry(0.05, 0.075, 6, 14), body, tip, 0, 0.06, 0).scale.set(1, 1, 0.5);
    k.detail(new CapsuleGeometry(0.026, 0.07, 4, 10), accent, tip, 0, 0.05, 0.021).scale.set(1, 1, 0.35);
    ears.push({ pivot, side: sx });
    floaters.push(tip);
  }
  const flower = flowerGeometry(0.05);
  const ringAt = (a: number, lift: number, node: Object3D): void => {
    const y = 0.165 - Math.cos(a) * 0.04;
    const f = Math.sqrt(Math.max(0.05, 1 - (y / ay) ** 2));
    const x = Math.sin(a) * ax * f;
    const z = Math.cos(a) * az * f;
    _n.set(x / (ax * ax), y / (ay * ay), z / (az * az)).normalize();
    node.position.set(x, HY + y, z).addScaledVector(_n, lift);
    node.quaternion.setFromUnitVectors(Z, _n);
  };
  const angles = [-2.0, -1.32, -0.66, 0, 0.66, 1.32, 2.0];
  angles.forEach((a, i) => {
    const node = new Object3D();
    ringAt(a, 0.012, node);
    k.head.add(node);
    const bloom = k.mesh(flower, i % 2 === 0 ? petal : petalAlt, node, 0, 0, 0, 'posy:crown');
    bloom.rotation.z = i * 0.6;
    k.detail(new SphereGeometry(0.018, 10, 8), centre, node, 0, 0, 0.007).scale.set(1, 1, 0.6);
    if (i < angles.length - 1) {
      // a leaf between each pair, lying along the ring
      const sprig = new Object3D();
      ringAt((a + angles[i + 1]!) / 2, 0.004, sprig);
      k.head.add(sprig);
      k.detail(new SphereGeometry(0.032, 10, 8), leaf, sprig, 0, 0, 0).scale.set(1, 0.42, 0.4);
    }
  });
  // a fluffy cottontail
  const tail = tailPivot(k, 0.02, -0.12, 1.4);
  k.mesh(new SphereGeometry(0.058, 16, 12), soft, tail, 0, 0.035, 0);

  limbs(k, body, paw, body, paw, { armR: 0.04, legR: 0.048, foot: [0.058, 0.04, 0.108] });
  return {
    ears,
    floaters,
    tails: [tail],
    swells: [],
    nose,
    face: {
      surface,
      eyeX: 0.096,
      eyeY: HY + 0.012,
      eyeR: 0.047,
      eyeShape: [1, 1.24],
      mouthY: HY - 0.105,
      mouthR: 0.018,
      mouthLift: 0.004,
      cheekX: 0.165,
      cheekY: HY - 0.055,
      browsAlways: false,
    },
    gradient: [],
  };
}

export const BUDDY_BUILDERS: Readonly<Record<BuddySpecies, (k: BuddyKit) => BuiltBody>> = {
  toffee: buildToffee,
  juniper: buildJuniper,
  nimbus: buildNimbus,
  maple: buildMaple,
  flurry: buildFlurry,
  puddle: buildPuddle,
  smudge: buildSmudge,
  posy: buildPosy,
};
