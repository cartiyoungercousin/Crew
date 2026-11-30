// Shared parts of the plant pieces (Cosmetics v2)

import {
  BackSide,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toneOf } from '@shared/roomStyle/palette';
import { toonMaterial } from '../../style/toon';
import { ball, cyl, lathe, tones, type ItemMotion, type ProcCtx } from './kit';

export type Paint = string | Material;

export const GREENS = {
  leaf: '#6FA874',
  leafDark: '#4E8660',
  leafDeep: '#3E7052',
  leafLight: '#93C28E',
  leafLime: '#9DBF6A',
  sage: '#8FA98A',
  silver: '#A9B995',
  stem: '#5F9466',
  soil: '#4A3A30',
  moss: '#7C9A5A',
  mossDark: '#5E7E46',
  stone: '#A39A8E',
  stoneDark: '#7E766C',
} as const;

/** 0 for reduced motion, a half for the lean ladder step, 1 for full */
export const swayK = (motion: ItemMotion): number => (motion === 'still' ? 0 : motion === 'lean' ? 0.5 : 1);

// A tiny slow sway of a group about its own origin (rotation about x and z, radians).
export function sway(o: Object3D, t: number, motion: ItemMotion, amp: number, speed = 0.8, phase = 0): void {
  const k = swayK(motion);
  o.rotation.z = Math.sin(t * speed + phase) * amp * k;
  o.rotation.x = Math.sin(t * speed * 0.78 + phase + 1.3) * amp * 0.8 * k;
}

export type Profile = 'sword' | 'lance' | 'ovate' | 'strap' | 'grass' | 'paddle' | 'heart' | 'needle' | 'petal';

// how the width swells from the base and falls to the tip: s^a * (1 - s)^b, normalised so the
// widest point is 1
const BETA: Record<Profile, readonly [number, number]> = {
  sword: [0.3, 1.2],
  lance: [0.7, 1.0],
  ovate: [0.5, 0.8],
  strap: [0.3, 0.5],
  grass: [0.12, 0.8],
  paddle: [0.5, 0.45],
  heart: [0.4, 0.85],
  needle: [0.25, 0.6],
  petal: [0.6, 0.5],
};

export interface BladeShape {
  len: number;
  wid: number;
  pitch?: number;
  bend?: number;
  profile?: Profile;
  fold?: number;
  segs?: number;
  base?: number;
  lobe?: number;
  lift?: number;
  curve?: number;
  // The slab thickness behind the leaf face (m)
  thick?: number;
  notch?: number;
}

const blades = new Map<string, BufferGeometry>();

function bladeGeometry(o: BladeShape): BufferGeometry {
  const len = o.len;
  const wid = o.wid;
  const pitch = o.pitch ?? 0.3;
  const bend = o.bend ?? 0.4;
  const profile = o.profile ?? 'lance';
  const fold = o.fold ?? 0.25;
  const S = o.segs ?? 5;
  const base = o.base ?? 0;
  const lobe = o.lobe ?? 0;
  const lift = o.lift ?? 0;
  const curve = o.curve ?? 1.3;
  const thick = o.thick ?? 0.004;
  const notch = o.notch ?? 0;
  const key = [len, wid, pitch, bend, profile, fold, S, base, lobe, lift, curve, thick, notch].join('|');
  const hit = blades.get(key);
  if (hit) return hit;

  const [a, b] = BETA[profile];
  const peak = Math.pow(a / (a + b), a) * Math.pow(b / (a + b), b);
  const widthAt = (s: number): number => {
    let w = (Math.pow(s, a) * Math.pow(1 - s, b)) / peak;
    if (base > 0) w = Math.max(w, base * Math.max(0, 1 - s * 4));
    return w * wid;
  };
  const theta = (s: number): number => pitch + bend * Math.pow(s, curve);

  interface Ring {
    l: Vector3;
    c: Vector3;
    r: Vector3;
    n: Vector3;
  }
  const rings: Ring[] = [];
  const p = new Vector3();
  for (let i = 0; i <= S; i++) {
    const s = i / S;
    const t = theta(s);
    const tan = new Vector3(0, Math.cos(t), Math.sin(t));
    const n = new Vector3(0, Math.sin(t), -Math.cos(t));
    const w = widthAt(s) * (notch > 0 && i % 2 === 1 && i < S ? 1 - notch : 1);
    const edge = (fold * w) / 2 + lift;
    const l = p.clone().add(new Vector3(-w / 2, 0, 0)).addScaledVector(n, edge);
    const r = p.clone().add(new Vector3(w / 2, 0, 0)).addScaledVector(n, edge);
    const c = p.clone().addScaledVector(n, lift);
    if (i === 0 && lobe > 0) {
      l.addScaledVector(tan, -lobe);
      r.addScaledVector(tan, -lobe);
    }
    rings.push({ l, c, r, n });
    const tm = theta((i + 0.5) / S);
    p.add(new Vector3(0, Math.cos(tm), Math.sin(tm)).multiplyScalar(len / S));
  }

  const out: number[] = [];
  const tri = (v0: Vector3, v1: Vector3, v2: Vector3, n: Vector3, up: boolean): void => {
    const e1 = v1.clone().sub(v0);
    const e2 = v2.clone().sub(v0);
    const cr = e1.cross(e2);
    if (cr.lengthSq() < 1e-12) return;
    // top faces look along n, the underside the other way
    const flip = (cr.dot(n) > 0) !== up;
    const [q1, q2] = flip ? [v2, v1] : [v1, v2];
    const sh = up ? new Vector3() : n.clone().multiplyScalar(-thick);
    for (const q of [v0, q1, q2]) out.push(q.x + sh.x, q.y + sh.y, q.z + sh.z);
  };
  for (let i = 0; i < S; i++) {
    const A = rings[i] as Ring;
    const B = rings[i + 1] as Ring;
    for (const up of [true, false]) {
      tri(A.l, A.c, B.c, A.n, up);
      tri(A.l, B.c, B.l, A.n, up);
      tri(A.c, A.r, B.r, A.n, up);
      tri(A.c, B.r, B.c, A.n, up);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  g.userData.crewKeep = true;
  blades.set(key, g);
  return g;
}

export function blade(
  p: Object3D,
  shape: BladeShape,
  color: Paint,
  x: number,
  y: number,
  z: number,
  yaw: number,
): Mesh {
  const m = new Mesh(bladeGeometry(shape), typeof color === 'string' ? toonMaterial(color) : color);
  m.position.set(x, y, z);
  m.rotation.y = yaw;
  m.castShadow = true;
  m.receiveShadow = true;
  p.add(m);
  return m;
}

// the points of a gently curving stem
export function arc(len: number, pitch: number, bend: number, n = 6, curve = 1.3): [number, number, number][] {
  const out: [number, number, number][] = [[0, 0, 0]];
  let y = 0;
  let z = 0;
  for (let i = 0; i < n; i++) {
    const th = pitch + bend * Math.pow((i + 0.5) / n, curve);
    y += Math.cos(th) * (len / n);
    z += Math.sin(th) * (len / n);
    out.push([0, y, z]);
  }
  return out;
}

export function aim(
  pts: readonly (readonly [number, number, number])[],
  yaw: number,
  x = 0,
  y = 0,
  z = 0,
): [number, number, number][] {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return pts.map(([px, py, pz]) => [x + px * c + pz * s, y + py, z - px * s + pz * c]);
}

const glassMaterials = new Map<string, Material>();

export function glassMaterial(color: string): Material {
  const key = color;
  let m = glassMaterials.get(key);
  if (!m) {
    m = toonMaterial(color, { unique: true });
    m.side = BackSide;
    glassMaterials.set(key, m);
  }
  return m;
}

export function glassShell(
  p: Object3D,
  profile: readonly (readonly [number, number])[],
  color: string,
  x: number,
  y: number,
  z: number,
  segments = 18,
): Mesh {
  const m = lathe(p, profile, glassMaterial(color), x, y, z, segments);
  m.castShadow = false;
  return m;
}

export const GLASS = { body: '#CFE6EC', water: '#A9D2DA', streak: '#F2FAFC', rim: '#E6F3F6' } as const;

const SOIL = GREENS.soil;

export type Glaze = { main: string; dark: string; light: string };
export const TERRACOTTA: Glaze = { main: '#C97B55', dark: '#A55F3F', light: '#E0A27F' };
export const CREAM_GLAZE: Glaze = { main: '#EFE6D2', dark: '#CFC3A8', light: '#F8F2E4' };
export const SLATE_GLAZE: Glaze = { main: '#6C7F96', dark: '#4F6076', light: '#8FA0B4' };
export const potTones = (ctx: ProcCtx, own: Glaze = TERRACOTTA): Glaze => tones(ctx, own);

export function saucer(g: Object3D, ctx: ProcCtx, r: number, own: Glaze = TERRACOTTA): number {
  const c = potTones(ctx, own);
  lathe(
    g,
    [
      [0.001, 0],
      [r * 0.82, 0],
      [r, 0.012],
      [r * 1.02, 0.022],
      [r * 0.96, 0.024],
      [r * 0.8, 0.012],
      [0.001, 0.012],
    ],
    c.dark,
    0,
    0,
    0,
    22,
  );
  return 0.016;
}

export function tallPlanter(g: Object3D, ctx: ProcCtx, r: number, h: number, y0 = 0, own: Glaze = TERRACOTTA): number {
  const c = potTones(ctx, own);
  lathe(
    g,
    [
      [0.001, y0],
      [r * 0.74, y0],
      [r * 0.76, y0 + 0.012],
      [r * 0.84, y0 + 0.03],
      [r * 0.97, y0 + h - 0.03],
      [r * 1.05, y0 + h - 0.02],
      [r * 1.05, y0 + h],
      [r * 0.93, y0 + h],
    ],
    c.main,
    0,
    0,
    0,
    22,
  );
  cyl(g, r * 0.86, r * 0.8, 0.03, c.dark, 0, y0 + 0.02, 0, 22);
  cyl(g, r * 1.055, r * 1.055, 0.012, c.dark, 0, y0 + h - 0.028, 0, 22);
  cyl(g, r * 0.93, r * 0.93, 0.02, SOIL, 0, y0 + h - 0.02, 0, 20);
  return y0 + h - 0.01;
}

/** A wide shallow bowl planter with a rolled lip; soil in it; returns the soil top */
export function bowlPlanter(g: Object3D, ctx: ProcCtx, r: number, h: number, y0 = 0, own: Glaze = TERRACOTTA): number {
  const c = potTones(ctx, own);
  lathe(
    g,
    [
      [0.001, y0],
      [r * 0.5, y0],
      [r * 0.56, y0 + 0.012],
      [r * 0.9, y0 + h * 0.6],
      [r, y0 + h - 0.015],
      [r * 1.02, y0 + h],
      [r * 0.9, y0 + h],
    ],
    c.main,
    0,
    0,
    0,
    24,
  );
  cyl(g, r * 0.58, r * 0.5, 0.02, c.dark, 0, y0 + 0.012, 0, 20);
  cyl(g, r * 1.02, r * 1.0, 0.014, c.light, 0, y0 + h - 0.006, 0, 24);
  cyl(g, r * 0.9, r * 0.9, 0.02, SOIL, 0, y0 + h - 0.012, 0, 22);
  return y0 + h - 0.002;
}

export function plantLegs(g: Object3D, spread: number, legH: number, color: string, plate = true): void {
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const leg = cyl(g, 0.012, 0.016, legH + 0.02, color, Math.sin(a) * spread * 0.82, legH / 2, Math.cos(a) * spread * 0.82, 8);
    // splay: lean the foot outward
    leg.rotation.set(Math.cos(a) * 0.16, 0, -Math.sin(a) * 0.16);
  }
  if (plate) cyl(g, spread * 0.9, spread * 0.9, 0.02, color, 0, legH, 0, 16);
}

export function pebbles(g: Object3D, r: number, y: number, count = 9, seed = 1): void {
  const tones2 = [GREENS.stone, GREENS.stoneDark];
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + seed;
    const d = r * (0.25 + 0.7 * ((i * 0.37 + seed * 0.11) % 1));
    const s = 0.016 + 0.006 * (i % 3);
    const b = ball(g, s, tones2[i % 2] as string, Math.sin(a) * d, y, Math.cos(a) * d, 6);
    b.scale.y = 0.7;
  }
}

export function withTone(ctx: ProcCtx, id: string): ProcCtx {
  return ctx.tone ? ctx : { ...ctx, tone: toneOf('pot', id) };
}

export function flatten(root: Object3D): void {
  root.updateMatrixWorld(true);
  const inv = new Matrix4().copy(root.matrixWorld).invert();
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });
  const buckets = new Map<Material, BufferGeometry[]>();
  for (const m of meshes) {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    g.applyMatrix4(new Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const material = m.material as Material;
    const list = buckets.get(material) ?? [];
    list.push(g);
    buckets.set(material, list);
    m.removeFromParent();
  }
  for (const [material, list] of buckets) {
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    const mesh = new Mesh(merged, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
}
