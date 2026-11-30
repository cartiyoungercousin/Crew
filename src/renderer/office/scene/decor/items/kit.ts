import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Tone } from '@shared/roomStyle/palette';
import type { SlotKind } from '@shared/roomStyle/slots';
import { glowMaterial, toonMaterial } from '../../style/toon';

export { glowMaterial, toonMaterial };

export type ItemMotion = 'full' | 'lean' | 'still';

export interface ProcCtx {
  tone: Tone | null;
  look: string | null;
  kind: SlotKind;
}

export interface ProcBuilt {
  group: Group;
  animate?: (t: number, motion: ItemMotion) => void;
}

export type ProcBuilder = (ctx: ProcCtx) => ProcBuilt;

// ---- geometry (shared

const geometries = new Map<string, BufferGeometry>();
function shared<T extends BufferGeometry>(key: string, make: () => T): T {
  let g = geometries.get(key) as T | undefined;
  if (!g) {
    g = make();
    g.userData.crewKeep = true;
    geometries.set(key, g);
  }
  return g;
}

/** Free every shared geometry (the whole scene is going away) */
export function disposeKitGeometry(): void {
  for (const g of geometries.values()) g.dispose();
  geometries.clear();
}

type Paint = string | number | Material;
const materialOf = (color: Paint): Material =>
  typeof color === 'string' || typeof color === 'number' ? toonMaterial(color) : color;

function add(parent: Object3D, geometry: BufferGeometry, color: Paint, x: number, y: number, z: number): Mesh {
  const m = new Mesh(geometry, materialOf(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function box(p: Object3D, w: number, h: number, d: number, color: Paint, x: number, y: number, z: number): Mesh {
  return add(p, shared(`b${w}|${h}|${d}`, () => new BoxGeometry(w, h, d)), color, x, y, z);
}

export function soft(
  p: Object3D,
  w: number,
  h: number,
  d: number,
  r: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
): Mesh {
  const rad = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  return add(
    p,
    shared(`rb${w}|${h}|${d}|${rad}`, () => new RoundedBoxGeometry(w, h, d, 3, rad)),
    color,
    x,
    y,
    z,
  );
}

export function cyl(
  p: Object3D,
  rTop: number,
  rBottom: number,
  h: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  segments = 14,
): Mesh {
  return add(
    p,
    shared(`c${rTop}|${rBottom}|${h}|${segments}`, () => new CylinderGeometry(rTop, rBottom, h, segments)),
    color,
    x,
    y,
    z,
  );
}

export function ball(p: Object3D, r: number, color: Paint, x: number, y: number, z: number, seg = 14): Mesh {
  return add(p, shared(`s${r}|${seg}`, () => new SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7)))), color, x, y, z);
}

export function ellipsoid(
  p: Object3D,
  rx: number,
  ry: number,
  rz: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  seg = 12,
): Mesh {
  const m = ball(p, 1, color, x, y, z, seg);
  m.scale.set(rx, ry, rz);
  return m;
}

export function cone(
  p: Object3D,
  r: number,
  h: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  segments = 10,
): Mesh {
  return add(p, shared(`k${r}|${h}|${segments}`, () => new ConeGeometry(r, h, segments)), color, x, y, z);
}

export function ring(
  p: Object3D,
  R: number,
  r: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  rotX = Math.PI / 2,
  rotZ = 0,
): Mesh {
  const m = add(
    p,
    shared(`t${R}|${r}`, () => new TorusGeometry(R, r, 8, 28)),
    color,
    x,
    y,
    z,
  );
  m.rotation.set(rotX, 0, rotZ);
  return m;
}

export function lathe(
  p: Object3D,
  profile: readonly (readonly [number, number])[],
  color: Paint,
  x: number,
  y: number,
  z: number,
  segments = 16,
): Mesh {
  const key = `l${segments}|${profile.map(([r, h]) => `${r},${h}`).join(';')}`;
  return add(
    p,
    shared(key, () => new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), segments)),
    color,
    x,
    y,
    z,
  );
}

// A thin round rod along a smooth path through these points (a cord, a vine, a handle, a stem).
export function tube(
  p: Object3D,
  points: readonly (readonly [number, number, number])[],
  radius: number,
  color: Paint,
  segments = 20,
): Mesh {
  const key = `tu${radius}|${segments}|${points.map((q) => q.join(',')).join(';')}`;
  const g = shared(
    key,
    () =>
      new TubeGeometry(
        new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z))),
        segments,
        radius,
        6,
        false,
      ),
  );
  return add(p, g, color, 0, 0, 0);
}

export function leaf(
  p: Object3D,
  len: number,
  wid: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  pitch: number,
  yaw: number,
): Mesh {
  const holder = new Group();
  holder.position.set(x, y, z);
  holder.rotation.set(0, yaw, 0);
  const tilt = new Group();
  tilt.rotation.x = pitch;
  holder.add(tilt);
  p.add(holder);
  // the leaf's base at the holder's origin, its length along +y of the tilted frame
  return ellipsoid(tilt, wid / 2, len / 2, wid * 0.12, color, 0, len / 2, 0, 8);
}

export function part(name: string, parent?: Object3D): Group {
  const g = new Group();
  g.name = name;
  parent?.add(g);
  return g;
}

export function moving<T extends Object3D>(o: T): T {
  o.userData.keep = true;
  return o;
}

export function glow(color: string): Material {
  const m = glowMaterial('decor', color);
  m.userData.glow = true;
  return m;
}

const scratchA = new Color();
const scratchB = new Color();

export function mix(a: string, b: string, t: number): string {
  return `#${scratchA.set(a).lerp(scratchB.set(b), t).getHexString()}`;
}
export const lighten = (c: string, t = 0.25): string => mix(c, '#FFFFFF', t);
export const darken = (c: string, t = 0.25): string => mix(c, '#2E221B', t);

export function tones(ctx: ProcCtx, own: { main: string; dark: string; light: string }): { main: string; dark: string; light: string } {
  return ctx.tone ? { main: ctx.tone.main, dark: ctx.tone.dark, light: ctx.tone.light } : own;
}

export const PAL = {
  wood: '#C99A68',
  woodDark: '#8A5A3B',
  woodLight: '#E3C197',
  cream: '#F1E6D2',
  paper: '#FBF4E6',
  clay: '#C97B55',
  leaf: '#6FA874',
  leafDark: '#4E8660',
  leafLight: '#93C28E',
  metal: '#8C8A86',
  metalDark: '#55524F',
  brass: '#C9A24E',
  ink: '#3A2E28',
  glass: '#CFE9F7',
  warm: '#FFC98A',
} as const;

export function pot(g: Object3D, ctx: ProcCtx, radius: number, height: number): number {
  const c = tones(ctx, { main: '#C97B55', dark: '#A55F3F', light: '#E0A27F' });
  const r = radius;
  lathe(
    g,
    [
      [0.001, 0],
      [r * 0.62, 0],
      [r * 0.68, 0.012],
      [r * 0.96, height - 0.035],
      [r, height - 0.03],
      [r, height],
      [r * 0.9, height],
    ],
    c.main,
    0,
    0,
    0,
    20,
  );
  // a darker band under the rim, and the soil
  cyl(g, r, r * 0.97, 0.03, c.dark, 0, height - 0.06, 0, 20);
  cyl(g, r * 0.9, r * 0.9, 0.02, '#4A3A30', 0, height - 0.02, 0, 18);
  return height;
}
