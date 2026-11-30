import {
  BufferGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  Quaternion,
  RingGeometry,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Season } from '../../office/scene/backdrop/motion';
import { toonGradient } from '../../office/scene/style/toon';
import { glowLevel } from './ModuleLibrary';
import { TERRAIN_Y } from './moduleIndex';
import { Batch } from './kitBatch';
import { warmRamp } from './warmRamp';
import type { GardenPiece } from './garden';

type Part =
  | 'stone'
  | 'stoneLight'
  | 'wood'
  | 'woodDark'
  | 'paint'
  | 'red'
  | 'roof'
  | 'water'
  | 'leaf'
  | 'leafDark'
  | 'sand'
  | 'turf'
  | 'iron'
  | 'rope'
  | 'ash'
  | 'white'
  | 'orange'
  | 'soil'
  | 'lights';

const COLORS: Readonly<Record<Exclude<Part, 'lights'>, string>> = {
  stone: '#B9AE9C',
  stoneLight: '#D9D0C0',
  wood: '#B98A5A',
  woodDark: '#7E5A3C',
  paint: '#F4ECDD',
  red: '#C95B48',
  roof: '#5F6E78',
  water: '#76BFD4',
  leaf: '#78B266',
  leafDark: '#5A9555',
  sand: '#EAD7A6',
  turf: '#7FC06A',
  iron: '#3A3436',
  rope: '#C9B48A',
  ash: '#4A4140',
  white: '#F6F4EE',
  orange: '#E88A3A',
  soil: '#80604A',
};
const LIGHTS_DAY = new Color('#EFE7D4');
const LIGHTS_NIGHT = new Color('#FFD08A');

/** The user's reach for a set piece's prompt (m) */
const PROMPT_REACH = 2.8;
// The biggest swing the seat reaches while somebody sits on it (radians)
const SWING_MAX = 0.62;
const SWING_SEAT_Y = 0.55;
const GUEST_SWING = 0.42;
const LIVE_RANGE = 40;

type B = Batch<Part>;

const _m = new Matrix4();
const _q = new Quaternion();
const _v = new Vector3();
const _s = new Vector3();
const UP = new Vector3(0, 1, 0);

/** A point in a piece's own frame (u to its right, v forward) in world metres */
function frame(p: GardenPiece): (u: number, v: number) => [number, number] {
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return (u, v) => [p.x + c * u + s * v, p.z - s * u + c * v];
}

function pond(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  const rx = 2.2;
  const rz = 1.6;
  // a rim of stones, two courses
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const [x, z] = P(Math.cos(a) * rx, Math.sin(a) * rz);
    const r = 0.22 + ((i * 7) % 3) * 0.03;
    b.blob(i % 3 ? 'stone' : 'stoneLight', x, y + 0.12, z, r, 0.75);
    if (i % 2 === 0) b.blob('stone', x, y + 0.28, z, r * 0.8, 0.6);
  }
  // the pond's bed, the water over it (inside the rim) and the lily pads
  b.disc('leafDark', p.x, y + 0.06, p.z, 1, rx - 0.1, rz - 0.1, 32);
  b.disc('water', p.x, y + 0.2, p.z, 1, rx - 0.12, rz - 0.12, 32);
  for (const [u, v, r] of [
    [0.8, 0.4, 0.2],
    [-1.1, -0.3, 0.17],
    [0.2, -0.8, 0.15],
    [-0.4, 0.75, 0.13],
  ] as const) {
    const [x, z] = P(u, v);
    b.disc('leaf', x, y + 0.21, z, r, 1, 1, 10);
  }
  const [fx, fz] = P(0.8, 0.4);
  b.blob('white', fx + 0.05, y + 0.25, fz, 0.06, 0.6);
  // reeds at one end
  for (let i = 0; i < 6; i++) {
    const [x, z] = P(-rx + 0.45 + (i % 3) * 0.12, -0.5 + i * 0.16);
    b.box(
      'leafDark',
      x,
      y + 0.55,
      z,
      0.03,
      0.7 + (i % 2) * 0.2,
      0.03,
      i * 0.5,
      0.1 * (i % 3) - 0.1,
    );
  }
}

function campfire(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  // a low bed of ash inside a closed ring of stones, no two alike
  b.cyl('ash', p.x, y + 0.03, p.z, 0.44, 0.54, 0.06, 18);
  const stones = 13;
  for (let i = 0; i < stones; i++) {
    const a = (i / stones) * Math.PI * 2;
    const r = 0.15 + ((i * 5) % 4) * 0.012;
    b.blob(
      i % 3 === 1 ? 'stoneLight' : 'stone',
      p.x + Math.cos(a) * 0.6,
      y + 0.07,
      p.z + Math.sin(a) * 0.6,
      r,
      0.72 + ((i * 3) % 4) * 0.07,
    );
  }
  // the laid fire: split logs crossed in three courses, the top one shorter
  for (const [k, len] of [0.62, 0.56, 0.42].entries())
    for (const s of [-1, 1]) {
      const [x, z] = k % 2 ? P(s * 0.15, 0) : P(0, s * 0.15);
      const yaw = p.yaw + (k % 2 ? Math.PI / 2 : 0) + s * 0.06;
      b.log('woodDark', x, y + 0.11 + k * 0.1, z, 0.055, len, yaw);
      b.log('wood', x, y + 0.11 + k * 0.1, z, 0.042, len + 0.012, yaw);
    }
  // three log benches facing it: bark, the pale cut wood at both ends, a stone either side so they
  // do not roll
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const [x, z] = P(Math.cos(a) * 1.75, Math.sin(a) * 1.75);
    const yaw = p.yaw + Math.PI / 2 - a;
    b.log('woodDark', x, y + 0.2, z, 0.2, 1.4, yaw);
    b.log('wood', x, y + 0.2, z, 0.165, 1.416, yaw);
    for (const s of [-1, 1]) {
      const [cx, cz] = P(
        Math.cos(a) * 1.97 - Math.sin(a) * s * 0.45,
        Math.sin(a) * 1.97 + Math.cos(a) * s * 0.45,
      );
      b.blob('stone', cx, y + 0.05, cz, 0.09, 0.7);
    }
  }
}

function birdbath(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  b.cyl('stoneLight', p.x, y + 0.06, p.z, 0.26, 0.22, 0.12, 10);
  b.cyl('stoneLight', p.x, y + 0.45, p.z, 0.09, 0.12, 0.7, 10);
  b.cyl('stoneLight', p.x, y + 0.85, p.z, 0.2, 0.38, 0.12, 14);
  b.disc('water', p.x, y + 0.915, p.z, 0.33, 1, 1, 14);
}

function swingFrame(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  const H = 2.25;
  // the top bar along u, two A-frames at its ends
  const [bx, bz] = P(0, 0);
  b.log('woodDark', bx, y + H, bz, 0.07, 3.4, p.yaw);
  for (const u of [-1.6, 1.6])
    for (const s of [-1, 1]) {
      const [x, z] = P(u, s * 0.42);
      b.box('woodDark', x, y + H / 2, z, 0.09, H + 0.1, 0.09, p.yaw, 0, -s * 0.36);
    }
}

function sandbox(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  for (const [u, v, w, d] of [
    [0, -1.05, 2.3, 0.18],
    [0, 1.05, 2.3, 0.18],
    [-1.05, 0, 0.18, 2.3],
    [1.05, 0, 0.18, 2.3],
  ] as const) {
    const [x, z] = P(u, v);
    b.box('wood', x, y + 0.14, z, w, 0.28, d, p.yaw);
  }
  const [sx, sz] = P(0, 0);
  b.box('sand', sx, y + 0.1, sz, 1.95, 0.16, 1.95, p.yaw);
  for (const [u, v, r] of [
    [0.4, 0.3, 0.32],
    [-0.5, -0.2, 0.22],
  ] as const) {
    const [x, z] = P(u, v);
    b.blob('sand', x, y + 0.18, z, r, 0.45);
  }
  const [kx, kz] = P(-0.55, 0.5);
  b.cyl('red', kx, y + 0.28, kz, 0.1, 0.13, 0.2, 10);
  const [tx, tz] = P(0.6, -0.5);
  b.box('orange', tx, y + 0.21, tz, 0.08, 0.03, 0.4, p.yaw + 0.6);
}

function doghouse(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  const [cx, cz] = P(0, 0);
  b.box('red', cx, y + 0.38, cz, 0.9, 0.72, 1.05, p.yaw);
  // the gable roof: two boards over the ridge along v, and the gable triangles as stacked boards
  for (const s of [-1, 1]) {
    const [x, z] = P(s * 0.26, 0);
    b.box('roof', x, y + 0.9, z, 0.62, 0.05, 1.18, p.yaw, s * 0.62);
  }
  for (const v of [-0.5, 0.5])
    for (let k = 0; k < 3; k++) {
      const [x, z] = P(0, v);
      b.box('red', x, y + 0.78 + k * 0.1, z, 0.78 - k * 0.26, 0.1, 0.05, p.yaw);
    }
  const [dx, dz] = P(0, 0.53);
  b.box('ash', dx, y + 0.3, dz, 0.34, 0.46, 0.03, p.yaw);
  const [nx, nz] = P(0, 0.535);
  b.box('paint', nx, y + 0.64, nz, 0.36, 0.09, 0.02, p.yaw);
  const [wx, wz] = P(0.55, 0.85);
  b.cyl('iron', wx, y + 0.05, wz, 0.13, 0.16, 0.08, 12);
  b.disc('water', wx, y + 0.092, wz, 0.12, 1, 1, 12);
}

// the treehouse; returns its rope ladder (bottom, top) in world metres.
function treehouse(
  b: B,
  p: GardenPiece,
): { x: number; z: number; y0: number; y1: number; yaw: number } {
  const y = TERRAIN_Y;
  const P = frame(p);
  const deck = 2.5;
  b.cyl('woodDark', p.x, y + 2.2, p.z, 0.34, 0.24, 4.4, 9);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 1.3 + (i % 3) * 0.35;
    b.blob(
      i % 2 ? 'leaf' : 'leafDark',
      p.x + Math.cos(a) * r * 0.7,
      y + 4.6 + (i % 3) * 0.35,
      p.z + Math.sin(a) * r * 0.7,
      1.05,
    );
  }
  b.blob('leaf', p.x, y + 5.5, p.z, 1.3);
  // the deck round the trunk, its railing, and a little hut on it
  const [cx, cz] = P(0, 0.2);
  b.box('wood', cx, y + deck, cz, 2.5, 0.12, 2.5, p.yaw);
  for (const [u, v] of [
    [-1.15, -0.95],
    [1.15, -0.95],
    [-1.15, 1.35],
    [1.15, 1.35],
  ] as const) {
    const [x, z] = P(u, v);
    b.box('woodDark', x, y + deck / 2, z, 0.12, deck, 0.12, p.yaw);
    b.box('wood', x, y + deck + 0.45, z, 0.07, 0.9, 0.07, p.yaw);
  }
  for (const [u, v, w, d] of [
    [0, -0.95, 2.3, 0.05],
    [-1.15, 0.2, 0.05, 2.3],
    [1.15, 0.2, 0.05, 2.3],
  ] as const) {
    const [x, z] = P(u, v);
    b.box('wood', x, y + deck + 0.85, z, w, 0.06, d, p.yaw);
  }
  const [hx, hz] = P(0.1, -0.2);
  b.box('paint', hx, y + deck + 0.6, hz, 1.5, 1.05, 1.2, p.yaw);
  for (const s of [-1, 1]) {
    const [x, z] = P(0.1 + s * 0.42, -0.2);
    b.box('red', x, y + deck + 1.32, z, 0.95, 0.06, 1.4, p.yaw, s * 0.55);
  }
  const [wx, wz] = P(0.1, 0.41);
  b.box('ash', wx, y + deck + 0.65, wz, 0.42, 0.42, 0.02, p.yaw);
  // the rope ladder, down the open front edge
  const [lx, lz] = P(0, 1.42);
  for (const s of [-1, 1]) {
    const [x, z] = P(s * 0.22, 1.42);
    b.box('rope', x, y + deck / 2, z, 0.03, deck, 0.03, p.yaw);
  }
  for (let k = 1; k < 8; k++) b.box('wood', lx, y + k * (deck / 8), lz, 0.5, 0.04, 0.07, p.yaw);
  return { x: lx, z: lz, y0: y, y1: y + deck, yaw: p.yaw };
}

function gazebo(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const R = 1.8;
  const H = 2.35;
  b.cyl('wood', p.x, y + 0.07, p.z, 2.1, 2.1, 0.14, 6);
  const tops: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + p.yaw;
    const x = p.x + Math.cos(a) * R;
    const z = p.z + Math.sin(a) * R;
    tops.push([x, z]);
    b.box('paint', x, y + H / 2, z, 0.13, H, 0.13, -a);
  }
  b.cyl('roof', p.x, y + H + 0.55, p.z, 2.45, 0.05, 1.1, 6);
  b.cyl('paint', p.x, y + H + 0.05, p.z, 2.2, 2.2, 0.12, 6);
  b.cyl('paint', p.x, y + H + 1.18, p.z, 0.06, 0.02, 0.3, 6);
  // benches round three sides
  for (let i = 0; i < 6; i += 2) {
    const a = ((i + 0.5) / 6) * Math.PI * 2 + p.yaw;
    b.box(
      'wood',
      p.x + Math.cos(a) * 1.35,
      y + 0.45,
      p.z + Math.sin(a) * 1.35,
      0.42,
      0.07,
      1.5,
      -a,
    );
    b.box(
      'woodDark',
      p.x + Math.cos(a) * 1.35,
      y + 0.27,
      p.z + Math.sin(a) * 1.35,
      0.36,
      0.36,
      0.12,
      -a,
    );
  }
  b.cyl('woodDark', p.x, y + 0.42, p.z, 0.4, 0.4, 0.06, 10);
  b.cyl('woodDark', p.x, y + 0.21, p.z, 0.06, 0.06, 0.4, 6);
  // string lights: beads sagging between the post tops
  for (let i = 0; i < 6; i++) {
    const [ax, az] = tops[i] as [number, number];
    const [cx, cz] = tops[(i + 1) % 6] as [number, number];
    for (let k = 1; k < 8; k++) {
      const t = k / 8;
      const sag = Math.sin(t * Math.PI) * 0.22;
      b.blob('lights', ax + (cx - ax) * t, y + H - 0.06 - sag, az + (cz - az) * t, 0.045);
    }
  }
}

function green(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  b.disc('turf', p.x, y + 0.014, p.z, 1, 2.2, 3.2, 30);
  const [hx, hz] = P(0.4, 1.4);
  b.disc('ash', hx, y + 0.02, hz, 0.06, 1, 1, 10);
  b.cyl('white', hx, y + 0.75, hz, 0.012, 0.012, 1.5, 5);
  b.box('red', hx + 0.16, y + 1.38, hz, 0.3, 0.2, 0.01, 0);
  for (const [u, v] of [
    [-0.6, -1.5],
    [0.3, -0.2],
    [-0.2, 0.9],
  ] as const) {
    const [x, z] = P(u, v);
    b.ball('white', x, y + 0.04, z, 0.025);
  }
}

function fountain(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  b.cyl('stoneLight', p.x, y + 0.2, p.z, 0.46, 0.46, 0.4, 14);
  b.disc('water', p.x, y + 0.36, p.z, 0.4, 1, 1, 14);
  b.cyl('stoneLight', p.x, y + 0.6, p.z, 0.07, 0.09, 0.6, 8);
  b.cyl('stoneLight', p.x, y + 0.92, p.z, 0.08, 0.24, 0.08, 12);
  b.ball('stoneLight', p.x, y + 1.08, p.z, 0.1);
}

function bench(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  for (const v of [-0.12, 0, 0.12]) {
    const [x, z] = P(0, v);
    b.box('wood', x, y + 0.45, z, 1.5, 0.04, 0.1, p.yaw);
  }
  for (const h of [0.62, 0.76]) {
    const [x, z] = P(0, -0.24);
    b.box('wood', x, y + h, z, 1.5, 0.09, 0.03, p.yaw);
  }
  for (const u of [-0.65, 0.65]) {
    const [x, z] = P(u, -0.02);
    b.box('iron', x, y + 0.22, z, 0.05, 0.44, 0.42, p.yaw);
    const [ax, az] = P(u, -0.25);
    b.box('iron', ax, y + 0.6, az, 0.05, 0.4, 0.04, p.yaw);
  }
}

function hook(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  b.cyl('iron', p.x, y + 0.95, p.z, 0.025, 0.02, 1.9, 6);
  const [x, z] = P(0.18, 0);
  b.box('iron', x, y + 1.9, z, 0.38, 0.025, 0.025, p.yaw);
}

function shrubBed(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const w = p.w ?? 3;
  const d = p.d ?? 2;
  b.disc('soil', p.x, y + 0.018, p.z, 1, w / 2, d / 2, 28, p.yaw);
  const P = frame(p);
  const n = Math.max(10, Math.round((Math.PI * (w + d)) / 2 / 0.55));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const [x, z] = P(Math.cos(a) * (w / 2), Math.sin(a) * (d / 2));
    b.blob(i % 3 ? 'stoneLight' : 'stone', x, y + 0.05, z, 0.1, 0.55);
  }
}

function snowman(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  b.ball('white', p.x, y + 0.36, p.z, 0.42);
  b.ball('white', p.x, y + 0.9, p.z, 0.3);
  b.ball('white', p.x, y + 1.3, p.z, 0.21);
  for (const s of [-1, 1]) {
    const [x, z] = P(s * 0.08, 0.19);
    b.blob('ash', x, y + 1.36, z, 0.025);
  }
  for (const h of [0.82, 0.96]) {
    const [x, z] = P(0, 0.29);
    b.blob('ash', x, y + h, z, 0.03);
  }
  const [cx, cz] = P(0, 0.25);
  b.box('orange', cx, y + 1.3, cz, 0.05, 0.05, 0.2, p.yaw);
  b.cyl('ash', p.x, y + 1.5, p.z, 0.15, 0.13, 0.04, 10);
  b.cyl('ash', p.x, y + 1.62, p.z, 0.1, 0.1, 0.22, 10);
  b.cyl('red', p.x, y + 1.09, p.z, 0.22, 0.22, 0.07, 10);
  // stick arms
  for (const s of [-1, 1]) {
    const [x, z] = P(s * 0.42, 0);
    b.box('woodDark', x, y + 1.0, z, 0.36, 0.03, 0.03, p.yaw, s * 0.5);
  }
}

function pumpkins(b: B, p: GardenPiece): void {
  const y = TERRAIN_Y;
  const P = frame(p);
  for (const [u, v, r] of [
    [0, 0, 0.24],
    [0.36, 0.12, 0.17],
    [-0.22, 0.3, 0.14],
  ] as const) {
    const [x, z] = P(u, v);
    b.blob('orange', x, y + r * 0.7, z, r, 0.72);
    b.cyl('leafDark', x, y + r * 1.42, z, 0.025, 0.02, 0.09, 5);
  }
}

// A non-indexed copy (or the geometry itself when it already is).
const ni = (g: BufferGeometry): BufferGeometry => (g.index ? g.toNonIndexed() : g);

function koiGeometry(): BufferGeometry {
  const body = new IcosahedronGeometry(0.07, 0);
  body.scale(0.8, 0.5, 2.2);
  const tail = new ConeGeometry(0.07, 0.14, 4);
  tail.rotateX(-Math.PI / 2);
  tail.scale(1, 0.3, 1);
  tail.translate(0, 0, -0.18);
  const g = mergeGeometries([ni(body), ni(tail)], false) as BufferGeometry;
  tail.dispose();
  return g;
}

function birdGeometry(): BufferGeometry {
  const body = new IcosahedronGeometry(0.06, 0);
  body.scale(0.8, 0.8, 1.3);
  const head = new IcosahedronGeometry(0.04, 0);
  head.translate(0, 0.05, 0.06);
  const beak = new ConeGeometry(0.012, 0.04, 4);
  beak.rotateX(Math.PI / 2);
  beak.translate(0, 0.05, 0.11);
  const g = mergeGeometries([body, head, beak].map(ni), false) as BufferGeometry;
  beak.dispose();
  return g;
}

interface Pond {
  piece: GardenPiece;
  mesh: InstancedMesh;
  fish: { a: number; r: number; w: number; px: number; pz: number }[];
  feedUntil: number;
  feedX: number;
  feedZ: number;
  ripple: Mesh;
  rippleAge: number;
}
interface Fire {
  piece: GardenPiece;
  flames: Group;
  glow: Mesh;
  lit: boolean;
  chosen: boolean | null;
}
interface Swing {
  piece: GardenPiece;
  seats: Group[];
  amp: number;
  // Which seat the user sits on (-1: nobody).
  rider: number;
  guest: number;
  angle: number[];
}
interface Chime {
  piece: GardenPiece;
  tubes: Group;
  amp: number;
}
interface Bath {
  piece: GardenPiece;
  birds: Mesh[];
  state: number;
  t: number;
  wait: number;
}

export interface GardenTarget {
  id: string;
  label: string;
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
}

export class GardenKit {
  readonly group = new Group();
  private readonly materials: Record<Part, Material>;
  private readonly lights: MeshBasicMaterial;
  private readonly flame: MeshBasicMaterial;
  private readonly ember: MeshBasicMaterial;
  private readonly rippleMat: MeshBasicMaterial;
  private readonly koiMat: MeshToonMaterial;
  private readonly birdMat: MeshToonMaterial;
  private readonly owned: BufferGeometry[] = [];
  private readonly seasonal = new Map<string, Group>();
  private readonly ponds: Pond[] = [];
  private readonly fires: Fire[] = [];
  private readonly swings: Swing[] = [];
  private readonly chimes: Chime[] = [];
  private readonly baths: Bath[] = [];
  readonly ladders: { x: number; z: number; y0: number; y1: number; yaw: number }[] = [];
  private night = 0;
  private lightsChosen: boolean | null = null;
  private clock = 0;

  constructor(private readonly pieces: readonly GardenPiece[]) {
    this.group.name = 'Garden';
    const toon = (c: string): MeshToonMaterial =>
      warmRamp(new MeshToonMaterial({ color: new Color(c), gradientMap: toonGradient() }));
    this.lights = new MeshBasicMaterial({ color: LIGHTS_DAY.clone(), toneMapped: false });
    const mats: Partial<Record<Part, Material>> = { lights: this.lights };
    for (const [k, c] of Object.entries(COLORS)) {
      const m = toon(c);
      // (named by part: the surface grain follows the name, surfaceGrain.ts)
      m.name = k;
      mats[k as Part] = m;
    }
    // the putting green and the campfire's ash lie just over the lawn
    for (const k of ['turf', 'ash', 'soil'] as const) {
      const m = mats[k] as MeshToonMaterial;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -12;
      m.polygonOffsetUnits = -48;
    }
    // the water is clear enough to see the koi under its surface
    const water = mats.water as MeshToonMaterial;
    water.transparent = true;
    water.opacity = 0.72;
    water.depthWrite = false;
    this.materials = mats as Record<Part, Material>;
    this.flame = new MeshBasicMaterial({
      color: '#FFB347',
      toneMapped: false,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.ember = new MeshBasicMaterial({
      color: '#FF9A4A',
      toneMapped: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -14,
      polygonOffsetUnits: -56,
    });
    this.rippleMat = new MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: DoubleSide,
    });
    this.koiMat = toon('#FFFFFF');
    this.birdMat = toon('#8A6A55');

    const b = new Batch<Part>();
    const winter = new Batch<Part>();
    const autumn = new Batch<Part>();
    for (const p of pieces) {
      switch (p.kind) {
        case 'pond':
          pond(b, p);
          this.addPond(p);
          break;
        case 'campfire':
          campfire(b, p);
          this.addFire(p);
          break;
        case 'birdbath':
          birdbath(b, p);
          this.addBath(p);
          break;
        case 'swing':
          swingFrame(b, p);
          this.addSwing(p);
          break;
        case 'sandbox':
          sandbox(b, p);
          break;
        case 'doghouse':
          doghouse(b, p);
          break;
        case 'treehouse':
          this.ladders.push(treehouse(b, p));
          break;
        case 'gazebo':
          gazebo(b, p);
          break;
        case 'green':
          green(b, p);
          break;
        case 'fountain':
          fountain(b, p);
          break;
        case 'bench':
          bench(b, p);
          break;
        case 'chime':
          hook(b, p);
          this.addChime(p);
          break;
        case 'snowman':
          snowman(winter, p);
          break;
        case 'pumpkins':
          pumpkins(autumn, p);
          break;
        case 'bed':
          shrubBed(b, p);
          break;
      }
    }
    const cast = (part: Part): boolean =>
      part !== 'water' && part !== 'turf' && part !== 'ash' && part !== 'soil' && part !== 'lights';
    for (const mesh of b.bake(this.materials, this.group, { cast, name: 'Garden' }))
      this.owned.push(mesh.geometry);
    for (const [season, batch] of [
      ['winter', winter],
      ['autumn', autumn],
    ] as const) {
      const g = new Group();
      g.name = `Garden:${season}`;
      g.visible = false;
      for (const mesh of batch.bake(this.materials, g, { cast, name: 'Garden' }))
        this.owned.push(mesh.geometry);
      this.group.add(g);
      this.seasonal.set(season, g);
    }
  }

  private addPond(p: GardenPiece): void {
    const geo = koiGeometry();
    this.owned.push(geo);
    const n = 5;
    const mesh = new InstancedMesh(geo, this.koiMat, n);
    mesh.name = 'Garden:koi';
    const colors = ['#F07A3A', '#FFFFFF', '#F4B23E', '#F07A3A', '#E8E2D6'];
    const fish = Array.from({ length: n }, (_, i) => ({
      a: (i / n) * Math.PI * 2,
      r: 0.55 + (i % 3) * 0.32,
      w: (0.35 + (i % 2) * 0.18) * (i % 2 ? 1 : -1),
      px: p.x,
      pz: p.z,
    }));
    fish.forEach((_, i) => mesh.setColorAt(i, new Color(colors[i % colors.length])));
    mesh.frustumCulled = false;
    this.group.add(mesh);
    const ripple = new Mesh(new RingGeometry(0.1, 0.14, 24), this.rippleMat);
    ripple.rotation.x = -Math.PI / 2;
    ripple.visible = false;
    this.owned.push(ripple.geometry);
    this.group.add(ripple);
    this.ponds.push({
      piece: p,
      mesh,
      fish,
      feedUntil: 0,
      feedX: p.x,
      feedZ: p.z,
      ripple,
      rippleAge: 9,
    });
    this.placeKoi(this.ponds[this.ponds.length - 1] as Pond, 0);
  }

  private addFire(p: GardenPiece): void {
    const flames = new Group();
    flames.position.set(p.x, TERRAIN_Y + 0.12, p.z);
    for (const [x, z, h, r] of [
      [0, 0, 0.62, 0.17],
      [0.08, 0.05, 0.42, 0.11],
      [-0.07, -0.04, 0.46, 0.12],
    ] as const) {
      const g = new ConeGeometry(r, h, 6);
      g.translate(0, h / 2, 0);
      this.owned.push(g);
      const m = new Mesh(g, this.flame);
      m.position.set(x, 0, z);
      flames.add(m);
    }
    flames.visible = false;
    const glow = new Mesh(new RingGeometry(0.01, 2.2, 28), this.ember);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(p.x, TERRAIN_Y + 0.02, p.z);
    this.owned.push(glow.geometry);
    this.group.add(flames, glow);
    this.fires.push({ piece: p, flames, glow, lit: false, chosen: null });
  }

  private addSwing(p: GardenPiece): void {
    const P = frame(p);
    const seats: Group[] = [];
    for (const u of [-0.7, 0.7]) {
      const pivot = new Group();
      const [x, z] = P(u, 0);
      pivot.position.set(x, TERRAIN_Y + 2.22, z);
      pivot.rotation.y = p.yaw;
      const b = new Batch<Part>();
      for (const s of [-1, 1]) b.box('rope', s * 0.22, -0.84, 0, 0.02, 1.68, 0.02);
      b.box('red', 0, -1.7, 0, 0.55, 0.05, 0.24);
      for (const mesh of b.bake(this.materials, pivot, { name: 'Garden:swing' }))
        this.owned.push(mesh.geometry);
      this.group.add(pivot);
      seats.push(pivot);
    }
    this.swings.push({ piece: p, seats, amp: 0.05, rider: -1, guest: -1, angle: [0, 0] });
  }

  private addChime(p: GardenPiece): void {
    const P = frame(p);
    const [x, z] = P(0.34, 0);
    const tubes = new Group();
    tubes.position.set(x, TERRAIN_Y + 1.88, z);
    const b = new Batch<Part>();
    b.cyl('wood', 0, -0.08, 0, 0.08, 0.08, 0.025, 10);
    b.cyl('rope', 0, -0.04, 0, 0.005, 0.005, 0.08, 4);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const len = 0.28 + i * 0.05;
      b.cyl(
        'stoneLight',
        Math.cos(a) * 0.055,
        -0.1 - len / 2,
        Math.sin(a) * 0.055,
        0.009,
        0.009,
        len,
        6,
      );
    }
    b.cyl('woodDark', 0, -0.45, 0, 0.03, 0.03, 0.01, 8);
    for (const mesh of b.bake(this.materials, tubes, { name: 'Garden:chime' }))
      this.owned.push(mesh.geometry);
    this.group.add(tubes);
    this.chimes.push({ piece: p, tubes, amp: 0.03 });
  }

  private addBath(p: GardenPiece): void {
    const geo = birdGeometry();
    this.owned.push(geo);
    const birds = [0, 1].map(() => {
      const m = new Mesh(geo, this.birdMat);
      m.visible = false;
      m.castShadow = false;
      this.group.add(m);
      return m;
    });
    this.baths.push({ piece: p, birds, state: 0, t: 0, wait: 6 + Math.random() * 10 });
  }

  /** 0 day .. 1 night: the string lights and the campfire's glow follow */
  setNight(night: number): void {
    this.night = night;
    // a choice lasts until the day agrees with it (put out at night: it lights itself again the
    // next evening)
    if (this.lightsChosen === night > 0.45) this.lightsChosen = null;
    for (const f of this.fires) if (f.chosen === night > 0.55) f.chosen = null;
    const on = this.lightsChosen ?? night > 0.45;
    const g = glowLevel(night);
    if (on)
      this.lights.color
        .copy(LIGHTS_DAY)
        .lerp(LIGHTS_NIGHT, Math.min(1, night * 1.5))
        .multiplyScalar(1 + 0.6 * g);
    else this.lights.color.copy(LIGHTS_DAY).multiplyScalar(0.82);
    for (const f of this.fires) this.setLit(f, f.chosen ?? night > 0.55);
  }

  setSeason(season: Season | null): void {
    for (const [s, g] of this.seasonal) g.visible = s === season;
  }

  private setLit(f: Fire, lit: boolean): void {
    f.lit = lit;
    f.flames.visible = lit;
  }

  update(dt: number, viewer: { x: number; z: number } | null, reduced = false): void {
    this.clock += dt;
    const t = this.clock;
    const near = (p: GardenPiece): boolean =>
      viewer !== null && Math.hypot(viewer.x - p.x, viewer.z - p.z) < LIVE_RANGE;
    for (const pond of this.ponds) if (near(pond.piece)) this.updatePond(pond, dt, reduced);
    for (const f of this.fires) {
      const glowTo = f.lit ? 0.32 + 0.06 * Math.sin(t * 9.3) * Math.sin(t * 3.1) : 0;
      f.glow.visible = glowTo > 0.01;
      this.ember.opacity = glowTo * (0.5 + 0.5 * Math.min(1, this.night * 1.5));
      if (!f.lit || !near(f.piece)) continue;
      f.flames.children.forEach((c, i) => {
        const k = reduced
          ? 1
          : 0.85 + 0.25 * Math.sin(t * (11 + i * 3.7) + i) * Math.sin(t * (4.3 + i));
        c.scale.set(1 - (k - 1) * 0.4, k, 1 - (k - 1) * 0.4);
        c.rotation.y = t * (0.6 + i * 0.3);
      });
    }
    for (const s of this.swings) {
      if (!near(s.piece)) continue;
      // somebody sitting on it pumps it up to a good swing; left alone it dies down
      const most = s.rider >= 0 ? SWING_MAX : s.guest >= 0 ? GUEST_SWING : 0;
      if (s.amp < most) s.amp = Math.min(most, s.amp + dt * 0.1);
      else if (most === 0) s.amp = Math.max(0.04, s.amp - dt * 0.06);
      s.seats.forEach((seat, i) => {
        seat.rotation.set(0, s.piece.yaw, 0);
        const a = reduced ? 0 : s.amp * Math.sin(t * 2.05 + i * 1.3);
        s.angle[i] = a;
        seat.rotateX(a);
      });
    }
    for (const c of this.chimes) {
      if (!near(c.piece)) continue;
      c.amp = Math.max(0.02, c.amp - dt * 0.18);
      c.tubes.rotation.z = reduced ? 0 : c.amp * Math.sin(t * 5.2);
      c.tubes.rotation.x = reduced ? 0 : c.amp * 0.7 * Math.sin(t * 3.7 + 1);
    }
    for (const bath of this.baths) if (near(bath.piece)) this.updateBath(bath, dt);
  }

  private placeKoi(pond: Pond, now: number): void {
    const feeding = now < pond.feedUntil;
    pond.fish.forEach((f, i) => {
      let tx: number;
      let tz: number;
      if (feeding) {
        const a = f.a * 2.5;
        tx = pond.feedX + Math.cos(a) * 0.25;
        tz = pond.feedZ + Math.sin(a) * 0.25;
      } else {
        tx = pond.piece.x + Math.cos(f.a) * f.r * 1.15;
        tz = pond.piece.z + Math.sin(f.a) * f.r * 0.8;
      }
      // ease toward the target, facing the way it swims
      const dx = tx - f.px;
      const dz = tz - f.pz;
      f.px += dx * Math.min(1, feeding ? 0.08 : 0.25);
      f.pz += dz * Math.min(1, feeding ? 0.08 : 0.25);
      const yaw = Math.atan2(dx, dz);
      _q.setFromAxisAngle(UP, Number.isFinite(yaw) && Math.hypot(dx, dz) > 1e-4 ? yaw : 0);
      _m.compose(
        _v.set(f.px, TERRAIN_Y + 0.16, f.pz),
        _q,
        _s.set(1, 1, 1 + 0.08 * Math.sin(now * 6 + i)),
      );
      pond.mesh.setMatrixAt(i, _m);
    });
    pond.mesh.instanceMatrix.needsUpdate = true;
  }

  private updatePond(pond: Pond, dt: number, reduced: boolean): void {
    const feeding = this.clock < pond.feedUntil;
    for (const f of pond.fish) f.a += (reduced ? 0.3 : 1) * f.w * dt * (feeding ? 2.5 : 1);
    this.placeKoi(pond, this.clock);
    if (pond.rippleAge < 1.6) {
      pond.rippleAge += dt;
      const k = pond.rippleAge / 1.6;
      pond.ripple.visible = true;
      pond.ripple.scale.setScalar(1 + k * 6);
      this.rippleMat.opacity = 0.55 * (1 - k);
    } else pond.ripple.visible = false;
  }

  private updateBath(bath: Bath, dt: number): void {
    const p = bath.piece;
    bath.t += dt;
    const day = this.night < 0.4;
    const show = (on: boolean): void => {
      for (const m of bath.birds) m.visible = on;
    };
    if (bath.state === 0) {
      show(false);
      bath.wait -= dt;
      if (bath.wait <= 0 && day) {
        bath.state = 1;
        bath.t = 0;
      }
      return;
    }
    const perch = (i: number): [number, number, number] => {
      const a = i * 2.6 + 0.4;
      return [p.x + Math.cos(a) * 0.34, TERRAIN_Y + 0.93, p.z + Math.sin(a) * 0.34];
    };
    show(true);
    bath.birds.forEach((m, i) => {
      const [x, y, z] = perch(i);
      const from = 2.6 + i;
      if (bath.state === 1) {
        // gliding down from the sky beside the bath
        const k = Math.min(1, bath.t / (1.3 + i * 0.3));
        const e = 1 - (1 - k) * (1 - k);
        m.position.set(x + (1 - e) * from, y + (1 - e) * 2.4, z - (1 - e) * from * 0.5);
        m.rotation.set(0, Math.atan2(-from, from * 0.5), 0);
      } else if (bath.state === 2) {
        // perched: a hop and a peck now and then
        const hop = Math.max(0, Math.sin(bath.t * 3 + i * 2)) ** 8 * 0.05;
        m.position.set(x, y + hop, z);
        m.rotation.set(Math.max(0, Math.sin(bath.t * 1.7 + i)) ** 6 * 0.5, i * 2.6 + 2, 0);
      } else {
        const k = Math.min(1, bath.t / 1.2);
        m.position.set(x - k * from, y + k * k * 3, z + k * from * 0.6);
      }
    });
    if (bath.state === 1 && bath.t > 2) {
      bath.state = 2;
      bath.t = 0;
    } else if (bath.state === 2 && bath.t > 9) {
      bath.state = 3;
      bath.t = 0;
    } else if (bath.state === 3 && bath.t > 1.3) {
      bath.state = 0;
      bath.wait = 18 + Math.random() * 25;
    }
  }

  /** The prompts the crosshair can reach from `feet` (world metres) */
  targets(feet: { x: number; z: number }): GardenTarget[] {
    const out: GardenTarget[] = [];
    const add = (id: string, label: string, p: GardenPiece, r: number, y1: number): void => {
      if (Math.hypot(feet.x - p.x, feet.z - p.z) > PROMPT_REACH + r) return;
      out.push({ id, label, x: p.x, z: p.z, r, y0: TERRAIN_Y, y1: TERRAIN_Y + y1 });
    };
    this.ponds.forEach((p, i) => add(`pond:${i}`, 'Feed the koi', p.piece, 2, 0.6));
    this.fires.forEach((f, i) =>
      add(`fire:${i}`, f.lit ? 'Put out the campfire' : 'Light the campfire', f.piece, 0.7, 0.8),
    );
    this.swings.forEach((s, i) => add(`swing:${i}`, 'Swing', s.piece, 1.4, 2.3));
    this.chimes.forEach((c, i) => {
      const P = frame(c.piece);
      const [x, z] = P(0.34, 0);
      add(`chime:${i}`, 'Ring the wind chime', { ...c.piece, x, z }, 0.3, 2);
    });
    this.baths.forEach((b, i) => add(`bath:${i}`, 'Top up the bird bath', b.piece, 0.45, 1));
    for (const p of this.pieces)
      if (p.kind === 'gazebo')
        add(
          `lights:${p.id}`,
          this.lightsOn() ? 'Switch off the string lights' : 'Switch on the string lights',
          p,
          2.1,
          2.6,
        );
    return out;
  }

  devSwings(): { x: number; z: number }[] {
    return this.swings.map((s) => ({ x: s.piece.x, z: s.piece.z }));
  }

  /** Where to sit on swing `i` (the seat nearer `feet`, world metres) and which way to face */
  swingSeat(
    i: number,
    feet: { x: number; z: number },
  ): { seat: number; x: number; z: number; yaw: number; surface: number; pivotY: number } | null {
    const s = this.swings[i];
    if (!s) return null;
    const P = frame(s.piece);
    let best = 0;
    let bestD = Infinity;
    const at = [-0.7, 0.7].map((u) => P(u, 0));
    at.forEach(([x, z], k) => {
      if (k === s.guest) return;
      const d = Math.hypot((x as number) - feet.x, (z as number) - feet.z);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    });
    const [x, z] = at[best] as [number, number];
    return { seat: best, x, z, yaw: s.piece.yaw, surface: SWING_SEAT_Y, pivotY: TERRAIN_Y + 2.22 };
  }

  get swingCount(): number {
    return this.swings.length;
  }

  guestSeat(i: number): { seat: number; x: number; z: number; yaw: number } | null {
    const s = this.swings[i];
    if (!s || s.guest >= 0) return null;
    const [x, z] = frame(s.piece)(0.7, 0);
    return { seat: 1, x, z, yaw: s.piece.yaw };
  }

  setGuest(i: number, seat: number): void {
    const s = this.swings[i];
    if (s) s.guest = seat;
  }

  /** Does the user swing here? */
  ownerOn(i: number): boolean {
    return (this.swings[i]?.rider ?? -1) >= 0;
  }

  seatAngle(i: number, seat: number): number {
    return this.swings[i]?.angle[seat] ?? 0;
  }

  setRider(i: number, seat: number): void {
    const s = this.swings[i];
    if (s) s.rider = seat;
  }

  pump(i: number): void {
    const s = this.swings[i];
    if (s) s.amp = Math.min(SWING_MAX + 0.1, s.amp + 0.14);
  }

  /** How far the rider's seat has swung now (radians; forward along the swing's yaw is positive) */
  swingAngle(i: number): number {
    const s = this.swings[i];
    return s && s.rider >= 0 ? (s.angle[s.rider] ?? 0) : 0;
  }

  private lightsOn(): boolean {
    return this.lightsChosen ?? this.night > 0.45;
  }

  // Do the thing a prompt offers; returns the sound it makes (or null when there is no such
  // prompt).
  interact(
    id: string,
    feet: { x: number; z: number } | null = null,
  ): 'splash' | 'crackle' | 'swing' | 'chime' | 'click' | 'pour' | null {
    const [kind, ref] = id.split(':');
    const i = Number(ref);
    switch (kind) {
      case 'pond': {
        const pond = this.ponds[i];
        if (!pond) return null;
        // the koi come to the edge nearest the user
        const p = pond.piece;
        const dx = (feet?.x ?? p.x) - p.x;
        const dz = (feet?.z ?? p.z) - p.z;
        const d = Math.hypot(dx, dz) || 1;
        pond.feedX = p.x + (dx / d) * 1.1;
        pond.feedZ = p.z + (dz / d) * 0.8;
        pond.feedUntil = this.clock + 7;
        pond.rippleAge = 0;
        pond.ripple.position.set(pond.feedX, TERRAIN_Y + 0.21, pond.feedZ);
        return 'splash';
      }
      case 'fire': {
        const f = this.fires[i];
        if (!f) return null;
        f.chosen = !f.lit;
        this.setLit(f, f.chosen);
        return f.lit ? 'crackle' : 'click';
      }
      case 'swing': {
        const s = this.swings[i];
        if (!s) return null;
        s.amp = 0.75;
        return 'swing';
      }
      case 'chime': {
        const c = this.chimes[i];
        if (!c) return null;
        c.amp = 0.35;
        return 'chime';
      }
      case 'bath': {
        const b = this.baths[i];
        if (!b) return null;
        if (b.state === 0) {
          b.state = 1;
          b.t = 0;
        }
        return 'pour';
      }
      case 'lights': {
        this.lightsChosen = !this.lightsOn();
        this.setNight(this.night);
        return 'click';
      }
      default:
        return null;
    }
  }

  /** the state for the capture script and the tests */
  describe(): Record<string, unknown> {
    return {
      pieces: this.pieces.map((p) => p.kind),
      fires: this.fires.map((f) => f.lit),
      feeding: this.ponds.map((p) => this.clock < p.feedUntil),
      swings: this.swings.map((s) => Math.round(s.amp * 100) / 100),
      birds: this.baths.map((b) => b.state),
      lights: this.lightsOn(),
      ladders: this.ladders.length,
      seasonal: [...this.seasonal].filter(([, g]) => g.visible).map(([s]) => s),
    };
  }

  dispose(): void {
    for (const g of this.owned) g.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
    for (const m of [this.flame, this.ember, this.rippleMat, this.koiMat, this.birdMat])
      m.dispose();
    for (const p of this.ponds) p.mesh.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}
