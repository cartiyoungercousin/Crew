import {
  Box3,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  type Material,
  type MeshToonMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { addOutline, CHARACTER_OUTLINE, outlineMaterial } from '../../scene/style/outline';
import { toonMaterial } from '../../scene/style/toon';
import type { CharacterRig } from '../CharacterRig';
import { ExpressionBlender, type ExpressionTarget } from '../expressions';
import type { RigMetrics } from '../rigMetrics';
import {
  BUDDY_PALETTES,
  BUDDY_TEMPERAMENT,
  type BuddyPalette,
  type BuddySpecies,
  type BuddyTemperament,
} from './buddyLooks';

export interface BuddyRigOptions {
  species: BuddySpecies;
  scale?: number;
  // Lift above the floor (office units).
  heightOffset?: number;
  bubbleAttach?: readonly [number, number, number];
  seed?: number;
}

export const BUDDY_HIPS_Y = 0.22;
/** The centre of the head above the head joint (rig units) */
const HY = 0.2;
export const BUDDY_SEAT_BOOST = 0.38;
/** Thigh thickness below the seated hips (rig units): the seat surface is this far under them */
const SEAT_UNDER_HIPS = 0.065;

const HOVER_STEPS = 4;
const OUTLINE_INK = '#5A4636';
const OUTLINE_HOVER_INK = '#FFFFFF';
const OUTLINE_HOVER_WIDTH = 0.02;

const Z = new Vector3(0, 0, 1);
const _v = new Vector3();
const _n = new Vector3();

/** A small deterministic random source (mulberry32) */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SPECIES_SEED: Readonly<Record<BuddySpecies, number>> = {
  toffee: 0x70ff3e,
  juniper: 0x1a1be8,
  nimbus: 0x41b005,
};

// Where a face feature sits on the front of the head: position and outward normal in head space.
type Surface = (x: number, y: number, out: Vector3, normal: Vector3) => void;

function ellipsoidFront(cy: number, ax: number, ay: number, az: number): Surface {
  return (x, y, out, normal) => {
    const u = x / ax;
    const w = (y - cy) / ay;
    const z = az * Math.sqrt(Math.max(0.02, 1 - u * u - w * w));
    out.set(x, y, z);
    normal.set(x / (ax * ax), (y - cy) / (ay * ay), z / (az * az)).normalize();
  };
}

/** A flat face at depth z */
function flatFront(z: number): Surface {
  return (x, y, out, normal) => {
    out.set(x, y, z);
    normal.copy(Z);
  };
}

interface Eye {
  pivot: Object3D;
  rest: Vector3;
  ball: Mesh;
  arc: Mesh;
  brow: Mesh;
  browRest: Vector3;
  side: number;
}

interface Spring {
  angle: number;
  velocity: number;
}

interface Ear {
  pivot: Object3D;
  restX: number;
  restZ: number;
  side: number;
  twitch: Spring;
}

interface BuiltBody {
  // The things that wobble on springs (ears), left first.
  ears: { pivot: Object3D; side: number }[];
  // things that drift on their own (Nimbus's puffs, Toffee's curl).
  floaters: Object3D[];
  face: {
    surface: Surface;
    eyeX: number;
    eyeY: number;
    eyeR: number;
    /** Eye shape (x, y scale) */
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

export class BuddyRig implements CharacterRig {
  readonly root = new Group();
  readonly height: number;
  readonly scale: number;
  readonly flipXZ = false;
  readonly species: BuddySpecies;
  readonly bubbleOffset: readonly [number, number, number];
  readonly metrics: RigMetrics;
  get boneRoot(): Group {
    return this.root;
  }

  private readonly bones = new Map<string, Object3D>();
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly hulls: Mesh[] = [];
  private readonly palette: BuddyPalette;
  private readonly temper: BuddyTemperament;
  private readonly random: () => number;

  private readonly headPivot = new Object3D();
  /** Carries the torso (on the spine): the breathing squash */
  private readonly bodyPivot = new Object3D();
  private readonly eyes: Eye[] = [];
  private readonly ears: Ear[] = [];
  private readonly floaters: { node: Object3D; rest: Vector3; phase: number }[] = [];
  private mouthSmile!: Mesh;
  private mouthOpen!: Mesh;
  private mouthFrown!: Mesh;
  private readonly cheeks: Mesh[] = [];
  private browsAlways = false;

  private readonly blender = new ExpressionBlender(8);
  private blink = 0;
  private mouth = 0;
  private hover = -1;
  private springsOn = true;
  private time = 0;
  private readonly gazeWant = { x: 0, y: 0 };
  private readonly gaze = { x: 0, y: 0 };
  private looking = false;
  private glanceIn: number;
  private glanceLeft = 0;
  private readonly glanceAt = { x: 0, y: 0 };
  private twitchIn: number;
  private readonly tilt: Spring = { angle: 0, velocity: 0 };
  private readonly splay: Spring = { angle: 0, velocity: 0 };
  private readonly lastHead = new Vector3();
  private hasLastHead = false;

  constructor(options: BuddyRigOptions) {
    this.species = options.species;
    this.palette = BUDDY_PALETTES[options.species];
    this.temper = BUDDY_TEMPERAMENT[options.species];
    this.random = seeded(options.seed ?? SPECIES_SEED[options.species]);
    this.glanceIn = this.between(this.temper.glance);
    this.twitchIn = 2 + this.random() * 4;
    const scale = options.scale ?? 1;
    this.scale = scale;
    this.root.name = `BuddyRig:${options.species}`;

    const hips = this.joint('hips', this.root, 0, BUDDY_HIPS_Y, 0);
    const spine = this.joint('spine', hips, 0, 0.03, 0);
    const chest = this.joint('chest', spine, 0, 0.09, 0);
    const neck = this.joint('neck', chest, 0, 0.09, 0);
    const head = this.joint('head', neck, 0, 0.07, 0);
    this.bodyPivot.name = 'buddy:body';
    spine.add(this.bodyPivot);
    this.headPivot.name = 'buddy:head';
    head.add(this.headPivot);
    for (const [side, sx] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      const upper = this.joint(`${side}UpperArm` as VRMHumanBoneName, chest, sx * 0.13, 0.05, 0);
      const lower = this.joint(`${side}LowerArm` as VRMHumanBoneName, upper, sx * 0.1, 0, 0);
      this.joint(`${side}Hand` as VRMHumanBoneName, lower, sx * 0.09, 0, 0);
      const upperLeg = this.joint(
        `${side}UpperLeg` as VRMHumanBoneName,
        hips,
        sx * 0.075,
        -0.02,
        0,
      );
      const lowerLeg = this.joint(`${side}LowerLeg` as VRMHumanBoneName, upperLeg, 0, -0.08, 0);
      this.joint(`${side}Foot` as VRMHumanBoneName, lowerLeg, 0, -0.08, 0);
    }

    const body =
      options.species === 'toffee'
        ? this.buildToffee()
        : options.species === 'juniper'
          ? this.buildJuniper()
          : this.buildNimbus();
    this.buildFace(body.face);
    for (const e of body.ears) {
      this.ears.push({
        pivot: e.pivot,
        restX: e.pivot.rotation.x,
        restZ: e.pivot.rotation.z,
        side: e.side,
        twitch: { angle: 0, velocity: 0 },
      });
    }
    body.floaters.forEach((node, i) =>
      this.floaters.push({ node, rest: node.scale.clone(), phase: i * 1.7 }),
    );
    if (body.gradient.length > 0) this.paintGradient(body.gradient);

    addOutline(this.root, CHARACTER_OUTLINE);
    this.root.traverse((o) => {
      if (o.userData.isOutline) this.hulls.push(o as Mesh);
    });

    this.root.updateMatrixWorld(true);
    const box = new Box3();
    this.root.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh && !m.userData.isOutline) box.expandByObject(m, false);
    });
    const top = Number.isFinite(box.max.y) ? box.max.y : 1;
    this.root.scale.setScalar(scale);
    this.root.position.y = options.heightOffset ?? 0;
    this.height = top * scale;
    // Labels and bubbles sit on the head bone plus this
    const headY = BUDDY_HIPS_Y + 0.03 + 0.09 + 0.09 + 0.07;
    const attach = options.bubbleAttach ?? [0, 0, 0];
    this.bubbleOffset = [attach[0], attach[1] + Math.max(0, (top - headY) * scale - 0.2), attach[2]];
    // Seat: the stubby thighs drop the hips a little, the raised chair lifts them a lot more
    // (BUDDY_SEAT_BOOST)
    const hipsY = BUDDY_HIPS_Y * scale;
    const thigh = 0.08 * scale;
    const sitDrop = thigh * (1 - Math.cos(1.5)) - BUDDY_SEAT_BOOST * this.height;
    this.metrics = { hipsY, sitDrop, seatY: hipsY - sitDrop - SEAT_UNDER_HIPS * scale };
  }

  private between(range: readonly [number, number]): number {
    return range[0] + this.random() * (range[1] - range[0]);
  }

  private joint(name: VRMHumanBoneName, parent: Object3D, x: number, y: number, z: number): Object3D {
    const o = new Object3D();
    o.name = name;
    o.position.set(x, y, z);
    parent.add(o);
    this.bones.set(name, o);
    return o;
  }

  private mesh(
    geo: BufferGeometry,
    m: Material,
    parent: Object3D,
    x: number,
    y: number,
    z: number,
    name = '',
  ): Mesh {
    this.geometries.push(geo);
    const me = new Mesh(geo, m);
    me.position.set(x, y, z);
    if (name) me.name = name;
    parent.add(me);
    return me;
  }

  // A face detail: no ink outline (it would double every line on the face).
  private detail(
    geo: BufferGeometry,
    m: Material,
    parent: Object3D,
    x: number,
    y: number,
    z: number,
  ): Mesh {
    const me = this.mesh(geo, m, parent, x, y, z);
    me.userData.noOutline = true;
    return me;
  }

  private mat(color: string, vertexColors = false): MeshToonMaterial {
    const m = toonMaterial(vertexColors ? '#ffffff' : color, { unique: true, vertexColors });
    m.name = `buddy:${color}`;
    this.materials.push(m);
    return m;
  }

  private onFace(node: Object3D, surface: Surface, x: number, y: number, lift: number): void {
    surface(x, y, _v, _n);
    node.position.copy(_v).addScaledVector(_n, lift);
    node.quaternion.setFromUnitVectors(Z, _n);
  }

  private limbs(
    arm: Material,
    hand: Material,
    leg: Material,
    foot: Material,
    shape: { armR: number; legR: number; footBox?: boolean },
  ): void {
    for (const [side, sx] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      const upper = this.bones.get(`${side}UpperArm`)!;
      const lower = this.bones.get(`${side}LowerArm`)!;
      const hand0 = this.bones.get(`${side}Hand`)!;
      this.mesh(new SphereGeometry(shape.armR * 1.15, 10, 8), arm, upper, 0, 0, 0);
      const a = this.mesh(
        new CapsuleGeometry(shape.armR, 0.06, 4, 10),
        arm,
        upper,
        sx * 0.05,
        0,
        0,
      );
      a.rotation.z = Math.PI / 2;
      this.mesh(new SphereGeometry(shape.armR * 0.95, 10, 8), arm, lower, 0, 0, 0);
      const f = this.mesh(
        new CapsuleGeometry(shape.armR * 0.9, 0.05, 4, 10),
        arm,
        lower,
        sx * 0.045,
        0,
        0,
      );
      f.rotation.z = Math.PI / 2;
      // the mitten starts inside the forearm's end and is a little fuller than it
      this.mesh(new SphereGeometry(0.05, 12, 10), hand, hand0, sx * 0.018, 0, 0).scale.set(
        1.15,
        1,
        0.9,
      );
      this.mesh(new SphereGeometry(0.02, 8, 6), hand, hand0, sx * 0.005, 0.016, 0.034);

      const upperLeg = this.bones.get(`${side}UpperLeg`)!;
      const lowerLeg = this.bones.get(`${side}LowerLeg`)!;
      const foot0 = this.bones.get(`${side}Foot`)!;
      this.mesh(new CapsuleGeometry(shape.legR, 0.03, 4, 10), leg, upperLeg, 0, -0.04, 0);
      this.mesh(new SphereGeometry(shape.legR * 0.95, 10, 8), leg, lowerLeg, 0, 0, 0);
      this.mesh(new CapsuleGeometry(shape.legR * 0.92, 0.03, 4, 10), leg, lowerLeg, 0, -0.04, 0);
      if (shape.footBox) {
        this.mesh(new RoundedBoxGeometry(0.11, 0.07, 0.15, 3, 0.03), foot, foot0, 0, -0.004, 0.025);
      } else {
        this.mesh(new SphereGeometry(1, 14, 10), foot, foot0, 0, -0.002, 0.026).scale.set(
          0.062,
          0.042,
          0.085,
        );
      }
    }
  }

  private buildToffee(): BuiltBody {
    const p = this.palette;
    const body = this.mat(p.body);
    const soft = this.mat(p.soft);
    const accent = this.mat(p.accent);
    const paw = this.mat(p.paw);
    const ink = this.mat(p.ink);

    // a plump pear of a body with a cream tummy
    this.mesh(new SphereGeometry(0.16, 28, 20), body, this.bodyPivot, 0, 0.055, 0, 'toffee:body').scale.set(
      1,
      1.1,
      0.92,
    );
    this.detail(new SphereGeometry(0.105, 24, 18), soft, this.bodyPivot, 0, 0.03, 0.1).scale.set(
      1,
      1.15,
      0.5,
    );
    // the big round head, a little wider than tall
    const ax = 0.27 * 1.08;
    const ay = 0.27 * 0.94;
    const az = 0.27 * 0.98;
    this.mesh(new SphereGeometry(0.27, 28, 20), body, this.headPivot, 0, HY, 0, 'toffee:head').scale.set(
      1.08,
      0.94,
      0.98,
    );
    // two round ears, set wide on the crown
    const ears: BuiltBody['ears'] = [];
    for (const sx of [1, -1]) {
      const pivot = new Object3D();
      pivot.position.set(sx * 0.175, HY + 0.18, -0.025);
      pivot.rotation.z = -sx * 0.62;
      this.headPivot.add(pivot);
      this.mesh(new SphereGeometry(0.078, 14, 10), body, pivot, 0, 0.045, 0).scale.set(1, 0.92, 0.62);
      this.detail(new SphereGeometry(0.048, 12, 8), accent, pivot, 0, 0.042, 0.03).scale.set(
        1,
        0.92,
        0.45,
      );
      ears.push({ pivot, side: sx });
    }
    // a single soft curl on top (a little tuft that wobbles)
    const curlPivot = new Object3D();
    curlPivot.position.set(0.01, HY + ay - 0.012, 0.03);
    this.headPivot.add(curlPivot);
    const curl = this.mesh(
      new TorusGeometry(0.034, 0.013, 8, 18, Math.PI * 1.35),
      body,
      curlPivot,
      0,
      0.034,
      0,
    );
    // in the side plane: from the front a small tuft, from the side a curl that tips forward
    curl.rotation.set(0, Math.PI / 2, 0);
    // the muzzle: a cream oval with a little button nose
    const muzzle = new Object3D();
    this.onFace(muzzle, ellipsoidFront(HY, ax, ay, az), 0, HY - 0.075, -0.035);
    this.headPivot.add(muzzle);
    this.detail(new SphereGeometry(0.1, 18, 12), soft, muzzle, 0, 0, 0).scale.set(1.2, 0.78, 0.5);
    this.detail(new SphereGeometry(0.022, 10, 8), ink, muzzle, 0, 0.03, 0.05).scale.set(1.35, 0.9, 0.8);

    this.limbs(body, paw, body, paw, { armR: 0.042, legR: 0.052 });
    return {
      ears,
      floaters: [curlPivot],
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

  private buildJuniper(): BuiltBody {
    const p = this.palette;
    const body = this.mat(p.body);
    const soft = this.mat(p.soft);
    const accent = this.mat(p.accent);
    const paw = this.mat(p.paw);

    // a neat rounded block of a body, with an oval mint shirt-front
    this.mesh(new RoundedBoxGeometry(0.29, 0.3, 0.25, 4, 0.08), body, this.bodyPivot, 0, 0.06, 0, 'juniper:body');
    this.detail(new CircleGeometry(0.07, 28), soft, this.bodyPivot, 0, 0.045, 0.1255).scale.set(1, 1.2, 1);
    // the bow tie, on the chest so it follows a lean
    const chest = this.bones.get('chest')!;
    const tie = new Object3D();
    tie.position.set(0, 0.07, 0.125);
    chest.add(tie);
    for (const sx of [1, -1]) {
      const wing = this.mesh(new ConeGeometry(0.03, 0.055, 4), accent, tie, sx * 0.03, 0, 0);
      wing.rotation.set(0, Math.PI / 4, (sx * Math.PI) / 2, 'ZYX');
      wing.scale.set(1, 1, 0.55);
    }
    this.mesh(new SphereGeometry(0.016, 10, 8), accent, tie, 0, 0, 0.006);
    // the head: a rounded block, crisp edges softened just enough
    const w = 0.5;
    const h = 0.42;
    const d = 0.42;
    this.mesh(new RoundedBoxGeometry(w, h, d, 5, 0.12), body, this.headPivot, 0, HY, 0, 'juniper:head');
    // the mint face: two round patches round the eyes and one round the mouth (flat, a graphic
    // mask)
    const faceZ = d / 2 + 0.002;
    for (const sx of [1, -1]) {
      this.detail(new CircleGeometry(0.098, 28), soft, this.headPivot, sx * 0.088, HY + 0.012, faceZ);
    }
    this.detail(new CircleGeometry(0.085, 28), soft, this.headPivot, 0, HY - 0.08, faceZ);
    // two neat pointed ears standing straight up
    const ears: BuiltBody['ears'] = [];
    for (const sx of [1, -1]) {
      const pivot = new Object3D();
      pivot.position.set(sx * 0.16, HY + h / 2 - 0.03, -0.01);
      pivot.rotation.z = -sx * 0.14;
      this.headPivot.add(pivot);
      this.mesh(new ConeGeometry(0.075, 0.2, 16), body, pivot, 0, 0.1, 0).scale.set(1, 1, 0.5);
      this.detail(new ConeGeometry(0.045, 0.13, 12), accent, pivot, 0, 0.08, 0.02).scale.set(1, 1, 0.3);
      ears.push({ pivot, side: sx });
    }
    this.limbs(body, paw, body, body, { armR: 0.04, legR: 0.05, footBox: true });
    // teal cuffs at the wrists
    for (const side of ['left', 'right'] as const) {
      const hand = this.bones.get(`${side}Hand`)!;
      const cuff = this.mesh(new TorusGeometry(0.036, 0.011, 6, 16), accent, hand, 0, 0, 0);
      cuff.rotation.y = Math.PI / 2;
    }
    return {
      ears,
      floaters: [],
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

  private buildNimbus(): BuiltBody {
    const p = this.palette;
    const grad = this.mat(p.body, true);
    const soft = this.mat(p.soft);
    const paw = this.mat(p.paw);
    const gradient: Mesh[] = [];
    const g = (m: Mesh): Mesh => {
      gradient.push(m);
      return m;
    };

    // a soft drop of a body with a pale tummy and a little puff of a tail
    g(this.mesh(new SphereGeometry(0.15, 20, 14), grad, this.bodyPivot, 0, 0.055, 0, 'nimbus:body')).scale.set(
      1,
      1.12,
      0.92,
    );
    this.detail(new SphereGeometry(0.1, 16, 12), soft, this.bodyPivot, 0, 0.03, 0.082).scale.set(1, 1.1, 0.55);
    g(this.mesh(new SphereGeometry(0.055, 12, 10), grad, this.bodyPivot, 0, -0.03, -0.14));
    // the head: a round face with cloud puffs over the top, the sides and the back
    const ax = 0.25 * 1.1;
    const ay = 0.25 * 0.92;
    const az = 0.25 * 0.98;
    g(this.mesh(new SphereGeometry(0.25, 28, 20), grad, this.headPivot, 0, HY, 0, 'nimbus:head')).scale.set(
      1.1,
      0.92,
      0.98,
    );
    const floaters: Object3D[] = [];
    const puff = (r: number, x: number, y: number, z: number): void => {
      const pivot = new Object3D();
      pivot.position.set(x, y, z);
      this.headPivot.add(pivot);
      g(this.mesh(new SphereGeometry(r, 18, 14), grad, pivot, 0, 0, 0));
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
      this.headPivot.add(pivot);
      g(this.mesh(new SphereGeometry(0.075, 14, 10), grad, pivot, 0, 0.04, 0));
      ears.push({ pivot, side: sx });
    }
    this.limbs(grad, paw, grad, paw, { armR: 0.04, legR: 0.05 });
    for (const side of ['left', 'right'] as const) {
      for (const bone of [`${side}UpperArm`, `${side}LowerArm`, `${side}UpperLeg`, `${side}LowerLeg`]) {
        for (const c of this.bones.get(bone)!.children) {
          const m = c as Mesh;
          if (m.isMesh && m.material === grad) gradient.push(m);
        }
      }
    }
    return {
      ears,
      floaters,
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

  private paintGradient(meshes: readonly Mesh[]): void {
    const low = new Color(this.palette.body);
    const high = new Color(this.palette.bodyTop ?? this.palette.body);
    const c = new Color();
    this.root.updateMatrixWorld(true);
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position');
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        const k = Math.min(1, Math.max(0, (_v.y - 0.3) / 0.7));
        c.copy(low).lerp(high, k * k * (3 - 2 * k));
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      m.geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    }
  }

  private buildFace(f: BuiltBody['face']): void {
    const p = this.palette;
    const eyeMat = this.mat(p.eye);
    const shine = this.mat('#ffffff');
    const glow = this.mat(p.eyeGlow);
    const ink = this.mat(p.ink);
    const blush = this.mat(p.blush);
    const mouthIn = this.mat('#6b2a33');
    const tongue = this.mat('#f08a8f');
    const lid = this.temper.lids > 0 ? this.mat(p.lid ?? p.body) : null;
    this.browsAlways = f.browsAlways;
    const r = f.eyeR;
    const [esx, esy] = f.eyeShape;

    for (const side of [1, -1]) {
      const pivot = new Object3D();
      this.onFace(pivot, f.surface, side * f.eyeX, f.eyeY, -r * 0.18);
      this.headPivot.add(pivot);
      const ball = this.detail(new SphereGeometry(r, 18, 14), eyeMat, pivot, 0, 0, 0);
      ball.scale.set(esx, esy, 0.42);
      // a warm glow low in the eye, a big shine and a small one (the shines lean the same way on
      // both eyes)
      this.detail(new SphereGeometry(r * 0.62, 14, 10), glow, ball, 0, -r * 0.42, r * 0.5).scale.set(
        1,
        0.5,
        0.6,
      );
      // (under a sleepy lid the shine sits lower, where the eye shows)
      const shineY = lid ? r * 0.08 : r * 0.4;
      this.detail(new SphereGeometry(r * 0.34, 12, 9), shine, ball, r * 0.32, shineY, r * 0.82);
      this.detail(new SphereGeometry(r * 0.15, 8, 6), shine, ball, -r * 0.3, -r * 0.32, r * 0.86);
      if (lid) {
        // a sleepy upper lid over the top of the eye (Nimbus)
        const cover = this.detail(
          new SphereGeometry(r * 1.08, 18, 8, 0, Math.PI * 2, 0, Math.PI * (0.18 + this.temper.lids)),
          lid,
          ball,
          0,
          0,
          r * 0.02,
        );
        cover.scale.set(1.02, 1, 1.25);
      }
      // the happy eye: an arch (^)
      const arc = this.detail(
        new TorusGeometry(r * 0.82, r * 0.2, 6, 16, Math.PI),
        ink,
        pivot,
        0,
        -r * 0.25,
        r * 0.1,
      );
      arc.scale.set(esx, 0.9, 1);
      arc.visible = false;
      // a brow above it
      const brow = this.detail(new CapsuleGeometry(r * 0.17, r * 0.75, 3, 8), ink, pivot, 0, r * esy * 1.75, 0);
      brow.rotation.z = Math.PI / 2;
      brow.visible = f.browsAlways;
      this.eyes.push({
        pivot,
        rest: pivot.position.clone(),
        ball,
        arc,
        brow,
        browRest: brow.position.clone(),
        side,
      });
      // blush
      const cheek = new Object3D();
      this.onFace(cheek, f.surface, side * f.cheekX, f.cheekY, 0.003);
      this.headPivot.add(cheek);
      const disc = this.detail(new CircleGeometry(r * 0.85, 18), blush, cheek, 0, 0, 0);
      disc.scale.set(1.25, 0.8, 1);
      this.cheeks.push(disc);
    }

    // the mouth: a small smile, an open mouth (surprise, a yawn, a big laugh), a frown
    const mouth = new Object3D();
    this.onFace(mouth, f.surface, 0, f.mouthY, f.mouthLift);
    this.headPivot.add(mouth);
    const mr = f.mouthR;
    this.mouthSmile = this.detail(new TorusGeometry(mr, mr * 0.26, 6, 16, Math.PI), ink, mouth, 0, mr * 0.4, 0);
    this.mouthSmile.rotation.z = Math.PI;
    this.mouthOpen = this.detail(new SphereGeometry(mr * 1.15, 14, 10), mouthIn, mouth, 0, 0, -mr * 0.1);
    this.mouthOpen.scale.set(1, 0.8, 0.35);
    this.detail(new SphereGeometry(mr * 0.62, 10, 8), tongue, this.mouthOpen, 0, -mr * 0.45, mr * 0.55).scale.set(
      1,
      0.6,
      0.6,
    );
    this.mouthOpen.visible = false;
    this.mouthFrown = this.detail(
      new TorusGeometry(mr * 0.8, mr * 0.26, 6, 14, Math.PI),
      ink,
      mouth,
      0,
      -mr * 0.55,
      0,
    );
    this.mouthFrown.visible = false;
  }

  getBone(name: VRMHumanBoneName): Object3D | null {
    return this.bones.get(name) ?? null;
  }

  setBlink(amount: number): void {
    this.blink = Math.min(1, Math.max(0, amount));
  }

  setFace(target: ExpressionTarget): void {
    this.blender.setTarget(target);
  }

  setMouth(amount: number): void {
    this.mouth = Math.min(1, Math.max(0, amount));
  }

  lookAt(world: Vector3 | null): void {
    if (!world) {
      this.looking = false;
      return;
    }
    this.looking = true;
    this.headPivot.updateWorldMatrix(true, false);
    _v.copy(world);
    this.headPivot.worldToLocal(_v);
    _v.y -= HY;
    _v.z -= 0.2;
    const len = _v.length() || 1;
    this.gazeWant.x = Math.max(-1, Math.min(1, (_v.x / len) * 1.6));
    this.gazeWant.y = Math.max(-1, Math.min(1, (_v.y / len) * 1.6));
  }

  setHover(amount: number): void {
    const step = Math.round(Math.min(1, Math.max(0, amount)) * HOVER_STEPS) / HOVER_STEPS;
    if (step === this.hover) return;
    this.hover = step;
    const ink = new Color(OUTLINE_INK).lerp(new Color(OUTLINE_HOVER_INK), step);
    const material = outlineMaterial(
      CHARACTER_OUTLINE + (OUTLINE_HOVER_WIDTH - CHARACTER_OUTLINE) * step,
      step === 0 ? undefined : `#${ink.getHexString()}`,
    );
    for (const hull of this.hulls) hull.material = material;
  }

  setSpringsActive(on: boolean): void {
    this.springsOn = on;
  }

  update(dt: number): void {
    const step = Math.min(0.1, Math.max(0, dt));
    this.blender.update(step);
    this.updateFace(step);
    if (!this.springsOn || step <= 0) return;
    this.time += step;
    this.updateBody(step);
  }

  private updateFace(dt: number): void {
    const b = this.blender;
    const happy = b.get('happy');
    const sad = b.get('sad');
    const surprised = b.get('surprised');
    const angry = b.get('angry');
    const focus = b.get('neutral');
    const thinking = focus > 0.5 && angry > 0.02;

    if (!this.looking) {
      this.glanceIn -= dt;
      if (this.glanceLeft > 0) {
        this.glanceLeft -= dt;
        if (this.glanceLeft <= 0) this.glanceAt.x = this.glanceAt.y = 0;
      } else if (this.glanceIn <= 0) {
        this.glanceIn = this.between(this.temper.glance);
        this.glanceLeft = 0.6 + this.random() * 0.9;
        this.glanceAt.x = (this.random() * 2 - 1) * 0.9;
        this.glanceAt.y = (this.random() * 2 - 1) * 0.45;
      }
      this.gazeWant.x = this.glanceAt.x;
      this.gazeWant.y = this.glanceAt.y;
    }
    let wantX = this.gazeWant.x;
    let wantY = this.gazeWant.y;
    if (thinking) {
      wantX = wantX * 0.4 + 0.55;
      wantY = wantY * 0.3 + 0.6;
    }
    const k = 1 - Math.exp(-14 * dt);
    this.gaze.x += (wantX - this.gaze.x) * k;
    this.gaze.y += (wantY - this.gaze.y) * k;

    const closed = happy > 0.55;
    const open =
      Math.max(0.07, 1 - this.blink * b.blinkRoom()) * (1 + 0.16 * surprised) * (1 - 0.1 * focus);
    for (const eye of this.eyes) {
      eye.pivot.position.set(
        eye.rest.x + this.gaze.x * 0.018,
        eye.rest.y + this.gaze.y * 0.012,
        eye.rest.z,
      );
      eye.ball.visible = !closed;
      eye.arc.visible = closed;
      eye.pivot.scale.set(1 + 0.08 * surprised, closed ? 1 : open, 1);
      const expressive = sad > 0.2 || surprised > 0.25 || angry > 0.02 || focus > 0.6;
      eye.brow.visible = this.browsAlways || expressive;
      eye.brow.position.set(
        eye.browRest.x,
        eye.browRest.y + 0.012 * surprised + 0.004 * sad - 0.006 * Math.min(1, angry * 8),
        eye.browRest.z,
      );
      eye.brow.rotation.z =
        Math.PI / 2 + eye.side * (-0.38 * sad + 0.25 * Math.min(1, angry * 8) * focus);
    }
    for (const cheek of this.cheeks) cheek.scale.setScalar(1 + 0.22 * happy);
    const mouthOpen = Math.max(this.mouth, surprised * 0.75, happy > 0.88 ? 0.55 : 0);
    const showOpen = mouthOpen > 0.14;
    this.mouthOpen.visible = showOpen;
    if (showOpen) this.mouthOpen.scale.set(0.75 + 0.35 * mouthOpen, 0.45 + 0.75 * mouthOpen, 0.35);
    this.mouthFrown.visible = !showOpen && sad >= 0.45;
    this.mouthSmile.visible = !showOpen && sad < 0.45;
    this.mouthSmile.scale.set(1 + 0.4 * happy - 0.25 * focus, 1 + 0.2 * happy, 1);
  }

  private updateBody(dt: number): void {
    const t = this.time;
    const temper = this.temper;
    const b = this.blender;
    const happy = b.get('happy');
    const sad = b.get('sad');
    const surprised = b.get('surprised');

    // breathing squash of the body (volume kept: taller is thinner)
    const breath = Math.sin(t * temper.breathRate) * temper.breath;
    this.bodyPivot.scale.set(1 - breath * 0.5, 1 + breath, 1 - breath * 0.5);

    // the head: its own float (Nimbus), a bounce when happy, a stretch when surprised, a sink when
    // sad
    const hop = happy > 0.3 ? Math.abs(Math.sin(t * 6.5)) * (happy - 0.3) * temper.bounce : 0;
    const float = Math.sin(t * 0.9) * temper.float;
    this.headPivot.position.y = float + hop * 0.02 - sad * 0.012;
    const squash = 1 + breath * 0.35 + hop * 0.06 + surprised * 0.05 - sad * 0.035;
    this.headPivot.scale.set(1 - (squash - 1) * 0.5, squash, 1 - (squash - 1) * 0.5);

    // the head's motion (rig units) swings the ears and tufts
    this.headPivot.getWorldPosition(_v);
    _v.divideScalar(this.scale || 1);
    let speed = 0;
    let rise = 0;
    if (this.hasLastHead) {
      speed = Math.hypot(_v.x - this.lastHead.x, _v.z - this.lastHead.z) / dt;
      rise = (_v.y - this.lastHead.y) / dt;
    }
    this.lastHead.copy(_v);
    this.hasLastHead = true;
    const stiff = temper.stiffness;
    const damp = 2 * Math.sqrt(stiff) * 0.32;
    const tiltWant = Math.min(0.5, speed * 0.25) * temper.wobble + sad * 0.55 - surprised * 0.2;
    const splayWant = Math.max(-0.4, Math.min(0.4, -rise * 0.4)) * temper.wobble + sad * 0.35 - surprised * 0.15;
    spring(this.tilt, tiltWant, stiff, damp, dt);
    spring(this.splay, splayWant, stiff, damp, dt);

    // now and then one ear twitches
    this.twitchIn -= dt;
    if (this.twitchIn <= 0 && this.ears.length > 0) {
      this.twitchIn = 3 + this.random() * 6;
      const ear = this.ears[Math.floor(this.random() * this.ears.length)]!;
      ear.twitch.velocity += (this.random() > 0.5 ? 1 : -1) * 5 * temper.wobble + 3;
    }
    for (const ear of this.ears) {
      spring(ear.twitch, 0, stiff * 1.6, damp * 1.1, dt);
      ear.pivot.rotation.x = ear.restX - this.tilt.angle;
      ear.pivot.rotation.z = ear.restZ - ear.side * (this.splay.angle + ear.twitch.angle * 0.5);
    }
    // the drifting bits: Nimbus's puffs breathe out of step with each other; Toffee's curl bobs on
    // the same springs
    for (const f of this.floaters) {
      const s = 1 + Math.sin(t * 1.3 + f.phase) * 0.035 * temper.wobble;
      f.node.scale.set(f.rest.x * s, f.rest.y * s, f.rest.z * s);
      f.node.rotation.z = -this.splay.angle * 0.8 + Math.sin(t * 1.1 + f.phase) * 0.04;
      f.node.rotation.x = -this.tilt.angle * 0.6;
    }
  }

  dispose(): void {
    for (const hull of this.hulls) hull.geometry.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }
}

function spring(s: Spring, target: number, stiffness: number, damping: number, dt: number): void {
  s.velocity += (stiffness * (target - s.angle) - damping * s.velocity) * dt;
  s.angle += s.velocity * dt;
  if (!Number.isFinite(s.angle) || Math.abs(s.angle) > 3) {
    s.angle = 0;
    s.velocity = 0;
  }
}
