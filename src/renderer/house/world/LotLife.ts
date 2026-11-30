import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  Object3D,
  PlaneGeometry,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Season } from '../../office/scene/backdrop/motion';
import { toonGradient } from '../../office/scene/style/toon';
import { Batch } from './kitBatch';
import { TERRAIN_Y } from './moduleIndex';
import { warmRamp } from './warmRamp';
import {
  BUTTERFLY_COLORS,
  butterflyPose,
  newPose,
  planButterflies,
  type Butterfly,
} from './butterflies';
import {
  BIRD_TINTS,
  flightPose,
  groundPose,
  newBirdPose,
  newFlock,
  planBirds,
  stepFlock,
  type LawnBird,
} from './lawnBirds';
import { mergeParts, type Part as ClutterPart } from '../../office/scene/decor/deskClutter';
import { withGrain, type GrainKind } from './surfaceGrain';
import {
  BIKE_COLORS,
  CAT_COLORS,
  FLOWER_COLORS,
  LEAF_COLORS,
  type LawnSprig,
  type LifePlan,
  type LifeProp,
} from './lifePlan';

/** Animate the laundry, the cat and the moths only while the user is this close (m) */
const LIVE_RANGE = 36;
const SPRIG_RANGE = 80;
/** The butterflies and the sparrows a little larger than life */
const BUTTERFLY_SCALE = 1.35;
const BIRD_SCALE = 1.15;
const LAUNDRY_COLORS =['#F6F4EE', '#9CC8E8', '#F28B82', '#F6C453', '#B9D7A8', '#C7A3E0', '#E8B4A0'];
const SMOKE_DAY = new Color('#F1EEE8');
const SMOKE_NIGHT = new Color('#6B7182');

type Part =
  | 'wood'
  | 'woodDark'
  | 'white'
  | 'rope'
  | 'green'
  | 'blue'
  | 'grey'
  | 'lid'
  | 'steel'
  | 'tyre'
  | 'frame'
  | 'red'
  | 'wicker'
  | 'leaf'
  | 'bloom'
  | 'coat'
  | 'coatLight'
  | 'zinc';

const COLORS: Readonly<Record<Exclude<Part, 'frame' | 'bloom' | 'coat' | 'coatLight'>, string>> = {
  wood: '#B98A5A',
  woodDark: '#7E5A3C',
  white: '#F4ECDD',
  rope: '#E9E2D4',
  green: '#4F8A5B',
  blue: '#4E79B5',
  grey: '#6B6F76',
  lid: '#3F4247',
  steel: '#8E949C',
  tyre: '#2E2B2C',
  red: '#C95B48',
  wicker: '#A87B4F',
  leaf: '#6FAE63',
  zinc: '#9BA7AE',
};
const GRAIN_OF: Partial<Record<Part, GrainKind>> = {
  wood: 'timber',
  woodDark: 'timber',
  wicker: 'timber',
  leaf: 'foliage',
};

const SPRIG_VERTEX_PARS = /* glsl */ `
uniform float uLifeTime;
uniform float uLifeWind;
attribute float aBend;
attribute float aMask;
attribute vec3 aTint;`;
const SPRIG_COLOR = /* glsl */ `
#ifdef USE_COLOR
vColor.rgb = mix( vColor.rgb, vColor.rgb * aTint, aMask );
#endif`;
const SPRIG_PROJECT = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
mvPosition = instanceMatrix * mvPosition;
#endif
vec4 lifeW = modelMatrix * mvPosition;
{
  // a gust that rolls across the lawn (a slow wave along the wind) on a quick flutter of its own per tuft
  float ph = lifeW.x * 0.21 + lifeW.z * 0.13;
  float gust = 0.55 + 0.45 * sin( uLifeTime * 0.7 - ph * 0.9 );
  float sway = ( sin( uLifeTime * 1.9 + ph * 3.1 ) * 0.6 + sin( uLifeTime * 3.3 + ph * 5.7 ) * 0.4 ) * gust;
  float b = aBend * aBend * uLifeWind;
  lifeW.x += sway * b;
  lifeW.z += sway * b * 0.45;
}
mvPosition = viewMatrix * lifeW;
gl_Position = projectionMatrix * mvPosition;`;

function sprigMaterial(time: { value: number }, wind: { value: number }): MeshToonMaterial {
  const m = warmRamp(
    new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient(), side: DoubleSide }),
  );
  const previous = m.onBeforeCompile;
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    previous.call(m, shader, renderer);
    shader.uniforms.uLifeTime = time;
    shader.uniforms.uLifeWind = wind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${SPRIG_VERTEX_PARS}`)
      .replace('#include <color_vertex>', `#include <color_vertex>${SPRIG_COLOR}`)
      .replace('#include <project_vertex>', SPRIG_PROJECT);
  };
  m.customProgramCacheKey = () => 'houseWarmRamp|lotSprig';
  m.name = 'lotSprig';
  return m;
}

class SprigBuilder {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly bend: number[] = [];
  readonly mask: number[] = [];
  tri(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    ca: Color,
    cb: Color,
    cc: Color,
    bend: [number, number, number],
    mask: number,
  ): void {
    this.pos.push(...a, ...b, ...c);
    for (const k of [ca, cb, cc]) this.col.push(k.r, k.g, k.b);
    this.bend.push(...bend);
    this.mask.push(mask, mask, mask);
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    const n = new Float32Array(this.pos.length);
    for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('normal', new BufferAttribute(n, 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aBend', new BufferAttribute(new Float32Array(this.bend), 1));
    g.setAttribute('aMask', new BufferAttribute(new Float32Array(this.mask), 1));
    return g;
  }
}

function tuftGeometry(): BufferGeometry {
  const b = new SprigBuilder();
  const root = new Color('#5E9A55');
  const tip = new Color('#A9D486');
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + (i % 2) * 0.4;
    const lean = 0.04 + (i % 3) * 0.02;
    const h = 0.1 + (i % 3) * 0.035;
    const w = 0.02;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    // blade across the radial direction
    b.tri(
      [-cz * w, 0, cx * w],
      [cz * w, 0, -cx * w],
      [cx * lean, h, cz * lean],
      root,
      root,
      tip,
      [0, 0, 1],
      1,
    );
  }
  return b.geometry();
}

function flowerGeometry(): BufferGeometry {
  const b = new SprigBuilder();
  const stem = new Color('#5E9A55');
  const leaf = new Color('#7DB86A');
  const head = new Color('#FFFFFF');
  const eye = new Color('#E2A93B');
  const h = 0.26;
  const w = 0.008;
  b.tri([-w, 0, 0], [w, 0, 0], [0, h, 0], stem, stem, stem, [0, 0, 1], 0);
  b.tri([0, 0, -w], [0, 0, w], [0, h, 0], stem, stem, stem, [0, 0, 1], 0);
  b.tri([0, 0.03, 0], [0.07, 0.09, 0.02], [0.012, 0.1, 0], leaf, leaf, leaf, [0, 0.15, 0.2], 0);
  b.tri([0, 0.05, 0], [-0.06, 0.12, -0.02], [-0.01, 0.12, 0], leaf, leaf, leaf, [0, 0.25, 0.3], 0);
  const r = 0.045;
  for (let i = 0; i < 5; i++) {
    const a0 = (i / 5) * Math.PI * 2;
    const a1 = a0 + 0.55;
    const a2 = a0 - 0.55;
    b.tri(
      [0, h, 0],
      [Math.cos(a1) * r * 0.7, h + 0.012, Math.sin(a1) * r * 0.7],
      [Math.cos(a0) * r, h + 0.006, Math.sin(a0) * r],
      head,
      head,
      head,
      [1, 1, 1],
      1,
    );
    b.tri(
      [0, h, 0],
      [Math.cos(a0) * r, h + 0.006, Math.sin(a0) * r],
      [Math.cos(a2) * r * 0.7, h + 0.012, Math.sin(a2) * r * 0.7],
      head,
      head,
      head,
      [1, 1, 1],
      1,
    );
  }
  const e = 0.014;
  b.tri([-e, h + 0.016, -e], [e, h + 0.016, -e], [0, h + 0.016, e], eye, eye, eye, [1, 1, 1], 0);
  return b.geometry();
}

// A fallen leaf: a flat diamond lying on the lawn (a shade lighter along its midrib), barely
// stirring
function leafGeometry(): BufferGeometry {
  const b = new SprigBuilder();
  const c = new Color('#FFFFFF');
  const d = new Color('#E6DDD2');
  const y = 0.012;
  const L = 0.07;
  const W = 0.035;
  b.tri([0, y, -L], [W, y + 0.004, 0], [0, y + 0.006, L * 0.9], c, d, c, [0.2, 0.3, 0.2], 1);
  b.tri([0, y, -L], [0, y + 0.006, L * 0.9], [-W, y + 0.004, 0], c, c, d, [0.2, 0.2, 0.3], 1);
  return b.geometry();
}


export function wingGeometry(): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const tri = (a: number[], b: number[], c: number[], ka: number, kb: number, kc: number): void => {
    pos.push(...a, ...b, ...c);
    for (const k of [ka, kb, kc]) col.push(k, k, k);
  };
  const root = [0, 0, 0.004];
  tri(root, [0.04, 0, 0.03], [0.047, 0, 0.004], 1, 0.72, 0.8);
  tri(root, [0.047, 0, 0.004], [0.03, 0, -0.004], 1, 0.8, 0.9);
  const hind = [0, 0, -0.003];
  tri(hind, [0.03, 0, -0.006], [0.022, 0, -0.03], 1, 0.9, 0.74);
  tri(hind, [0.022, 0, -0.03], [0.004, 0, -0.022], 1, 0.74, 0.86);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeVertexNormals();
  return g;
}

export function birdGeometry(): BufferGeometry {
  const parts: ClutterPart[] = [
    { shape: 'ball', dims: [1], scale: [0.034, 0.03, 0.052], at: [0, 0.045, 0], colour: '#8C6B4E' },
    { shape: 'ball', dims: [1], scale: [0.027, 0.022, 0.04], at: [0, 0.037, 0.012], colour: '#DCC7A6' },
    { shape: 'ball', dims: [0.024], at: [0, 0.077, 0.042], colour: '#7A5C44' },
    { shape: 'ball', dims: [0.015], at: [0, 0.071, 0.054], colour: '#CDB89C' },
    { shape: 'cyl', dims: [0.0005, 0.0065, 0.018], at: [0, 0.075, 0.07], rot: [Math.PI / 2, 0, 0], colour: '#3B3330' },
    { shape: 'ball', dims: [0.0045], at: [0.015, 0.082, 0.056], colour: '#1E1A1A' },
    { shape: 'ball', dims: [0.0045], at: [-0.015, 0.082, 0.056], colour: '#1E1A1A' },
    { shape: 'box', dims: [0.026, 0.006, 0.05], at: [0, 0.056, -0.062], rot: [0.35, 0, 0], colour: '#6E5440' },
    { shape: 'cyl', dims: [0.002, 0.002, 0.024], at: [0.01, 0.012, 0.004], colour: '#A87C5C' },
    { shape: 'cyl', dims: [0.002, 0.002, 0.024], at: [-0.01, 0.012, 0.004], colour: '#A87C5C' },
  ];
  return mergeParts(parts, false);
}

const _o = new Object3D();
const _c = new Color();

function sprigs(
  list: readonly LawnSprig[],
  geometry: BufferGeometry,
  material: Material,
  tint: (s: LawnSprig, i: number) => Color,
  name: string,
): InstancedMesh | null {
  if (list.length === 0) {
    geometry.dispose();
    return null;
  }
  const mesh = new InstancedMesh(geometry, material, list.length);
  const tints = new Float32Array(list.length * 3);
  list.forEach((s, i) => {
    _o.position.set(s.x, TERRAIN_Y, s.z);
    _o.rotation.set(0, s.yaw, 0);
    _o.scale.setScalar(s.s);
    _o.updateMatrix();
    mesh.setMatrixAt(i, _o.matrix);
    const t = tint(s, i);
    tints[i * 3] = t.r;
    tints[i * 3 + 1] = t.g;
    tints[i * 3 + 2] = t.b;
  });
  geometry.setAttribute('aTint', new InstancedBufferAttribute(tints, 3));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

interface Cloth {
  /** The peg point on the line (world) and the line's yaw */
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  phase: number;
}

interface Puff {
  x: number;
  y: number;
  z: number;
}

interface CatRig {
  tail: Mesh;
  head: Mesh;
  x: number;
  z: number;
  phase: number;
}

export interface LotLifeExtras {
  /** the tops of the house's chimneys (world metres): smoke rises from them */
  chimneys: readonly { x: number; y: number; z: number }[];
  lamps: readonly { x: number; y: number; z: number }[];
}

export class LotLife {
  readonly group = new Group();
  private readonly time = { value: 0 };
  private readonly wind = { value: 0.035 };
  private readonly sprigMat: MeshToonMaterial;
  private readonly materials: Record<Part, Material>;
  private readonly owned: Material[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly tufts: InstancedMesh | null;
  private readonly flowers: InstancedMesh | null;
  private readonly leaves: InstancedMesh | null;
  private readonly laundry: InstancedMesh | null = null;
  private readonly cloths: Cloth[] = [];
  private readonly smoke: InstancedMesh | null = null;
  private readonly smokeMat: MeshBasicMaterial;
  private readonly puffs: Puff[] = [];
  private readonly moths: InstancedMesh | null = null;
  private readonly mothMat: MeshBasicMaterial;
  // The butterflies (two wing instances each: right, then left) and their plan.
  private readonly butterflies: InstancedMesh | null = null;
  private readonly flyers: Butterfly[];
  private readonly flyPose = newPose();
  private readonly birds: LawnBird[];
  private readonly birdBodies: InstancedMesh | null = null;
  private readonly birdWings: InstancedMesh | null = null;
  private readonly flock = newFlock();
  private readonly birdAt = newBirdPose();
  private readonly birdFly = newBirdPose();
  private readonly lamps: readonly { x: number; y: number; z: number }[];
  private readonly cats: CatRig[] = [];
  private readonly center: { x: number; z: number };
  private night = 0;
  private season: Season | null = null;
  private clock = 0;

  constructor(plan: LifePlan, extras: LotLifeExtras) {
    this.group.name = 'LotLife';
    this.sprigMat = sprigMaterial(this.time, this.wind);
    this.owned.push(this.sprigMat);
    const toon = (c: string, grain?: GrainKind): MeshToonMaterial => {
      const m = warmRamp(new MeshToonMaterial({ color: new Color(c), gradientMap: toonGradient() }));
      if (grain) withGrain(m, grain);
      this.owned.push(m);
      return m;
    };
    const seedOf = plan.props.find((p) => p.kind === 'bike');
    const catOf = plan.props.find((p) => p.kind === 'cat');
    const basketOf = plan.props.find((p) => p.kind === 'basket');
    const mats: Partial<Record<Part, Material>> = {};
    for (const [k, c] of Object.entries(COLORS)) mats[k as Part] = toon(c, GRAIN_OF[k as Part]);
    mats.frame = toon(BIKE_COLORS[seedOf?.kind === 'bike' ? seedOf.c : 0] as string);
    const coat = CAT_COLORS[catOf?.kind === 'cat' ? catOf.c : 0] as string;
    mats.coat = toon(coat);
    mats.coatLight = toon(`#${new Color(coat).lerp(new Color('#FFFFFF'), 0.45).getHexString()}`);
    mats.bloom = toon(FLOWER_COLORS[basketOf?.kind === 'basket' ? basketOf.c : 1] as string);
    this.materials = mats as Record<Part, Material>;

    const tuftTint = (s: LawnSprig): Color =>
      _c.setRGB(0.92 + (s.s - 0.7) * 0.12, 1, 0.9 + ((s.yaw * 7) % 1) * 0.16);
    this.tufts = sprigs(plan.tufts, tuftGeometry(), this.sprigMat, tuftTint, 'LotLife:tufts');
    this.flowers = sprigs(
      plan.flowers,
      flowerGeometry(),
      this.sprigMat,
      (s) => _c.set(FLOWER_COLORS[s.c] ?? '#FFFFFF'),
      'LotLife:flowers',
    );
    this.leaves = sprigs(
      plan.leaves,
      leafGeometry(),
      this.sprigMat,
      (s) => _c.set(LEAF_COLORS[s.c] ?? '#E8963E'),
      'LotLife:leaves',
    );
    for (const m of [this.tufts, this.flowers, this.leaves]) if (m) this.group.add(m);
    if (this.leaves) this.leaves.visible = false;

    const b = new Batch<Part>();
    for (const p of plan.props) this.prop(b, p);
    b.bake(this.materials, this.group, { name: 'LotLife' });
    for (const child of this.group.children)
      if ((child as Mesh).isMesh && child.name.startsWith('LotLife:') && !(child as InstancedMesh).isInstancedMesh)
        this.geometries.push((child as Mesh).geometry);

    if (this.cloths.length) {
      const g = new BoxGeometry(1, 1, 0.012);
      // hung from its top edge: the pivot on the line
      g.translate(0, -0.5, 0);
      this.geometries.push(g);
      const mat = toon('#FFFFFF', 'fabric');
      mat.side = DoubleSide;
      const mesh = new InstancedMesh(g, mat, this.cloths.length);
      const washing = plan.props.find((p) => p.kind === 'washing');
      let seed = washing?.kind === 'washing' ? washing.seed : 1;
      this.cloths.forEach((_, i) => {
        seed = (seed * 16807) % 2147483647;
        mesh.setColorAt(i, _c.set(LAUNDRY_COLORS[seed % LAUNDRY_COLORS.length] as string));
      });
      mesh.name = 'LotLife:laundry';
      mesh.frustumCulled = false;
      this.laundry = mesh;
      this.group.add(mesh);
      this.poseCloths(0, false);
    }

    this.smokeMat = new MeshBasicMaterial({
      color: SMOKE_DAY.clone(),
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      fog: true,
    });
    this.owned.push(this.smokeMat);
    if (extras.chimneys.length) {
      const g = new IcosahedronGeometry(1, 1);
      this.geometries.push(g);
      const per = 7;
      const mesh = new InstancedMesh(g, this.smokeMat, extras.chimneys.length * per);
      for (const c of extras.chimneys) for (let i = 0; i < per; i++) this.puffs.push({ ...c });
      mesh.name = 'LotLife:smoke';
      mesh.frustumCulled = false;
      this.smoke = mesh;
      this.group.add(mesh);
      this.poseSmoke(false);
    }

    this.mothMat = new MeshBasicMaterial({
      color: '#FFF4D6',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      toneMapped: false,
    });
    this.owned.push(this.mothMat);
    this.lamps = extras.lamps;
    if (this.lamps.length) {
      const g = new PlaneGeometry(0.05, 0.035);
      this.geometries.push(g);
      const mesh = new InstancedMesh(g, this.mothMat, this.lamps.length * 5);
      mesh.name = 'LotLife:moths';
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.moths = mesh;
      this.group.add(mesh);
    }

    this.flyers = planButterflies(plan.flowers);
    this.birds = planBirds(plan.tufts);
    const g = this.flyers.length || this.birds.length ? wingGeometry() : null;
    const mat = new MeshBasicMaterial({ color: '#FFFFFF', vertexColors: true, side: DoubleSide, fog: true });
    this.owned.push(mat);
    if (g) this.geometries.push(g);
    if (g && this.flyers.length) {
      const mesh = new InstancedMesh(g, mat, this.flyers.length * 2);
      this.flyers.forEach((b, i) => {
        _c.set(BUTTERFLY_COLORS[b.c] ?? '#FFFFFF');
        mesh.setColorAt(i * 2, _c);
        mesh.setColorAt(i * 2 + 1, _c);
      });
      mesh.name = 'LotLife:butterflies';
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.castShadow = false;
      this.butterflies = mesh;
      this.group.add(mesh);
    }
    if (g && this.birds.length) {
      const body = birdGeometry();
      this.geometries.push(body);
      const bodyMat = warmRamp(new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() }));
      this.owned.push(bodyMat);
      const bodies = new InstancedMesh(body, bodyMat, this.birds.length);
      const wings = new InstancedMesh(g, mat, this.birds.length * 2);
      this.birds.forEach((b, i) => {
        bodies.setColorAt(i, _c.set(BIRD_TINTS[b.c] ?? '#FFFFFF'));
        wings.setColorAt(i * 2, _c.set('#7A5C44'));
        wings.setColorAt(i * 2 + 1, _c);
      });
      for (const [m, name] of [
        [bodies, 'LotLife:birds'],
        [wings, 'LotLife:birdWings'],
      ] as const) {
        m.name = name;
        m.frustumCulled = false;
        m.visible = false;
        m.castShadow = false;
        this.group.add(m);
      }
      this.birdBodies = bodies;
      this.birdWings = wings;
    }

    const all = [...plan.tufts, ...plan.props];
    this.center = all.length
      ? {
          x: all.reduce((s, p) => s + p.x, 0) / all.length,
          z: all.reduce((s, p) => s + p.z, 0) / all.length,
        }
      : { x: 0, z: 0 };
  }

  private prop(b: Batch<Part>, p: LifeProp): void {
    const y0 = TERRAIN_Y;
    if (p.kind === 'basket') {
      const by = p.top - 0.62;
      b.cyl('rope', p.x, (p.top + by + 0.18) / 2, p.z, 0.006, 0.006, p.top - by - 0.18, 4);
      b.cyl('wicker', p.x, by, p.z, 0.09, 0.15, 0.14, 10);
      b.blob('leaf', p.x, by + 0.08, p.z, 0.14, 0.45);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        b.blob('bloom', p.x + Math.cos(a) * 0.11, by + 0.12 + (i % 2) * 0.025, p.z + Math.sin(a) * 0.11, 0.03);
      }
      // trailing greenery over the rim
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.4;
        b.blob('leaf', p.x + Math.cos(a) * 0.14, by - 0.06 - (i % 2) * 0.05, p.z + Math.sin(a) * 0.14, 0.035, 2);
      }
      return;
    }
    const c = Math.cos(p.yaw);
    const s = Math.sin(p.yaw);
    const at = (u: number, v: number): [number, number] => [p.x + c * u + s * v, p.z - s * u + c * v];
    const box = (part: Part, u: number, y: number, v: number, w: number, h: number, d: number, yaw = 0, roll = 0, pitch = 0): void => {
      const [x, z] = at(u, v);
      b.box(part, x, y0 + y, z, w, h, d, p.yaw + yaw, roll, pitch);
    };
    switch (p.kind) {
      case 'washing': {
        const half = p.len / 2;
        for (const u of [-half, half]) {
          box('white', u, 1.0, 0, 0.08, 2.0, 0.08);
          box('white', u, 1.96, 0, 0.08, 0.06, 0.7);
          box('woodDark', u, 0.03, 0, 0.18, 0.06, 0.18);
        }
        for (const v of [-0.28, 0.28]) box('rope', 0, 1.92, v, p.len, 0.012, 0.012);
        // the laundry on the two lines: towels, shirts, a sheet, socks
        let seed = p.seed;
        for (const v of [-0.28, 0.28]) {
          let u = -half + 0.25;
          while (u < half - 0.35) {
            seed = (seed * 16807) % 2147483647;
            const kind = seed % 4;
            const w = kind === 0 ? 0.55 : kind === 1 ? 0.45 : kind === 2 ? 0.9 : 0.14;
            const h = kind === 0 ? 0.7 : kind === 1 ? 0.6 : kind === 2 ? 0.95 : 0.22;
            if (u + w > half - 0.15) break;
            const [x, z] = at(u + w / 2, v);
            this.cloths.push({ x, y: y0 + 1.915, z, yaw: p.yaw, w, h, phase: (seed % 1000) / 160 });
            // pegs
            for (const pu of [u + 0.04, u + w - 0.04]) box('wood', pu, 1.93, v, 0.018, 0.05, 0.022);
            u += w + 0.12 + (seed % 7) * 0.02;
          }
        }
        return;
      }
      case 'bins': {
        const colors: Part[] = ['green', 'blue', 'grey'];
        for (let i = 0; i < p.n; i++) {
          const u = (i - (p.n - 1) / 2) * 0.66;
          const part = colors[i % colors.length] as Part;
          box(part, u, 0.5, 0, 0.56, 0.92, 0.66);
          box('lid', u, 0.975, 0.02, 0.6, 0.05, 0.72);
          // the handle at the back, the wheels
          box('lid', u, 0.9, -0.36, 0.44, 0.04, 0.05);
          for (const s2 of [-0.22, 0.22]) {
            const [x, z] = at(u + s2, -0.3);
            b.log('tyre', x, y0 + 0.09, z, 0.09, 0.06, p.yaw, 10);
          }
          // a recycling mark, a house number
          box('white', u, 0.62, 0.333, 0.18, 0.18, 0.004);
        }
        return;
      }
      case 'bike': {
        // leaning a little on the fence (a roll about its own length)
        const lean = -0.12;
        const wheel = (u: number): void => {
          // a tyre as a ring of short logs, spokes as two crossed bars
          const r = 0.33;
          const n = 14;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const yy = 0.34 + Math.sin(a) * r;
            const uu = Math.cos(a) * r;
            const [wx, wz] = at(u + uu, Math.sin(lean) * yy);
            b.box('tyre', wx, y0 + yy * Math.cos(lean), wz, 0.16, 0.035, 0.035, p.yaw, a + Math.PI / 2, lean);
          }
          box('steel', u, 0.34, Math.sin(lean) * 0.34, 0.6, 0.012, 0.012, 0, 0.6, lean);
          box('steel', u, 0.34, Math.sin(lean) * 0.34, 0.6, 0.012, 0.012, 0, -0.6, lean);
        };
        wheel(-0.52);
        wheel(0.52);
        const lv = (y: number): number => Math.sin(lean) * y;
        // the frame: down tube, top tube, seat tube, stays, fork
        box('frame', 0.05, 0.6, lv(0.6), 0.62, 0.035, 0.035, 0, -0.55, lean);
        box('frame', 0.02, 0.78, lv(0.78), 0.56, 0.035, 0.035, 0, 0.05, lean);
        box('frame', -0.22, 0.58, lv(0.58), 0.035, 0.5, 0.035, 0, 0.3, lean);
        box('frame', -0.38, 0.36, lv(0.36), 0.32, 0.03, 0.03, 0, 0.05, lean);
        box('frame', -0.38, 0.55, lv(0.55), 0.38, 0.03, 0.03, 0, 0.7, lean);
        box('frame', 0.44, 0.58, lv(0.58), 0.035, 0.5, 0.035, 0, -0.25, lean);
        // saddle, handlebars, a basket on the front
        box('tyre', -0.3, 0.88, lv(0.88), 0.22, 0.05, 0.1, 0, 0, lean);
        box('steel', 0.38, 0.92, lv(0.92), 0.04, 0.04, 0.5, 0, 0, lean);
        box('tyre', 0.38, 0.92, lv(0.92) + 0.24, 0.05, 0.05, 0.1, 0, 0, lean);
        box('tyre', 0.38, 0.92, lv(0.92) - 0.24, 0.05, 0.05, 0.1, 0, 0, lean);
        box('wicker', 0.6, 0.86, lv(0.86), 0.28, 0.18, 0.32, 0, 0, lean);
        return;
      }
      case 'tools': {
        // leaning on the back fence (local +z): the tops rest on its rail, the heads on the grass a
        // stride out
        const lean = 0.32;
        const f = 0.45;
        box('wood', -0.3, 0.75, f - 0.24, 0.035, 1.5, 0.035, 0, 0, lean);
        box('steel', -0.3, 0.06, f - 0.47, 0.42, 0.04, 0.06, 0, 0, lean);
        for (let i = 0; i < 6; i++) box('steel', -0.48 + i * 0.07, 0.02, f - 0.49, 0.012, 0.08, 0.012, 0, 0, lean);
        box('wood', 0.05, 0.62, f - 0.2, 0.035, 1.1, 0.035, 0.1, 0, lean);
        box('steel', 0.05, 0.1, f - 0.39, 0.2, 0.26, 0.02, 0.1, 0, lean);
        box('woodDark', 0.05, 1.2, f - 0.02, 0.14, 0.04, 0.04, 0.1, 0, lean);
        // the watering can beside them
        const [wx, wz] = at(0.55, -0.3);
        b.cyl('zinc', wx, y0 + 0.13, wz, 0.12, 0.11, 0.26, 10);
        box('zinc', 0.55, 0.22, -0.48, 0.035, 0.035, 0.32, 0, 0, 0.9);
        box('zinc', 0.55, 0.3, -0.3, 0.16, 0.025, 0.025);
        return;
      }
      case 'barrow': {
        box('red', 0.1, 0.42, 0, 0.75, 0.05, 0.56);
        box('red', 0.1, 0.55, 0.27, 0.8, 0.26, 0.03, 0, 0, 0.25);
        box('red', 0.1, 0.55, -0.27, 0.8, 0.26, 0.03, 0, 0, -0.25);
        // the end walls flare out, like the sides
        box('red', 0.5, 0.55, 0, 0.03, 0.26, 0.56, 0, -0.35);
        box('red', -0.28, 0.55, 0, 0.03, 0.26, 0.56, 0, 0.35);
        // a load of soil
        box('woodDark', 0.1, 0.5, 0, 0.66, 0.12, 0.46);
        // the frame: two handles from the grips down to the axle, a leg under each, a strut up to
        // the tray, the axle
        for (const v of [-0.22, 0.22]) {
          box('steel', -0.05, 0.335, v, 1.38, 0.035, 0.035, 0, -0.24);
          box('steel', -0.3, 0.2, v, 0.035, 0.4, 0.035);
          box('steel', 0.55, 0.3, v, 0.03, 0.28, 0.03, 0, 0.5);
        }
        box('steel', 0.62, 0.17, 0, 0.03, 0.03, 0.46);
        const [tx, tz] = at(0.62, 0);
        b.log('tyre', tx, y0 + 0.17, tz, 0.17, 0.08, p.yaw + Math.PI / 2, 12);
        return;
      }
      case 'cat': {
        // a cat loaf: body, head, ears; the tail and the head move (built on their own below)
        const y = p.y;
        box('coat', 0, y + 0.09, 0, 0.34, 0.17, 0.2);
        box('coatLight', 0.02, y + 0.07, 0.0, 0.26, 0.11, 0.21);
        const head = new Mesh(new BoxGeometry(0.15, 0.13, 0.15), this.materials.coat);
        const ear = new BoxGeometry(0.04, 0.06, 0.03);
        ear.rotateZ(0.2);
        for (const s2 of [-0.045, 0.045]) {
          const e = new Mesh(ear, this.materials.coat);
          e.position.set(0.0, 0.085, s2);
          head.add(e);
        }
        const eyes = new BoxGeometry(0.005, 0.016, 0.1);
        const eyeMesh = new Mesh(eyes, this.materials.tyre);
        eyeMesh.position.set(0.076, 0.012, 0);
        head.add(eyeMesh);
        this.geometries.push(head.geometry, ear, eyes);
        const [hx, hz] = at(0.2, 0);
        head.position.set(hx, y0 + y + 0.17, hz);
        head.rotation.y = p.yaw;
        const tailGeo = new BoxGeometry(0.28, 0.04, 0.04);
        tailGeo.translate(-0.14, 0, 0);
        this.geometries.push(tailGeo);
        const tail = new Mesh(tailGeo, this.materials.coat);
        const [tx, tz] = at(-0.16, 0.04);
        tail.position.set(tx, y0 + y + 0.05, tz);
        tail.rotation.set(0, p.yaw + 0.5, 0);
        for (const m of [head, tail]) {
          m.castShadow = false;
          m.name = 'LotLife:cat';
          this.group.add(m);
        }
        this.cats.push({ head, tail, x: p.x, z: p.z, phase: p.yaw * 3 });
        return;
      }
    }
  }

  private poseCloths(t: number, moving: boolean): void {
    const mesh = this.laundry;
    if (!mesh) return;
    this.cloths.forEach((cl, i) => {
      const swing = moving
        ? Math.sin(t * 1.3 + cl.phase) * 0.16 + Math.sin(t * 2.9 + cl.phase * 1.7) * 0.06
        : 0.05;
      _o.position.set(cl.x, cl.y, cl.z);
      _o.rotation.set(swing, cl.yaw, 0, 'YXZ');
      _o.scale.set(cl.w, cl.h, 1);
      _o.updateMatrix();
      mesh.setMatrixAt(i, _o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  private poseSmoke(moving: boolean): void {
    const mesh = this.smoke;
    if (!mesh) return;
    const per = 7;
    const t = moving ? this.clock : 3.1;
    this.puffs.forEach((p, i) => {
      const k = ((t * 0.16 + (i % per) / per) % 1 + 1) % 1;
      const rise = k * 3.8;
      const drift = k * k * 2.2;
      const r = 0.2 + k * 0.62;
      // swell, then thin away to nothing
      const s = r * Math.min(1, k * 6) * (1 - Math.pow(k, 3));
      const wob = Math.sin(t * 0.9 + i * 1.7) * 0.12 * k;
      _o.position.set(p.x + drift + wob, p.y + 0.15 + rise, p.z + drift * 0.35);
      _o.rotation.set(0, 0, 0);
      _o.scale.setScalar(Math.max(0.001, s));
      _o.updateMatrix();
      mesh.setMatrixAt(i, _o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  private poseMoths(): void {
    const mesh = this.moths;
    if (!mesh) return;
    const t = this.clock;
    this.lamps.forEach((l, li) => {
      for (let k = 0; k < 5; k++) {
        const i = li * 5 + k;
        const ph = i * 2.39;
        const r = 0.22 + 0.12 * Math.sin(t * 1.3 + ph);
        const a = t * (2.2 + (k % 3) * 0.7) + ph;
        _o.position.set(
          l.x + Math.cos(a) * r + Math.sin(t * 7 + ph) * 0.03,
          l.y + Math.sin(t * 1.7 + ph) * 0.18 + Math.sin(t * 11 + ph) * 0.02,
          l.z + Math.sin(a) * r,
        );
        _o.rotation.set(Math.sin(t * 23 + ph) * 0.9, a, 0);
        _o.scale.setScalar(1);
        _o.updateMatrix();
        mesh.setMatrixAt(i, _o.matrix);
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  private poseBirds(viewer: { x: number; z: number } | null, reduced: boolean): void {
    const bodies = this.birdBodies;
    const wings = this.birdWings;
    if (!bodies || !wings) return;
    // (reduced motion: they stand still where they are and never take off)
    const s = reduced ? 0 : stepFlock(this.flock, this.birds, this.clock, viewer);
    const t = reduced ? 0 : this.clock;
    const g = this.birdAt;
    const f = this.birdFly;
    _o.rotation.order = 'YXZ';
    this.birds.forEach((b, i) => {
      groundPose(b, t, g);
      let p = g;
      if (s > 0) {
        p = flightPose(g, this.flock.ax, this.flock.az, s, this.clock + i * 0.37, f);
        p.y += g.y * (1 - s);
      }
      const gone = s >= 1;
      _o.position.set(p.x, TERRAIN_Y + p.y, p.z);
      _o.rotation.set(p.pitch, p.yaw, 0);
      _o.scale.setScalar(gone ? 0 : BIRD_SCALE);
      _o.updateMatrix();
      bodies.setMatrixAt(i, _o.matrix);
      for (let w = 0; w < 2; w++) {
        const side = w === 0 ? 1 : -1;
        const show = p.flying > 0 && !gone;
        _o.position.set(p.x, TERRAIN_Y + p.y + 0.055, p.z);
        _o.rotation.set(p.pitch, p.yaw, p.flap * side);
        const ws = show ? 1.6 * BIRD_SCALE : 0;
        _o.scale.set(side * ws, ws, ws);
        _o.updateMatrix();
        wings.setMatrixAt(i * 2 + w, _o.matrix);
      }
    });
    _o.rotation.order = 'XYZ';
    _o.scale.set(1, 1, 1);
    bodies.instanceMatrix.needsUpdate = true;
    wings.instanceMatrix.needsUpdate = true;
  }

  private poseButterflies(): void {
    const mesh = this.butterflies;
    if (!mesh) return;
    const p = this.flyPose;
    this.flyers.forEach((b, i) => {
      butterflyPose(b, this.clock, p);
      for (let w = 0; w < 2; w++) {
        const side = w === 0 ? 1 : -1;
        _o.position.set(p.x, TERRAIN_Y + p.y, p.z);
        // the wing's hinge runs along the body (local z)
        _o.rotation.set(0, p.yaw, p.flap * side);
        _o.scale.set(side * BUTTERFLY_SCALE, BUTTERFLY_SCALE, BUTTERFLY_SCALE);
        _o.updateMatrix();
        mesh.setMatrixAt(i * 2 + w, _o.matrix);
      }
    });
    _o.scale.set(1, 1, 1);
    mesh.instanceMatrix.needsUpdate = true;
  }

  setNight(night: number): void {
    this.night = night;
    this.smokeMat.color.copy(SMOKE_DAY).lerp(SMOKE_NIGHT, Math.min(1, night));
  }

  setSeason(season: Season | null): void {
    this.season = season;
    if (this.leaves) this.leaves.visible = season === 'autumn';
    if (this.flowers) this.flowers.visible = season !== 'winter';
  }

  update(dt: number, viewer: { x: number; z: number } | null, reduced: boolean): void {
    this.clock += dt;
    this.time.value = this.clock;
    this.wind.value = reduced ? 0 : this.season === 'winter' ? 0.02 : 0.035;
    const d = viewer ? Math.hypot(viewer.x - this.center.x, viewer.z - this.center.z) : 0;
    const far = viewer !== null && d > SPRIG_RANGE;
    for (const m of [this.tufts, this.flowers]) if (m) m.visible = !far && (m !== this.flowers || this.season !== 'winter');
    if (this.leaves) this.leaves.visible = !far && this.season === 'autumn';
    const live = viewer !== null && d < LIVE_RANGE + 20 && !reduced;
    if (live) {
      this.poseCloths(this.clock, true);
      for (const cat of this.cats) {
        const t = this.clock + cat.phase;
        cat.tail.rotation.z = 0.25 + Math.sin(t * 1.6) * 0.18;
        cat.tail.rotation.x = Math.sin(t * 0.8) * 0.25;
        // now and then it looks up and round
        const look = Math.max(0, Math.sin(t * 0.21)) ** 6;
        cat.head.rotation.x = Math.sin(t * 0.37) * 0.5 * look;
      }
    }
    if (this.smoke) this.poseSmoke(!reduced);
    if (this.moths) {
      const near =
        viewer !== null && this.lamps.some((l) => Math.hypot(viewer.x - l.x, viewer.z - l.z) < LIVE_RANGE);
      this.moths.visible = this.night > 0.45 && near && !reduced;
      if (this.moths.visible) this.poseMoths();
    }
    if (this.butterflies) {
      this.butterflies.visible = live && this.night < 0.35 && this.season !== 'winter';
      if (this.butterflies.visible) this.poseButterflies();
    }
    if (this.birdBodies && this.birdWings) {
      // by day, while the user is about (they keep pottering when motion is reduced, just without
      // moving)
      const seen = viewer !== null && d < LIVE_RANGE + 20 && this.night < 0.35;
      this.birdBodies.visible = this.birdWings.visible = seen;
      if (seen) this.poseBirds(viewer, reduced);
    }
  }

  describe(): { tufts: number; flowers: number; leaves: number; props: string[]; cloths: number } {
    return {
      tufts: this.tufts?.count ?? 0,
      flowers: this.flowers?.count ?? 0,
      leaves: this.leaves?.count ?? 0,
      props: this.cats.length ? ['cat'] : [],
      cloths: this.cloths.length,
    };
  }

  dispose(): void {
    for (const m of [
      this.tufts,
      this.flowers,
      this.leaves,
      this.laundry,
      this.smoke,
      this.moths,
      this.butterflies,
      this.birdBodies,
      this.birdWings,
    ])
      m?.dispose();
    for (const m of [this.tufts, this.flowers, this.leaves]) m?.geometry.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.owned) m.dispose();
    this.group.removeFromParent();
  }
}
