import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Euler,
  Quaternion,
  Vector3,
} from 'three';
import type { DressPiece } from './dressPlan';
import { buildMore } from './morePieces';
import { buildSet } from './roomSets';

export type PartRole =
  | 'solid'
  | 'art'
  | 'glow'
  | 'foliage'
  | 'spin'
  | 'hourHand'
  | 'minuteHand'
  | 'sconceGlow'
  | 'screen';

export interface Part {
  role: PartRole;
  geo: BufferGeometry;
  color: string;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _s = new Vector3();
const _p = new Vector3();

/** Place a geometry: translate, rotate (x, y, z radians), scale */
export function at(
  g: BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  s: [number, number, number] = [1, 1, 1],
): BufferGeometry {
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(s[0], s[1], s[2]));
  g.applyMatrix4(_m);
  return g;
}

export class Parts {
  readonly list: Part[] = [];
  box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: string,
    role: PartRole = 'solid',
    ry = 0,
  ): void {
    this.list.push({ role, geo: at(new BoxGeometry(w, h, d), x, y + h / 2, z, 0, ry), color });
  }
  cyl(
    rt: number,
    rb: number,
    h: number,
    x: number,
    y: number,
    z: number,
    color: string,
    role: PartRole = 'solid',
    seg = 14,
  ): void {
    this.list.push({ role, geo: at(new CylinderGeometry(rt, rb, h, seg), x, y + h / 2, z), color });
  }
  add(geo: BufferGeometry, color: string, role: PartRole = 'solid'): void {
    this.list.push({ role, geo, color });
  }
}

const WOODS = ['#8A5A3C', '#B07A4F', '#5E3F2C'];
const MUGS = ['#F28B82', '#FFF1D6', '#74B9E8', '#8FB89A'];
const BOOKS = [
  '#C8553D',
  '#E8B04B',
  '#4F7F7A',
  '#7C6FB0',
  '#F2DC9B',
  '#3E5C76',
  '#D98E73',
  '#9BB06B',
];
const FRAMES = ['#5E3F2C', '#FFF9EE', '#C9A15B'];

export function books(
  p: Parts,
  n: number,
  x0: number,
  y: number,
  z: number,
  seed: number,
  standing: boolean,
): number {
  let x = x0;
  for (let i = 0; i < n; i++) {
    const color = BOOKS[(seed + i * 3) % BOOKS.length] as string;
    if (standing) {
      const h = 0.18 + ((seed >> i) % 5) * 0.015;
      const t = 0.03 + ((seed >> (i + 2)) % 3) * 0.008;
      p.box(t, h, 0.15, x + t / 2, y, z, color);
      x += t + 0.004;
    } else {
      const t = 0.035 + ((seed >> i) % 3) * 0.008;
      p.box(
        0.2 - (i % 2) * 0.03,
        t,
        0.15 - (i % 3) * 0.015,
        x,
        y,
        z,
        color,
        'solid',
        ((seed + i) % 5) * 0.12 - 0.2,
      );
      y += t;
    }
  }
  return standing ? x : y;
}

function art(p: Parts, piece: DressPiece): void {
  const wide = (piece.width ?? 0.62) > 0.9;
  const w = piece.width ?? 0.62;
  const h = wide ? Math.min(0.85, w * 0.62) : Math.min(0.82, w * 1.32);
  const frame = FRAMES[piece.variant % FRAMES.length] as string;
  const t = 0.04;
  p.box(w + t * 2, t, 0.035, 0, h / 2, 0.0175, frame);
  p.box(w + t * 2, t, 0.035, 0, -h / 2 - t, 0.0175, frame);
  p.box(t, h, 0.035, -w / 2 - t / 2, -h / 2, 0.0175, frame);
  p.box(t, h, 0.035, w / 2 + t / 2, -h / 2, 0.0175, frame);
  p.box(w, h, 0.012, 0, -h / 2, 0.006, '#F4ECE0');
  // the picture: a plane a hair in front of the backing, its UVs are moved into an atlas cell by
  // the builder
  const inset = wide ? 0.05 : 0.06;
  p.add(at(new PlaneGeometry(w - inset * 2, h - inset * 2), 0, 0, 0.0135), '#FFFFFF', 'art');
}

function clock(p: Parts, piece: DressPiece): void {
  const rim = ['#5E3F2C', '#2F2A28', '#C9A15B'][piece.variant % 3] as string;
  p.add(at(new CylinderGeometry(0.17, 0.17, 0.035, 28), 0, 0, 0.0175, Math.PI / 2), '#FFF6E6');
  p.add(at(new TorusGeometry(0.17, 0.016, 8, 28), 0, 0, 0.03), rim);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 0.135;
    p.box(
      i % 3 === 0 ? 0.012 : 0.007,
      i % 3 === 0 ? 0.03 : 0.018,
      0.004,
      Math.sin(a) * r,
      Math.cos(a) * r - 0.01,
      0.037,
      '#4A3B32',
      'solid',
      0,
    );
  }
  // the hands, pivoting at the centre (their own meshes: they keep real time)
  p.add(at(new BoxGeometry(0.014, 0.085, 0.005), 0, 0.034, 0.04), '#2F2A28', 'hourHand');
  p.add(at(new BoxGeometry(0.009, 0.125, 0.005), 0, 0.054, 0.044), '#2F2A28', 'minuteHand');
  p.cyl(0.012, 0.012, 0.012, 0, 0, 0.045, '#C9A15B');
}

function shelf(p: Parts, piece: DressPiece): void {
  const wood = WOODS[piece.variant % WOODS.length] as string;
  p.box(1.0, 0.035, 0.22, 0, -0.035, 0, wood);
  p.box(0.025, 0.12, 0.16, -0.38, -0.155, -0.02, '#4A3B32');
  p.box(0.025, 0.12, 0.16, 0.38, -0.155, -0.02, '#4A3B32');
  const end = books(p, 9, -0.44, 0, 0, piece.variant * 13 + 5, true);
  // a bookend, a tiny pot and a framed photo on the rest
  p.box(0.03, 0.12, 0.12, end + 0.03, 0, 0, '#C9A15B');
  p.cyl(0.045, 0.035, 0.07, 0.3, 0, 0.0, '#D98E73');
  p.add(at(new SphereGeometry(0.06, 8, 6), 0.3, 0.12, 0, 0, 0, 0, [1, 0.8, 1]), '#6FA36B');
}

function floorLamp(p: Parts, piece: DressPiece): void {
  const metal = ['#C9A15B', '#2F2A28', '#FFF9EE'][piece.variant % 3] as string;
  p.cyl(0.16, 0.18, 0.03, 0, 0, 0, metal, 'solid', 20);
  p.cyl(0.014, 0.014, 1.38, 0, 0.03, 0, metal, 'solid', 8);
  p.cyl(0.16, 0.24, 0.3, 0, 1.33, 0, '#FBE7C4', 'glow', 20);
  p.add(at(new SphereGeometry(0.05, 10, 8), 0, 1.38, 0), '#FFF3D0', 'glow');
}

function deskLamp(p: Parts, piece: DressPiece): void {
  const c = ['#E8744A', '#8FB89A', '#2F2A28'][piece.variant % 3] as string;
  p.cyl(0.07, 0.08, 0.025, 0, 0, 0, c, 'solid', 16);
  p.add(at(new CylinderGeometry(0.01, 0.01, 0.3, 8), 0, 0.17, -0.03, -0.25), c);
  p.add(at(new CylinderGeometry(0.01, 0.01, 0.24, 8), 0, 0.37, 0.04, 0.9), c);
  p.add(at(new ConeGeometry(0.075, 0.12, 16, 1, true), 0, 0.4, 0.15, -2.1), c);
  p.add(at(new SphereGeometry(0.03, 8, 6), 0, 0.375, 0.17), '#FFF3D0', 'glow');
}

function plantPot(p: Parts, piece: DressPiece): void {
  const pot = ['#D98E73', '#FFF1D6', '#4F7F7A'][piece.variant % 3] as string;
  p.cyl(0.19, 0.15, 0.36, 0, 0, 0, pot, 'solid', 16);
  p.cyl(0.2, 0.2, 0.03, 0, 0.34, 0, pot, 'solid', 16);
  p.cyl(0.175, 0.175, 0.01, 0, 0.35, 0, '#5B4334', 'solid', 16);
  const greens = ['#5E9C63', '#78B36E', '#4B8A5B', '#8DC27A'];
  if (piece.variant % 5 === 3) {
    // a monstera: big round leaves on long stems, fanning out
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.4;
      const len = 0.42 + (i % 3) * 0.12;
      const lean = 0.5 + (i % 2) * 0.2;
      const sx = Math.cos(a) * Math.sin(lean) * len;
      const sz = Math.sin(a) * Math.sin(lean) * len;
      const sy = 0.36 + Math.cos(lean) * len;
      p.add(
        at(
          new CylinderGeometry(0.008, 0.01, len, 5),
          sx / 2,
          0.36 + (sy - 0.36) / 2,
          sz / 2,
          Math.sin(a) * lean,
          0,
          -Math.cos(a) * lean,
        ),
        '#5E8C4A',
        'foliage',
      );
      p.add(
        at(
          new CylinderGeometry(0.16, 0.16, 0.012, 12),
          sx * 1.12,
          sy + 0.02,
          sz * 1.12,
          Math.sin(a) * 0.45,
          a,
          -Math.cos(a) * 0.45,
          [1, 1, 0.75],
        ),
        greens[i % greens.length] as string,
        'foliage',
      );
    }
    return;
  }
  if (piece.variant % 5 === 4) {
    // a round cactus with a few pups and a pink flower
    p.add(
      at(new SphereGeometry(0.15, 12, 10), 0, 0.5, 0, 0, 0, 0, [1, 1.15, 1]),
      '#5E9C63',
      'foliage',
    );
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      p.add(
        at(
          new BoxGeometry(0.012, 0.3, 0.02),
          Math.cos(a) * 0.147,
          0.5,
          Math.sin(a) * 0.147,
          0,
          -a,
          0,
        ),
        '#4B8A5B',
        'foliage',
      );
    }
    p.add(at(new SphereGeometry(0.06, 8, 6), 0.13, 0.4, 0.08), '#78B36E', 'foliage');
    p.add(at(new SphereGeometry(0.045, 8, 6), -0.12, 0.39, -0.07), '#78B36E', 'foliage');
    p.add(at(new ConeGeometry(0.04, 0.05, 8), 0, 0.69, 0, Math.PI), '#F2A7B5', 'foliage');
    return;
  }
  if (piece.variant % 3 === 0) {
    // a snake plant: tall blades
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const h = 0.55 + (i % 3) * 0.15;
      p.add(
        at(
          new BoxGeometry(0.06, h, 0.012),
          Math.cos(a) * 0.06,
          0.36 + h / 2,
          Math.sin(a) * 0.06,
          Math.sin(a) * 0.15,
          -a,
          Math.cos(a) * 0.15,
        ),
        greens[i % greens.length] as string,
        'foliage',
      );
    }
  } else {
    // a leafy plant: rounded clumps of leaves
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + piece.variant;
      const r = i < 5 ? 0.16 : 0.06;
      const y = 0.6 + (i % 4) * 0.13;
      p.add(
        at(
          new SphereGeometry(0.15, 9, 7),
          Math.cos(a) * r,
          y,
          Math.sin(a) * r,
          0,
          a,
          0,
          [1, 0.55, 1.25],
        ),
        greens[(i + piece.variant) % greens.length] as string,
        'foliage',
      );
    }
    p.add(at(new CylinderGeometry(0.012, 0.016, 0.45, 6), 0, 0.57, 0), '#6B5338', 'foliage');
  }
}

function basket(p: Parts, piece: DressPiece): void {
  const weave = ['#C9A16E', '#B8875A', '#D9BC8C'][piece.variant % 3] as string;
  const throwC = ['#F28B82', '#8FB89A', '#74B9E8'][piece.variant % 3] as string;
  p.cyl(0.2, 0.17, 0.34, 0, 0, 0, weave, 'solid', 18);
  for (let i = 0; i < 4; i++)
    p.add(
      at(new TorusGeometry(0.19 - i * 0.008, 0.008, 4, 24), 0, 0.06 + i * 0.08, 0, Math.PI / 2),
      '#A97E50',
    );
  p.add(at(new SphereGeometry(0.2, 12, 8), 0, 0.33, 0, 0, 0, 0, [0.95, 0.35, 0.95]), throwC);
  p.box(0.16, 0.22, 0.04, 0.1, 0.16, 0.19, throwC, 'solid', 0.3);
}

function mug(p: Parts, piece: DressPiece): void {
  const c = MUGS[piece.variant % MUGS.length] as string;
  p.cyl(0.04, 0.036, 0.095, 0, 0, 0, c, 'solid', 14);
  p.cyl(0.034, 0.034, 0.004, 0, 0.088, 0, '#5B3A26', 'solid', 14);
  p.add(at(new TorusGeometry(0.026, 0.008, 6, 10), 0.045, 0.05, 0, 0, 0, 0), c);
}

function notes(p: Parts, piece: DressPiece): void {
  const c = ['#F6D06F', '#F2A7B5', '#9ED4C8', '#BFD7F2'][piece.variant % 4] as string;
  p.box(0.08, 0.018, 0.08, 0, 0, 0, c);
  p.box(0.13, 0.008, 0.012, 0.09, 0, 0.03, '#3E5C76', 'solid', 0.4);
}

function kettle(p: Parts, piece: DressPiece): void {
  const c = ['#E8744A', '#FFF1D6', '#8FB89A'][piece.variant % 3] as string;
  p.cyl(0.075, 0.095, 0.17, 0, 0, 0, c, 'solid', 16);
  p.cyl(0.03, 0.05, 0.03, 0, 0.17, 0, c, 'solid', 12);
  p.cyl(0.015, 0.015, 0.02, 0, 0.2, 0, '#2F2A28', 'solid', 8);
  p.add(at(new CylinderGeometry(0.012, 0.02, 0.11, 8), 0.1, 0.11, 0, 0, 0, -0.9), c);
  p.add(
    at(new TorusGeometry(0.055, 0.01, 6, 12, Math.PI), -0.07, 0.17, 0, 0, 0, Math.PI / 2),
    '#2F2A28',
  );
}

function fruit(p: Parts, piece: DressPiece): void {
  // a shallow bowl, open side up (the lower half of a sphere, squashed), on a little foot, full of
  // fruit
  const bowl = ['#FFF1D6', '#4F7F7A', '#D98E73'][piece.variant % 3] as string;
  p.add(
    at(
      new SphereGeometry(0.15, 18, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      0,
      0.1,
      0,
      0,
      0,
      0,
      [1, 0.6, 1],
    ),
    bowl,
  );
  p.cyl(0.06, 0.07, 0.012, 0, 0, 0, bowl, 'solid', 14);
  p.cyl(0.135, 0.135, 0.008, 0, 0.085, 0, '#F2DEC0', 'solid', 18);
  const fruits = ['#F28B4B', '#E84A4A', '#F6D06F', '#8DC27A', '#F28B4B', '#C0392B'];
  for (let i = 0; i < 6; i++) {
    const a = (i / 5) * Math.PI * 2 + piece.variant;
    const top = i === 5;
    p.add(
      at(
        new SphereGeometry(0.045, 10, 8),
        top ? 0.01 : Math.cos(a) * 0.075,
        top ? 0.165 : 0.115 + (i % 2) * 0.015,
        top ? 0 : Math.sin(a) * 0.075,
      ),
      fruits[(i + piece.variant) % fruits.length] as string,
    );
  }
  // a banana lying across the top
  p.add(
    at(
      new TorusGeometry(0.07, 0.016, 6, 10, Math.PI * 0.8),
      -0.02,
      0.15,
      0.02,
      Math.PI / 2,
      0.3,
      0,
    ),
    '#F6D06F',
  );
}

function jars(p: Parts): void {
  const fill = ['#C98B4E', '#F2DC9B', '#7A5A44'];
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.1;
    const h = 0.16 - i * 0.025;
    p.cyl(0.04, 0.04, h, x, 0, 0, '#D6E4E8', 'solid', 12);
    p.cyl(0.036, 0.036, h * 0.7, x, 0.005, 0, fill[i] as string, 'solid', 12);
    p.cyl(0.043, 0.043, 0.02, x, h, 0, '#5E3F2C', 'solid', 12);
  }
}

function recordPlayer(p: Parts, piece: DressPiece): void {
  p.box(0.46, 0.09, 0.36, 0, 0, 0, '#7A5A44');
  p.box(0.44, 0.012, 0.34, 0, 0.09, 0, '#3B302B');
  // the platter and the record spin (their own mesh); the label is part of it
  p.add(at(new CylinderGeometry(0.15, 0.15, 0.016, 32), -0.04, 0.11, 0), '#1E1B1A', 'spin');
  p.add(at(new CylinderGeometry(0.05, 0.05, 0.018, 20), -0.04, 0.111, 0), '#F28B82', 'spin');
  p.add(at(new BoxGeometry(0.03, 0.006, 0.03), -0.04 + 0.1, 0.122, 0), '#FFF1D6', 'spin');
  // the tone arm
  p.cyl(0.02, 0.02, 0.03, 0.16, 0.1, -0.12, '#C9A15B', 'solid', 10);
  p.add(at(new BoxGeometry(0.012, 0.01, 0.22), 0.11, 0.135, -0.04, 0, 0.45, 0), '#C9A15B');
  // the dust cover's hinges, the speed knob and the cue lever
  p.box(0.06, 0.02, 0.02, -0.14, 0.09, -0.17, '#2F2A28');
  p.box(0.06, 0.02, 0.02, 0.1, 0.09, -0.17, '#2F2A28');
  p.cyl(0.015, 0.015, 0.012, 0.18, 0.09, 0.13, '#C9A15B', 'solid', 10);
  p.box(0.012, 0.025, 0.012, 0.19, 0.09, 0.02, '#2F2A28');
  // beside the TV (variant 1) it stands alone
  if (piece.variant === 1) {
    p.box(0.24, 0.24, 0.012, 0.09, 0, -0.205, '#E8B04B', 'solid', 0);
    return;
  }
  p.box(0.3, 0.3, 0.012, 0.42, 0, -0.08, '#E8B04B', 'solid', -0.2);
  p.box(0.12, 0.2, 0.12, -0.34, 0, 0, '#5E3F2C');
  p.cyl(0.035, 0.035, 0.01, -0.34, 0.12, 0.06, '#2F2A28');
}

export function buildPiece(piece: DressPiece): Part[] {
  const p = new Parts();
  switch (piece.kind) {
    case 'art':
      art(p, piece);
      break;
    case 'clock':
      clock(p, piece);
      break;
    case 'shelf':
      shelf(p, piece);
      break;
    case 'floorLamp':
      floorLamp(p, piece);
      break;
    case 'deskLamp':
      deskLamp(p, piece);
      break;
    case 'plantPot':
      plantPot(p, piece);
      break;
    case 'mug':
      mug(p, piece);
      break;
    case 'basket':
      basket(p, piece);
      break;
    case 'books':
      books(p, 3, 0, 0, 0, piece.variant * 7 + 3, false);
      break;
    case 'notes':
      notes(p, piece);
      break;
    case 'kettle':
      kettle(p, piece);
      break;
    case 'fruit':
      fruit(p, piece);
      break;
    case 'jars':
      jars(p);
      break;
    case 'record':
      recordPlayer(p, piece);
      break;
    default:
      if (!buildSet(p, piece)) buildMore(p, piece);
  }
  return p.list;
}

/** Give a geometry a flat vertex colour (for the merged solids) and keep only what the merge needs */
export function colored(geo: BufferGeometry, color: string): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.getAttribute('position').count;
  const c = new Color(color);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new Float32BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

export function intoCell(
  geo: BufferGeometry,
  cell: number,
  cols: number,
  rows: number,
): BufferGeometry {
  const uv = geo.getAttribute('uv');
  const cx = cell % cols;
  const cy = Math.floor(cell / cols);
  const pad = 0.004;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(
      i,
      (cx + pad + u * (1 - pad * 2)) / cols,
      1 - (cy + pad + (1 - v) * (1 - pad * 2)) / rows,
    );
  }
  uv.needsUpdate = true;
  return geo;
}
