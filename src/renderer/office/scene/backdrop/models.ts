// The 3D models the vignettes' actors use

import {
  Box3,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshToonMaterial,
  Object3D,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type AnimationClip,
  type Material,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { assetLoader, type AssetLoader } from '../../../shared/assets/AssetLoader';
import { toonGradient } from '../style/toon';
import { bar, limbDir, merged, mesh, rotorDisc, rotorMaterialShared, stretch, type Factory } from './procKit';
import { EXTRA_PROC } from './procModels';
import { actorDataOf, type ActorData } from './vignettes/actorData';

export type ModelStatus = 'ready' | 'loading' | 'needs-asset';

export interface ModelInstance {
  /** The group to place: origin on the ground under the model, front along +z, unit scale */
  root: Group;
  clips: Map<string, AnimationClip>;
  procClips: Record<string, (t: number) => void>;
  nodes: Map<string, Object3D>;
  wheels: Object3D[];
  wheelRadius: number;
  wheelSign: 1 | -1;
  // looping locomotion clips that can be driven by the distance travelled: model units per second
  // at rate 1.
  strides: Map<string, number>;
  modelId: string;
}

// (the toolkit these are made from, and the second set of models, are in procKit.ts and
// procModels.ts)

function kiteModel(): ReturnType<Factory> {
  const root = new Group();
  const ink = '#5A4636';
  const hand = new Vector3(0.1, 0.5, 0.14);
  const bridle = new Vector3(0, 1.62, -1.05);
  root.add(bar(hand, bridle, 0.009, ink));
  const kite = new Group();
  kite.position.copy(bridle);
  const rock = new Group();
  kite.add(rock);
  const TILT = 1.15;
  const sail = new Group();
  sail.rotation.x = TILT;
  const wing = (pts: [number, number][], color: string, side: 1 | -1) => {
    const shape = new Shape();
    pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
    shape.closePath();
    const m = mesh(new ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false }), color);
    const g = new Group();
    g.rotation.y = side * 0.38;
    g.add(m);
    return g;
  };
  const w = 0.3;
  const top = 0.5;
  const mid = 0.12;
  const bottom = -0.44;
  sail.add(
    wing(
      [
        [0, top],
        [-w, mid],
        [0, bottom],
      ],
      '#F28B82',
      -1,
    ),
    wing(
      [
        [0, top],
        [0, bottom],
        [w, mid],
      ],
      '#F6D37A',
      1,
    ),
  );
  const spar = mesh(new BoxGeometry(0.018, top - bottom, 0.018), ink);
  spar.position.set(0, (top + bottom) / 2, 0.02);
  sail.add(spar);
  rock.add(sail);
  // the tail hangs from the kite's bottom corner
  const tail = new Group();
  tail.position.set(0, bottom * Math.cos(TILT), bottom * Math.sin(TILT));
  rock.add(tail);
  const bows: Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const b = mesh(new BoxGeometry(0.12, 0.05, 0.016), i % 2 === 0 ? '#74B9E8' : '#F5B5C8');
    b.position.y = -0.1 - i * 0.1;
    tail.add(b);
    bows.push(b);
  }
  root.add(kite);
  return {
    root,
    procClips: {
      fly: (t) => {
        rock.rotation.z = Math.sin(t * 1.3) * 0.15 + Math.sin(t * 2.9) * 0.04;
        rock.rotation.x = Math.sin(t * 0.9 + 1) * 0.07;
        bows.forEach((b, i) => {
          b.position.x = Math.sin(t * 3.4 - i * 0.85) * (0.025 + i * 0.012);
          b.rotation.z = Math.sin(t * 3.4 - i * 0.85 + 0.6) * 0.5;
        });
      },
    },
  };
}

function droneModel(): ReturnType<Factory> {
  const root = new Group();
  const ink = '#5A4636';
  const body = mesh(new BoxGeometry(0.46, 0.13, 0.34), '#FFFDF6');
  body.position.y = 0.44;
  const stripe = mesh(new BoxGeometry(0.47, 0.04, 0.35), '#F28B82');
  stripe.position.y = 0.44;
  const eye = mesh(new SphereGeometry(0.045, 8, 6), '#3A3A4A');
  eye.position.set(0, 0.4, 0.17);
  root.add(body, stripe, eye);
  const rotors: Group[] = [];
  const arms: Mesh[] = [];
  const discs: Mesh[] = [];
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    arms.push(bar(new Vector3(0, 0.46, 0), new Vector3(sx * 0.3, 0.5, sz * 0.24), 0.02, ink));
    const disc = rotorDisc();
    disc.position.set(sx * 0.3, 0.53, sz * 0.24);
    discs.push(disc);
    const rotor = new Group();
    rotor.position.set(sx * 0.3, 0.53, sz * 0.24);
    rotor.add(mesh(new BoxGeometry(0.36, 0.012, 0.04), ink));
    root.add(rotor);
    rotors.push(rotor);
  }
  // the four arms are one mesh and the four faint discs another (they only fade, they need not
  // spin)
  root.add(merged(arms, ink));
  const discMesh = merged(discs, '#8E8579');
  discMesh.material = rotorMaterialShared();
  root.add(discMesh);
  const parcel = new Group();
  parcel.position.y = 0.375;
  const box = mesh(new BoxGeometry(0.26, 0.2, 0.26), '#D9A877');
  box.position.y = -0.22;
  const tape = mesh(new BoxGeometry(0.27, 0.205, 0.05), '#F6EBD8');
  tape.position.y = -0.22;
  const strapL = mesh(new BoxGeometry(0.012, 0.12, 0.012), ink);
  strapL.position.set(-0.09, -0.06, 0);
  const strapR = strapL.clone();
  strapR.position.x = 0.09;
  parcel.add(box, tape, merged([strapL, strapR], ink));
  root.add(parcel);
  return {
    root,
    procClips: {
      fly: (t) => {
        rotors.forEach((r, i) => (r.rotation.y = t * (i % 2 === 0 ? 17 : -17)));
        parcel.rotation.z = Math.sin(t * 2.1) * 0.07;
        parcel.rotation.x = Math.sin(t * 1.6 + 1) * 0.05;
      },
    },
  };
}

function cyclistModel(
  jersey: string,
  frame: string,
  helmet: string,
  // A courier's parcel box on a rear rack (its colour), or none.
  cargo?: string,
): ReturnType<Factory> {
  const root = new Group();
  const ink = '#3D3A46';
  const R = 0.2;
  for (const [name, z] of [
    ['wheel_r', -0.3],
    ['wheel_f', 0.3],
  ] as const) {
    const wheel = new Group();
    wheel.name = name;
    wheel.position.set(0, R, z);
    const tire = mesh(new TorusGeometry(R, 0.022, 6, 22), ink);
    tire.rotation.y = Math.PI / 2;
    wheel.add(tire);
    const spokes: Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const spoke = mesh(new BoxGeometry(0.01, 2 * R - 0.02, 0.01), '#DCD6CC');
      spoke.rotation.x = (i * Math.PI) / 3;
      spokes.push(spoke);
    }
    wheel.add(merged(spokes, '#DCD6CC'));
    root.add(wheel);
  }
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const bb = v(0, 0.17, -0.04);
  const seat = v(0, 0.47, -0.12);
  const head = v(0, 0.51, 0.22);
  const tubes: Mesh[] = [];
  for (const [a, b] of [
    [v(0, R, -0.3), bb],
    [v(0, R, -0.3), seat],
    [bb, seat],
    [seat, head],
    [bb, v(0, 0.47, 0.2)],
    [head, v(0, R, 0.3)],
    [head, v(0, 0.58, 0.2)],
  ] as const) {
    tubes.push(bar(a, b, 0.014, frame));
  }
  // what never moves is baked: the frame is one mesh, handlebar and saddle another
  root.add(merged(tubes, frame));
  const bars = mesh(new BoxGeometry(0.2, 0.018, 0.018), ink);
  bars.position.set(0, 0.58, 0.2);
  const saddle = mesh(new BoxGeometry(0.07, 0.024, 0.15), ink);
  saddle.position.set(0, 0.5, -0.14);
  root.add(merged([bars, saddle], ink));
  if (cargo) {
    // a courier: a rack over the rear wheel with a parcel box strapped on
    const rack = mesh(new BoxGeometry(0.16, 0.012, 0.24), ink);
    rack.position.set(0, 0.5, -0.34);
    const parcel = mesh(new BoxGeometry(0.24, 0.2, 0.26), cargo);
    parcel.position.set(0, 0.61, -0.34);
    const lid = mesh(new BoxGeometry(0.25, 0.035, 0.27), '#FFFDF6');
    lid.position.set(0, 0.72, -0.34);
    root.add(rack, parcel, lid);
  }

  const skin = '#E0A987';
  const hip = v(0, 0.55, -0.14);
  const shoulder = v(0, 0.86, 0.05);
  const body: Mesh[] = [bar(hip, shoulder, 0.062, jersey)];
  const headBall = mesh(new SphereGeometry(0.072, 10, 8), skin);
  headBall.position.set(0, 0.95, 0.1);
  const cap = mesh(new SphereGeometry(0.08, 10, 8), helmet);
  cap.scale.set(1, 0.72, 1.12);
  cap.position.set(0, 0.975, 0.085);
  root.add(headBall, cap);
  for (const s of [-1, 1])
    body.push(bar(v(s * 0.075, 0.83, 0.05), v(s * 0.09, 0.59, 0.2), 0.026, jersey));
  root.add(merged(body, jersey));
  const thighs = [0, 1].map(() => bar(v(0, 0, 0), v(0, 1, 0), 0.036, '#46505E'));
  const shins = [0, 1].map(() => bar(v(0, 0, 0), v(0, 1, 0), 0.028, skin));
  const shoes = [0, 1].map(() => mesh(new BoxGeometry(0.05, 0.035, 0.1), '#F6EBD8'));
  root.add(...thighs, ...shins, ...shoes);
  const H = new Vector3();
  const F = new Vector3();
  const K = new Vector3();
  const P = new Vector3();
  const LEG = 0.25;
  const crank = 0.09;
  const pedal = (t: number) => {
    const angle = t * 8.4;
    for (const i of [0, 1]) {
      const s = i === 0 ? 1 : -1;
      const a = angle + (i === 0 ? 0 : Math.PI);
      P.set(s * 0.08, bb.y + crank * Math.cos(a), bb.z + crank * Math.sin(a));
      shoes[i]!.position.set(P.x, P.y + 0.03, P.z + 0.015);
      H.set(s * 0.05, hip.y, hip.z);
      F.set(P.x, P.y + 0.045, P.z);
      const d = Math.min(H.distanceTo(F), 2 * LEG - 0.004);
      limbDir.subVectors(F, H).normalize();
      // knees bend forward: the perpendicular to the leg in the plane across the bike
      K.set(0, limbDir.z, -limbDir.y).normalize();
      const h = Math.sqrt(Math.max(0, LEG * LEG - (d / 2) * (d / 2)));
      K.multiplyScalar(h)
        .add(H)
        .addScaledVector(limbDir, d / 2);
      stretch(thighs[i]!, H, K);
      stretch(shins[i]!, K, F);
    }
  };
  pedal(0);
  return { root, procClips: { pedal }, wheelRadius: R };
}

const PROC: Record<string, Factory> = {
  duck: () => {
    const root = new Group();
    const body = mesh(new SphereGeometry(0.5, 14, 10), '#E8C547');
    body.scale.set(1, 0.72, 1.3);
    body.position.y = 0.45;
    const head = mesh(new SphereGeometry(0.3, 12, 10), '#E8C547');
    head.position.set(0, 0.95, 0.5);
    const beak = mesh(new ConeGeometry(0.11, 0.3, 8), '#F6B26B');
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.92, 0.85);
    const eyeL = mesh(new SphereGeometry(0.05, 6, 6), '#5A4636');
    eyeL.position.set(-0.13, 1.02, 0.72);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.13;
    root.add(body, head, beak, eyeL, eyeR);
    return {
      root,
      procClips: {
        waddle: (t) => {
          root.rotation.z = Math.sin(t * 7) * 0.14;
        },
      },
    };
  },
  snowman: () => {
    const root = new Group();
    const parts: [number, number, number][] = [
      [0.8, 0.8, 0],
      [0.58, 1.8, 0],
      [0.4, 2.55, 0],
    ];
    for (const [r, y] of parts) {
      const s = mesh(new SphereGeometry(r, 14, 10), '#FFFDF6');
      s.position.y = y;
      root.add(s);
    }
    const nose = mesh(new ConeGeometry(0.07, 0.38, 8), '#F6B26B');
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 2.55, 0.5);
    const hat = mesh(new CylinderGeometry(0.26, 0.3, 0.38, 12), '#5A4636');
    hat.position.y = 3.05;
    const brim = mesh(new CylinderGeometry(0.42, 0.42, 0.06, 12), '#5A4636');
    brim.position.y = 2.87;
    const scarf = mesh(new CylinderGeometry(0.44, 0.44, 0.14, 12), '#EE8FB8');
    scarf.position.y = 2.2;
    root.add(nose, hat, brim, scarf);
    return { root };
  },
  'paper-plane': () => {
    const root = new Group();
    const shape = new Shape();
    shape.moveTo(0, 1.1);
    shape.lineTo(-0.55, -0.9);
    shape.lineTo(0, -0.5);
    shape.lineTo(0.55, -0.9);
    shape.lineTo(0, 1.1);
    const wings = mesh(new ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false }), '#FFFDF6');
    wings.rotation.x = -Math.PI / 2;
    wings.position.y = 0.2;
    const keel = mesh(new BoxGeometry(0.04, 0.3, 1.5), '#DCD6CC');
    keel.position.set(0, 0.1, -0.1);
    root.add(wings, keel);
    return { root };
  },
  bird: () => {
    const root = new Group();
    const ink = '#5A4636';
    const body = mesh(new SphereGeometry(0.13, 8, 6), ink);
    body.scale.set(0.75, 0.7, 1.7);
    body.position.y = 0.5;
    const head = mesh(new SphereGeometry(0.085, 8, 6), ink);
    head.position.set(0, 0.55, 0.26);
    const wingL = new Group();
    const wingR = new Group();
    for (const [w, side] of [
      [wingL, -1],
      [wingR, 1],
    ] as const) {
      // a tapered, slightly swept wing: a long slim box whose outer end trails behind the shoulder
      const blade = mesh(new BoxGeometry(0.78, 0.035, 0.2), ink);
      blade.position.set(side * 0.39, 0, -0.04);
      blade.rotation.y = side * 0.22;
      w.add(blade);
      w.position.set(side * 0.05, 0.52, 0);
      root.add(w);
    }
    root.add(body, head);
    return {
      root,
      procClips: {
        // wings sweep between a high V and a low one, a little faster than a gull
        flap: (t) => {
          const a = 0.2 + Math.sin(t * 10) * 0.62;
          wingL.rotation.z = -a;
          wingR.rotation.z = a;
        },
      },
    };
  },
};

PROC.kite = kiteModel;
PROC.drone = droneModel;
PROC.cyclist = () => cyclistModel('#74B9E8', '#F28B82', '#F6D37A');
PROC['cyclist-b'] = () => cyclistModel('#F5B5C8', '#7CC9A2', '#FFFDF6');
PROC['cyclist-c'] = () => cyclistModel('#F6D37A', '#74B9E8', '#F28B82');
PROC['cyclist-courier'] = () => cyclistModel('#7CC9A2', '#3D3A46', '#FFFDF6', '#D9A877');
// the second set of built-in models (helicopter, swan, rowboat, butterfly...): procModels.ts
Object.assign(PROC, EXTRA_PROC);

export const PROC_IDS: readonly string[] = Object.keys(PROC).map((k) => `proc:${k}`);

interface Prototype {
  scene: Object3D;
  clips: AnimationClip[];
  lift: number;
}

/** How bright a glowing (`lit_*`) material is at full night: above 1 so the bloom picks it up */
const NIGHT_GLOW = 1.5;
const isLit = (name: string): boolean => name.startsWith('lit_');

export class ModelLibrary {
  private readonly protos = new Map<string, Prototype>();
  private readonly tinted = new Map<string, Material>();
  private readonly variants = new Map<string, Material>();
  private readonly lit = new Set<MeshToonMaterial>();
  private night = 0;
  private readonly asked = new Set<string>();
  private manifestKnown = false;

  constructor(
    private readonly loader: Pick<AssetLoader, 'manifest' | 'has' | 'loadGltf'> = assetLoader,
  ) {}

  static idsOf(model: string | string[]): string[] {
    return Array.isArray(model) ? model : [model];
  }

  prepare(ids: Iterable<string>): void {
    const wanted = [...ids].filter((id) => !id.startsWith('proc:') && !this.asked.has(id));
    for (const id of wanted) this.asked.add(id);
    if (wanted.length === 0) return;
    void this.loader.manifest().then(() => {
      this.manifestKnown = true;
      for (const id of wanted) {
        if (!this.loader.has(id)) continue;
        void this.loader.loadGltf(id).then((gltf) => {
          if (!gltf) return;
          const scene = gltf.scene;
          this.convert(scene);
          const box = new Box3().setFromObject(scene);
          const data = actorDataOf(id);
          // wheels turn with the distance travelled (ActorRig), so a clip must not also turn them.
          const clips = data?.wheel
            ? gltf.animations.map((c) => {
                const own = c.clone();
                own.tracks = own.tracks.filter((t) => !/^wheel[-_]/.test(t.name));
                return own;
              })
            : gltf.animations;
          this.protos.set(id, { scene, clips, lift: -box.min.y });
        });
      }
    });
  }

  status(id: string): ModelStatus {
    if (id.startsWith('proc:')) return id.slice(5) in PROC ? 'ready' : 'needs-asset';
    if (this.protos.has(id)) return 'ready';
    if (!this.manifestKnown) return 'loading';
    return this.loader.has(id) ? 'loading' : 'needs-asset';
  }

  readyIds(model: string | string[]): string[] {
    return ModelLibrary.idsOf(model).filter((id) => this.status(id) === 'ready');
  }

  private convert(root: Object3D): void {
    const done = new Map<Material, MeshToonMaterial>();
    root.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.castShadow = false;
      m.receiveShadow = false;
      m.userData.noAO = true;
      const swap = (src: Material): Material => {
        let out = done.get(src);
        if (!out) {
          const s = src as Material & { color?: Color; map?: MeshToonMaterial['map'] };
          out = new MeshToonMaterial({
            color: s.color ? s.color.clone() : new Color('#DCD6CC'),
            map: s.map ?? null,
            gradientMap: toonGradient(),
          });
          out.name = src.name;
          // A translucent part (the UFO's beam, a banner) keeps its opacity and does not write
          // depth.
          if (src.transparent || src.opacity < 1) {
            out.transparent = true;
            out.opacity = src.opacity;
            out.depthWrite = false;
          }
          out.side = src.side;
          // A glowing part (windows, lamps, a flame): emissive in its own colour, scaled by the
          // night.
          if (isLit(src.name)) {
            out.emissive = out.color.clone();
            out.emissiveIntensity = this.night * NIGHT_GLOW;
            out.userData.lit = true;
            this.lit.add(out);
          }
          done.set(src, out);
        }
        return out;
      };
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    });
  }

  private tintedMaterial(src: Material, tint: string): Material {
    const key = `${src.uuid}|${tint}`;
    let out = this.tinted.get(key);
    if (!out) {
      out = src.clone();
      (out as MeshToonMaterial).color.multiply(new Color(tint));
      this.tinted.set(key, out);
    }
    return out;
  }

  private variantMaterial(src: Material, colour: string, variantId: string): Material {
    const key = `${src.uuid}|v:${variantId}`;
    let out = this.variants.get(key);
    if (!out) {
      out = src.clone();
      (out as MeshToonMaterial).color.set(colour);
      this.variants.set(key, out);
    }
    return out;
  }

  setNight(night: number): void {
    if (Math.abs(night - this.night) < 0.002) return;
    this.night = night;
    for (const m of this.lit) m.emissiveIntensity = night * NIGHT_GLOW;
  }

  make(id: string, options: { tint?: string; variant?: string } = {}): ModelInstance | null {
    const root = new Group();
    const clips = new Map<string, AnimationClip>();
    let procClips: ModelInstance['procClips'] = {};
    let procWheelRadius: number | undefined;
    if (id.startsWith('proc:')) {
      const factory = PROC[id.slice(5)];
      if (!factory) return null;
      const made = factory();
      root.add(made.root);
      procClips = made.procClips ?? {};
      procWheelRadius = made.wheelRadius;
    } else {
      const proto = this.protos.get(id);
      if (!proto) return null;
      const copy = cloneSkinned(proto.scene);
      copy.position.y = proto.lift;
      const variant = options.variant
        ? actorDataOf(id)?.variants.find((v) => v.id === options.variant)
        : undefined;
      if (variant && Object.keys(variant.materials).length > 0) {
        const colours = variant.materials;
        const vid = variant.id;
        copy.traverse((o) => {
          const m = o as Mesh;
          if (!m.isMesh) return;
          const swap = (src: Material): Material =>
            colours[src.name] && !isLit(src.name)
              ? this.variantMaterial(src, colours[src.name]!, vid)
              : src;
          m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
        });
      }
      if (options.tint) {
        const tint = options.tint;
        copy.traverse((o) => {
          const m = o as Mesh;
          if (!m.isMesh) return;
          m.material = Array.isArray(m.material)
            ? m.material.map((s) => this.tintedMaterial(s, tint))
            : this.tintedMaterial(m.material, tint);
        });
      }
      root.add(copy);
      for (const clip of proto.clips) clips.set(clip.name, clip);
    }
    const nodes = new Map<string, Object3D>();
    const wheels: Object3D[] = [];
    const data: ActorData | null = actorDataOf(id);
    root.traverse((o) => {
      if (o.name) nodes.set(o.name, o);
      if (/^wheel[-_]/.test(o.name)) wheels.push(o); // wheel-front-left, wheel_fl...
    });
    const strides = new Map<string, number>();
    for (const [name, clip] of Object.entries(data?.clips ?? {})) {
      if (clip.loop && clip.stride && clip.stride > 0) strides.set(name, clip.stride);
    }
    return {
      root,
      clips,
      procClips,
      nodes,
      wheels,
      wheelRadius: procWheelRadius ?? data?.wheel?.radius ?? 0.3,
      wheelSign: data?.wheel?.sign ?? 1,
      strides,
      modelId: id,
    };
  }

  dispose(): void {
    for (const m of this.tinted.values()) m.dispose();
    for (const m of this.variants.values()) m.dispose();
    this.tinted.clear();
    this.variants.clear();
  }
}
