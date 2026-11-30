import {
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  type Object3D,
} from 'three';
import { Batch } from './kitBatch';
import { toonGradient } from '../../office/scene/style/toon';
import { glowLevel } from './ModuleLibrary';
import { TERRAIN_Y } from './moduleIndex';
import { warmRamp } from './warmRamp';
import type { GatePlan, KitPiece } from './grounds';

const STONE = '#D8CCB4';
const STONE_DARK = '#C4B597';
const IRON = '#36302E';
const STEEL = '#5B5F66';
const PAINT = '#F4ECDD';
const LEAF = '#6FAE63';
const ROSE = '#F2A0B6';
const GLOW_DAY = new Color('#EEE6D2');
const GLOW_NIGHT = new Color('#FFD597');
/** How fast a gate swings (fraction of its travel per second) and how far it opens (radians) */
const GATE_RATE = 1.4;
const GATE_OPEN = 1.75;
const GATE_REACH = 2.6;

export type Part = 'stone' | 'stoneDark' | 'iron' | 'steel' | 'paint' | 'leaf' | 'rose' | 'glow';
type B = Batch<Part>;

function bollard(b: B, x: number, z: number, modern: boolean): void {
  const y = TERRAIN_Y;
  if (modern) {
    b.box('steel', x, y + 0.3, z, 0.13, 0.6, 0.13);
    b.box('glow', x, y + 0.5, z, 0.136, 0.08, 0.136);
    b.box('steel', x, y + 0.615, z, 0.15, 0.03, 0.15);
  } else {
    b.cyl('iron', x, y + 0.03, z, 0.09, 0.08, 0.06);
    b.cyl('iron', x, y + 0.24, z, 0.04, 0.035, 0.38);
    b.cyl('glow', x, y + 0.5, z, 0.075, 0.07, 0.14);
    b.cyl('iron', x, y + 0.6, z, 0.1, 0.03, 0.07);
  }
}

function pier(b: B, x: number, z: number, lamp: boolean): void {
  const y = TERRAIN_Y;
  b.box('stoneDark', x, y + 0.1, z, 0.58, 0.2, 0.58);
  b.box('stone', x, y + 0.7, z, 0.48, 1.2, 0.48);
  b.box('stoneDark', x, y + 1.34, z, 0.6, 0.08, 0.6);
  if (lamp) {
    b.box('iron', x, y + 1.41, z, 0.2, 0.06, 0.2);
    b.box('glow', x, y + 1.56, z, 0.16, 0.24, 0.16);
    b.box('iron', x, y + 1.7, z, 0.22, 0.04, 0.22);
    b.cyl('iron', x, y + 1.76, z, 0.03, 0.0, 0.1, 6);
  } else {
    b.box('stone', x, y + 1.44, z, 0.36, 0.12, 0.36);
  }
}

function portico(b: B, x: number, z: number, w: number, d: number, yaw: number): void {
  const y = TERRAIN_Y;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // u along the facade, o out from it toward the street (lot -z)
  const P = (u: number, o: number): [number, number] => [x + c * u - s * o, z - s * u - c * o];
  const [fx, fz] = P(0, d / 2);
  b.box('stone', fx, y + 0.05, fz, w + 0.4, 0.1, d, yaw);
  const top = 6.0;
  for (const u of [-w / 2 + 0.4, -w / 6, w / 6, w / 2 - 0.4]) {
    const [cx, cz] = P(u, d - 0.3);
    b.box('stoneDark', cx, y + 0.22, cz, 0.64, 0.34, 0.64, yaw);
    b.cyl('paint', cx, y + 0.39 + (top - 0.39) / 2, cz, 0.22, 0.18, top - 0.39, 12);
    b.box('stone', cx, y + top + 0.1, cz, 0.62, 0.2, 0.62, yaw);
  }
  // the entablature, from the columns back to the wall
  const [ex, ez] = P(0, d / 2 - 0.05);
  b.box('paint', ex, y + top + 0.5, ez, w + 0.5, 0.6, d + 0.1, yaw);
  b.box('stoneDark', ex, y + top + 0.83, ez, w + 0.7, 0.08, d + 0.3, yaw);
  // the pediment: a stepped triangle on the front, its slopes in two slabs
  const rise = 1.25;
  for (let k = 0; k < 6; k++) {
    const [px, pz] = P(0, d - 0.05);
    b.box(
      'paint',
      px,
      y + top + 0.97 + k * (rise / 6),
      pz,
      (w + 0.4) * (1 - (k + 0.5) / 6),
      rise / 6,
      0.3,
      yaw,
    );
  }
  const slope = Math.atan2(rise, w / 2 + 0.35);
  for (const side of [-1, 1]) {
    const [rx, rz] = P((side * (w + 0.7)) / 4, d / 2);
    b.box(
      'stoneDark',
      rx,
      y + top + 0.92 + rise / 2,
      rz,
      Math.hypot(w / 2 + 0.35, rise) + 0.05,
      0.1,
      d + 0.4,
      yaw,
      -side * slope,
    );
  }
}

/** A painted garden arch */
function arbor(b: B, x: number, z: number, yaw: number): void {
  const y = TERRAIN_Y;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // a point in the arch's frame (u along the fence, v into the garden) in world terms
  const P = (u: number, v: number): [number, number] => [x + c * u + s * v, z - s * u + c * v];
  const half = 0.78;
  const H = 2.05;
  for (const u of [-half, half])
    for (const v of [-0.22, 0.22]) {
      const [px, pz] = P(u, v);
      b.box('paint', px, y + H / 2, pz, 0.09, H, 0.09, yaw);
    }
  // the round top: 9 pieces of a half circle on each face
  const n = 9;
  for (const v of [-0.22, 0.22])
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI;
      const a1 = ((i + 1) / n) * Math.PI;
      const am = (a0 + a1) / 2;
      const u = -Math.cos(am) * half;
      const h = Math.sin(am) * half * 0.55;
      const [px, pz] = P(u, v);
      // the piece's length along the curve, tilted to follow it (the tangent of (-cos a, 0.55 sin
      // a))
      const len = half * (a1 - a0) * Math.hypot(Math.sin(am), 0.55 * Math.cos(am)) * 1.08;
      const roll = Math.atan2(0.55 * Math.cos(am), Math.sin(am));
      b.box('paint', px, y + H + h, pz, len, 0.07, 0.08, yaw, roll);
    }
  // slats across the top
  for (let i = 0; i <= 6; i++) {
    const am = (i / 6) * Math.PI;
    const u = -Math.cos(am) * half;
    const h = Math.sin(am) * half * 0.55;
    const [px, pz] = P(u, 0);
    b.box('paint', px, y + H + h + 0.05, pz, 0.05, 0.04, 0.62, yaw);
  }
  // a climbing rose: leaf clumps up the low-x posts and over the top, flowers among them
  // (deterministic scatter)
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const am = Math.min(Math.PI, t * Math.PI * 1.25);
    const onTop = t > 0.42;
    const u = onTop ? -Math.cos(am) * half : -half;
    const h = onTop ? H + Math.sin(am) * half * 0.55 : 0.4 + (t / 0.42) * (H - 0.4);
    const v = ((i * 37) % 7) / 7 - 0.45;
    const [px, pz] = P(u + ((i * 13) % 5) * 0.02, v * 0.5);
    b.blob('leaf', px, y + h + 0.04, pz, 0.13 + ((i * 7) % 3) * 0.02);
    if (i % 2 === 0) {
      const [rx, rz] = P(u + 0.06, v * 0.5 - 0.08);
      b.blob('rose', rx, y + h + 0.1, rz, 0.055);
    }
  }
  // lattice on the sides: three rails between the post pairs
  for (const u of [-half, half])
    for (const hh of [0.5, 1.1, 1.7]) {
      const [px, pz] = P(u, 0);
      b.box('paint', px, y + hh, pz, 0.04, 0.04, 0.44, yaw);
    }
}

function railing(b: B, x0: number, z0: number, x1: number, z1: number): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.1) return;
  const yaw = -Math.atan2(z1 - z0, x1 - x0);
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const y = TERRAIN_Y;
  b.box('stone', cx, y + 0.22, cz, len, 0.44, 0.3, yaw);
  b.box('stoneDark', cx, y + 0.47, cz, len + 0.02, 0.06, 0.36, yaw);
  b.box('iron', cx, y + 0.58, cz, len, 0.035, 0.035, yaw);
  b.box('iron', cx, y + 1.1, cz, len, 0.04, 0.045, yaw);
  const n = Math.max(1, Math.floor(len / 0.12));
  const dx = (x1 - x0) / len;
  const dz = (z1 - z0) / len;
  for (let i = 0; i <= n; i++) {
    const t = (i / n - 0.5) * (len - 0.06);
    const px = cx + dx * t;
    const pz = cz + dz * t;
    const spear = i % 4 === 0;
    b.box('iron', px, y + (spear ? 0.86 : 0.84), pz, 0.022, spear ? 0.6 : 0.56, 0.022, yaw);
    if (spear) b.cyl('iron', px, y + 1.19, pz, 0.025, 0, 0.09, 4);
  }
}

/** The Tower's iron gate leaf (local: hinge at x = 0, the leaf along +x) */
function ironLeaf(width: number): BufferGeometry | null {
  const b = new Batch<Part>();
  const y = TERRAIN_Y;
  b.box('iron', width / 2, y + 0.12, 0, width, 0.04, 0.04);
  b.box('iron', width / 2, y + 0.62, 0, width, 0.035, 0.035);
  b.box('iron', width / 2, y + 1.28, 0, width, 0.045, 0.045);
  b.box('iron', 0.025, y + 0.72, 0, 0.05, 1.3, 0.05);
  b.box('iron', width - 0.025, y + 0.72, 0, 0.05, 1.3, 0.05);
  const n = Math.round(width / 0.11);
  for (let i = 1; i < n; i++) {
    const x = (i / n) * width;
    b.box('iron', x, y + 0.75, 0, 0.022, 1.26, 0.022);
    b.cyl('iron', x, y + 1.43, 0, 0.026, 0, 0.12, 4);
  }
  return b.take('iron');
}

interface GateRig {
  plan: GatePlan;
  pivot: Group;
  open: number;
  sign: number;
  cx: number;
  cz: number;
}

export class GroundsKit {
  readonly group = new Group();
  private readonly materials: Record<Part, MeshToonMaterial | MeshBasicMaterial>;
  private readonly glow: MeshBasicMaterial;
  private readonly owned: BufferGeometry[] = [];
  private readonly gates: GateRig[] = [];

  constructor(
    pieces: readonly KitPiece[],
    gates: readonly GatePlan[],
    picketLeaf: () => Object3D | null,
  ) {
    this.group.name = 'GroundsKit';
    const toon = (c: string): MeshToonMaterial =>
      warmRamp(new MeshToonMaterial({ color: new Color(c), gradientMap: toonGradient() }));
    this.glow = new MeshBasicMaterial({ color: GLOW_DAY.clone(), toneMapped: false });
    this.glow.name = 'groundsGlow';
    this.materials = {
      stone: toon(STONE),
      stoneDark: toon(STONE_DARK),
      iron: toon(IRON),
      steel: toon(STEEL),
      paint: toon(PAINT),
      leaf: toon(LEAF),
      rose: toon(ROSE),
      glow: this.glow,
    };
    const b = new Batch<Part>();
    for (const p of pieces) {
      if (p.kind === 'bollard') bollard(b, p.x, p.z, p.modern);
      else if (p.kind === 'pier') pier(b, p.x, p.z, p.lamp);
      else if (p.kind === 'arbor') arbor(b, p.x, p.z, p.yaw);
      else if (p.kind === 'portico') portico(b, p.x, p.z, p.w, p.d, p.yaw);
      else railing(b, p.x0, p.z0, p.x1, p.z1);
    }
    for (const mesh of b.bake(this.materials, this.group)) this.owned.push(mesh.geometry);
    for (const plan of gates) {
      const pivot = new Group();
      pivot.position.set(plan.x, 0, plan.z);
      pivot.rotation.y = plan.yaw;
      let leaf: Object3D | null = null;
      if (plan.kind === 'iron') {
        const g = ironLeaf(plan.width);
        if (g) {
          this.owned.push(g);
          const mesh = new Mesh(g, this.materials.iron);
          mesh.castShadow = false;
          mesh.receiveShadow = true;
          leaf = mesh;
        }
      } else {
        leaf = picketLeaf();
        // the kit's leaf is centred on its origin: its hinge edge goes to the pivot
        if (leaf) leaf.position.set(plan.width / 2, TERRAIN_Y, 0);
      }
      if (!leaf) continue;
      pivot.add(leaf);
      this.group.add(pivot);
      // the closed leaf runs along local +x
      const sign = -Math.sin(plan.yaw) * plan.inX - Math.cos(plan.yaw) * plan.inZ >= 0 ? 1 : -1;
      this.gates.push({
        plan,
        pivot,
        open: 0,
        sign,
        cx: plan.x + (Math.cos(plan.yaw) * plan.width) / 2,
        cz: plan.z - (Math.sin(plan.yaw) * plan.width) / 2,
      });
    }
  }

  setNight(night: number): void {
    const g = glowLevel(night);
    this.glow.color
      .copy(GLOW_DAY)
      .lerp(GLOW_NIGHT, Math.min(1, night * 1.4))
      .multiplyScalar(1 + 0.55 * g);
  }

  update(dt: number, viewer: { x: number; z: number } | null): boolean {
    let moving = false;
    for (const g of this.gates) {
      const near = viewer !== null && Math.hypot(viewer.x - g.cx, viewer.z - g.cz) < GATE_REACH;
      const target = near ? 1 : 0;
      if (g.open === target) continue;
      g.open =
        target > g.open
          ? Math.min(1, g.open + GATE_RATE * dt)
          : Math.max(0, g.open - GATE_RATE * dt);
      // ease in and out
      const e = g.open * g.open * (3 - 2 * g.open);
      g.pivot.rotation.y = g.plan.yaw + g.sign * e * GATE_OPEN;
      moving = true;
    }
    return moving;
  }

  describe(): { kind: string; open: number }[] {
    return this.gates.map((g) => ({ kind: g.plan.kind, open: Math.round(g.open * 100) / 100 }));
  }

  dispose(): void {
    for (const g of this.owned) g.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}
