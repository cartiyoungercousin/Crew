import {
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { DressPiece } from './dressPlan';
import { at, type Parts } from './pieces';

const pick = <T>(list: readonly T[], i: number): T => list[i % list.length] as T;
const HALF = Math.PI / 2;

function rbox(w: number, h: number, d: number, r: number, seg = 2): BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) * 0.999);
}

const DARK = '#2F2A28';
const STEEL = '#D8D2C8';
const GREY = '#5B5550';
const CREAM = '#FFF9EE';
const BRASS = '#C9A15B';
const GEAR = ['#E76F51', '#2A9D8F', '#3E7CB1'];

/** A wall of mirror panels with a slim rail at hand height (piece.width: how wide it is) */
function mirrorWall(p: Parts, piece: DressPiece): void {
  const w = piece.width ?? 3.6;
  const h = 1.95;
  const n = Math.max(2, Math.round(w / 1.2));
  const pw = w / n;
  p.box(w + 0.08, h + 0.08, 0.02, 0, -0.04, 0.01, pick(['#8A5A3C', DARK, CREAM], piece.variant));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + pw * (i + 0.5);
    p.box(pw - 0.014, h, 0.012, x, 0, 0.02, '#CFE3EA');
    // two soft bands of light across the glass
    const band = (dx: number, bw: number): void => {
      const g = new PlaneGeometry(bw, h * 0.98);
      const a = g.getAttribute('position');
      // (leaning: the top of the band is moved over)
      for (let k = 0; k < a.count; k++) a.setX(k, a.getX(k) + (a.getY(k) > 0 ? 0.13 : -0.13));
      p.add(at(g, x + dx, h / 2, 0.0268), '#E4F1F5');
    };
    band(-pw * 0.12, pw * 0.16);
    band(pw * 0.1, pw * 0.06);
  }
  const rail = new CylinderGeometry(0.018, 0.018, w - 0.1, 10);
  p.add(at(rail, 0, 0.72, 0.1, 0, 0, HALF), '#B07A4F');
  for (let i = 0; i <= n; i++) {
    const x = -w / 2 + 0.12 + ((w - 0.24) / n) * i;
    p.add(at(new CylinderGeometry(0.01, 0.01, 0.08, 8), x, 0.72, 0.06, HALF), STEEL);
  }
}

function plate(p: Parts, x: number, y: number, z: number, r: number, t: number, c: string): void {
  p.add(at(new CylinderGeometry(r, r, t, 18), x, y, z, 0, 0, HALF), c);
  p.add(at(new CylinderGeometry(r * 0.42, r * 0.42, t + 0.006, 14), x, y, z, 0, 0, HALF), STEEL);
}

function weightBench(p: Parts, piece: DressPiece): void {
  const c = pick(GEAR, piece.variant);
  // the bench
  p.add(at(rbox(0.32, 0.085, 1.16, 0.03), 0, 0.43, 0.12), c);
  p.add(at(rbox(0.3, 0.03, 1.12, 0.01, 1), 0, 0.372, 0.12), DARK);
  p.box(0.06, 0.05, 1.0, 0, 0.31, 0.12, GREY);
  for (const z of [-0.3, 0.56]) {
    p.box(0.05, 0.31, 0.05, 0, 0, z, GREY);
    p.add(at(rbox(0.44, 0.045, 0.06, 0.015, 1), 0, 0.0225, z), DARK);
  }
  // the rack with its hooks
  for (const e of [-1, 1]) {
    p.add(at(rbox(0.05, 1.0, 0.05, 0.012, 1), e * 0.52, 0.5, -0.42), GREY);
    p.add(at(rbox(0.055, 0.045, 0.5, 0.015, 1), e * 0.52, 0.0225, -0.36), DARK);
    p.box(0.05, 0.03, 0.11, e * 0.52, 0.9, -0.36, c);
    p.box(0.05, 0.06, 0.02, e * 0.52, 0.92, -0.315, c);
  }
  p.box(1.04, 0.05, 0.04, 0, 0.12, -0.42, GREY);
  // the barbell
  const y = 0.955;
  const z = -0.36;
  p.add(at(new CylinderGeometry(0.014, 0.014, 1.62, 10), 0, y, z, 0, 0, HALF), STEEL);
  for (const e of [-1, 1]) {
    plate(p, e * 0.62, y, z, 0.17, 0.04, c);
    plate(p, e * 0.672, y, z, 0.13, 0.035, DARK);
    p.add(at(new CylinderGeometry(0.026, 0.026, 0.03, 12), e * 0.715, y, z, 0, 0, HALF), STEEL);
  }
}

function treadmill(p: Parts, piece: DressPiece): void {
  const c = pick(GEAR, piece.variant);
  p.add(at(rbox(0.72, 0.12, 1.62, 0.04), 0, 0.09, 0.02), GREY);
  p.add(at(rbox(0.5, 0.02, 1.5, 0.008, 1), 0, 0.152, 0.06), DARK);
  for (let i = 0; i < 6; i++) p.box(0.48, 0.002, 0.012, 0, 0.162, -0.56 + i * 0.24, '#4A4540');
  for (const e of [-1, 1]) p.add(at(rbox(0.09, 0.03, 1.5, 0.012, 1), e * 0.305, 0.158, 0.06), c);
  // the motor's hood at the front, two posts, the console with its screen and the handrails
  p.add(at(rbox(0.7, 0.14, 0.32, 0.05), 0, 0.19, -0.62), DARK);
  p.box(0.5, 0.012, 0.03, 0, 0.255, -0.5, c);
  for (const e of [-1, 1]) {
    p.add(at(rbox(0.05, 1.02, 0.07, 0.02, 1), e * 0.32, 0.66, -0.63, -0.08), GREY);
    p.add(at(new CylinderGeometry(0.02, 0.02, 0.52, 10), e * 0.32, 0.92, -0.42, HALF), DARK);
    p.add(at(new SphereGeometry(0.024, 10, 8), e * 0.32, 0.92, -0.16), c);
  }
  p.add(at(rbox(0.7, 0.3, 0.06, 0.025), 0, 1.2, -0.66, -0.32), DARK);
  p.add(at(new PlaneGeometry(0.34, 0.17), 0, 1.215, -0.623, -0.32), '#74B9E8');
  p.add(at(new PlaneGeometry(0.24, 0.02), 0, 1.24, -0.628, -0.32), CREAM);
  for (const x of [-0.25, 0.25])
    p.add(
      at(new CylinderGeometry(0.03, 0.03, 0.012, 14), x, 1.19, -0.63, HALF - 0.32),
      x < 0 ? c : '#8DC27A',
    );
}

function wallBars(p: Parts, piece: DressPiece): void {
  const wood = pick(['#B07A4F', '#C99A6B', '#8A5A3C'], piece.variant);
  const h = 2.25;
  for (const x of [-0.44, 0, 0.44])
    p.add(at(rbox(0.045, h, 0.09, 0.012, 1), x, h / 2, -0.03), wood);
  for (let i = 0; i < 11; i++)
    p.add(
      at(new CylinderGeometry(0.018, 0.018, 0.88, 10), 0, 0.2 + i * 0.195, 0.02, 0, 0, HALF),
      '#D9B48A',
    );
  for (const [x, r] of [
    [-0.24, 0.1],
    [-0.21, 0.085],
  ] as const)
    p.add(at(new TorusGeometry(r, 0.011, 6, 20), x, 1.05, 0.05, 0, 0, 0, [1, 2.2, 1]), '#E9C46A');
}

/** A punching bag hanging from its own stand, with gloves over the base */
function punchBag(p: Parts, piece: DressPiece): void {
  const c = pick(['#A2342E', '#2F4A7A', DARK], piece.variant);
  for (const e of [-1, 1]) p.add(at(rbox(0.07, 0.06, 0.94, 0.02, 1), e * 0.36, 0.03, 0), GREY);
  p.add(at(rbox(0.8, 0.06, 0.08, 0.02, 1), 0, 0.03, -0.42), GREY);
  p.add(at(rbox(0.08, 2.1, 0.08, 0.02, 1), 0, 1.08, -0.42), GREY);
  p.add(at(rbox(0.07, 0.07, 0.62, 0.02, 1), 0, 2.13, -0.14), GREY);
  const strut = new BoxGeometry(0.04, 0.42, 0.04);
  p.add(at(strut, 0, 1.97, -0.27, 0.78), GREY);
  // the chains and the bag: leather with two bands
  for (const e of [-1, 1])
    p.add(
      at(new CylinderGeometry(0.006, 0.006, 0.2, 6), e * 0.06, 1.99, 0.1, 0, 0, -e * 0.5),
      STEEL,
    );
  const z = 0.1;
  p.cyl(0.17, 0.17, 1.0, 0, 0.88, z, c, 'solid', 22);
  p.add(at(new SphereGeometry(0.17, 22, 8, 0, Math.PI * 2, HALF, HALF), 0, 0.88, z, 0, 0, 0, [1, 0.4, 1]), c); // prettier-ignore
  p.cyl(0.15, 0.17, 0.035, 0, 1.88, z, DARK, 'solid', 22);
  for (const y of [1.0, 1.72]) p.cyl(0.1725, 0.1725, 0.05, 0, y, z, CREAM, 'solid', 22);
  for (const e of [-1, 1]) {
    const gx = e * 0.09 + 0.22;
    p.add(at(new SphereGeometry(0.075, 12, 10), gx, 0.12, -0.4, 0, 0, 0, [0.9, 0.95, 1.15]), c);
    p.cyl(0.05, 0.045, 0.06, gx, 0.17, -0.43, CREAM, 'solid', 12);
  }
}

function sparMat(p: Parts, piece: DressPiece): void {
  const s = piece.width ?? 3.6;
  const c = pick(GEAR, piece.variant);
  p.add(at(rbox(s, 0.016, s, 0.02, 1), 0, 0.008, 0), DARK);
  const n = Math.max(3, Math.round((s - 0.6) / 0.75));
  const q = (s - 0.6) / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      p.box(
        q - 0.008,
        0.004,
        q - 0.008,
        -s / 2 + 0.3 + q * (i + 0.5),
        0.016,
        -s / 2 + 0.3 + q * (j + 0.5),
        (i + j) % 2 ? '#94B0DA' : '#6E8FC0',
      );
  for (const e of [-1, 1]) {
    p.box(s - 0.36, 0.0045, 0.05, 0, 0.016, e * (s / 2 - 0.2), c);
    p.box(0.05, 0.0045, s - 0.36, e * (s / 2 - 0.2), 0.016, 0, c);
  }
}

/** the screen on the wall (piece.width wide) */
export function wallScreen(p: Parts, piece: DressPiece): void {
  const w = piece.width ?? 2.6;
  const h = w * 0.5625;
  p.add(at(rbox(w + 0.07, h + 0.07, 0.05, 0.015, 1), 0, h / 2, 0.025), DARK);
  p.add(at(new PlaneGeometry(w, h), 0, h / 2, 0.0508), '#1C2028');
  p.box(0.014, 0.008, 0.004, w / 2 - 0.05, -0.028, 0.05, '#E8744A');
  p.add(at(new PlaneGeometry(w, h), 0, h / 2, 0.0514), '#FFFFFF', 'screen');
}

function screenDrapes(p: Parts, piece: DressPiece): void {
  const half = (piece.width ?? 2.6) / 2 + 0.05;
  const [c, dark] = pick(
    [
      ['#9C2F33', '#7D2328'],
      ['#2F4A7A', '#233A61'],
      ['#6D3F6E', '#543055'],
    ] as const,
    piece.variant,
  );
  const top = 2.66;
  const foot = 0.06;
  p.add(at(new CylinderGeometry(0.02, 0.02, half * 2 + 0.72, 10), 0, top + 0.03, 0.08, 0, 0, HALF), BRASS); // prettier-ignore
  for (const e of [-1, 1]) {
    p.add(at(new SphereGeometry(0.036, 12, 8), e * (half + 0.37), top + 0.03, 0.08), BRASS);
    for (let i = 0; i < 6; i++) {
      const x = e * (half + 0.035 + i * 0.058);
      const d = 0.085 + (i % 2) * 0.02;
      const fold = new CylinderGeometry(0.034, 0.038, top - foot, 10);
      p.add(at(fold, x, (top + foot) / 2, d, 0, 0, 0, [1, 1, 1.15]), i % 2 ? c : dark);
    }
    // the tie that gathers it
    p.add(at(rbox(0.37, 0.05, 0.1, 0.02, 1), e * (half + 0.18), 1.05, 0.105), BRASS);
  }
}

/** A tall speaker on its foot */
function speaker(p: Parts, piece: DressPiece): void {
  const c = pick([DARK, '#5E3F2C', '#3A3F4A'], piece.variant);
  p.add(at(rbox(0.28, 0.03, 0.3, 0.01, 1), 0, 0.015, 0), DARK);
  p.add(at(rbox(0.23, 1.02, 0.25, 0.025), 0, 0.54, 0), c);
  p.add(at(rbox(0.2, 0.96, 0.02, 0.008, 1), 0, 0.54, 0.122), '#1C1A1A');
  for (const [y, r] of [
    [0.27, 0.078],
    [0.49, 0.078],
    [0.71, 0.05],
    [0.87, 0.03],
  ] as const) {
    p.add(at(new TorusGeometry(r, 0.009, 6, 20), 0, y, 0.134), STEEL);
    p.add(at(new CylinderGeometry(r * 0.94, r * 0.5, 0.02, 18), 0, y, 0.128, HALF), GREY);
    p.add(at(new SphereGeometry(r * 0.32, 10, 6), 0, y, 0.133), DARK);
  }
}

/** A triangle of cloth from three corners, seen from both sides */
function cloth(a: number[], b: number[], c: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...b], 3));
  g.computeVertexNormals();
  g.setAttribute('uv', new Float32BufferAttribute(new Array(12).fill(0), 2));
  return g;
}

function playTent(p: Parts, piece: DressPiece): void {
  const [c, trim] = pick(
    [
      ['#F2E8CF', '#E76F51'],
      ['#94B0DA', '#F2E8CF'],
      ['#F2DC9B', '#2A9D8F'],
    ] as const,
    piece.variant,
  );
  const r = 0.58;
  const top = 1.42;
  const apex = [0, top, 0];
  const corner = (sx: number, sz: number): number[] => [sx * r, 0.012, sz * r];
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    // (the poles run on past the knot)
    const len = Math.hypot(r, r, top) * 1.12;
    const lean = Math.atan2(Math.hypot(r, r), top);
    const pole = new CylinderGeometry(0.014, 0.014, len, 8);
    pole.translate(0, len / 2, 0);
    p.add(at(pole, sx * r, 0, sz * r, -sz * lean * 0.707, 0, sx * lean * 0.707), '#B07A4F');
  }
  p.add(cloth(corner(-1, -1), corner(1, -1), apex), c);
  p.add(cloth(corner(-1, -1), corner(-1, 1), apex), c);
  p.add(cloth(corner(1, -1), corner(1, 1), apex), c);
  // the front: two flaps tied back, a band of the trim colour over the opening
  for (const e of [-1, 1]) {
    p.add(cloth([e * r, 0.012, r], [e * r * 0.42, 0.55, r * 0.63], apex), c);
    p.add(cloth([e * r, 0.012, r], [e * r * 0.72, 0.012, r + 0.03], [e * r * 0.42, 0.55, r * 0.63]), trim); // prettier-ignore
  }
  p.add(at(new CylinderGeometry(0.03, 0.03, 0.05, 10), 0, top + 0.005, 0), trim);
  p.add(at(rbox(0.94, 0.03, 0.94, 0.015, 1), 0, 0.016, 0), trim);
  p.add(at(rbox(0.36, 0.14, 0.24, 0.06), -0.14, 0.1, -0.2, 0.2, 0.3), '#E9C46A');
  p.add(at(rbox(0.32, 0.13, 0.22, 0.06), 0.18, 0.1, -0.16, 0.1, -0.35), '#F28B82');
  for (let i = 1; i < 6; i++) {
    const k = i / 6;
    for (const e of [-1, 1])
      p.add(
        at(new SphereGeometry(0.018, 8, 6), e * r * k, top * (1 - k) + 0.01, r * k + 0.02),
        '#FFF3D0',
        'sconceGlow',
      );
  }
}

/** A wooden toy chest, its lid open, full to the brim */
function toyChest(p: Parts, piece: DressPiece): void {
  const c = pick(['#94B0DA', '#F2C9A0', '#8FB89A'], piece.variant);
  p.add(at(rbox(0.8, 0.36, 0.42, 0.02), 0, 0.2, 0), c);
  for (const e of [-1, 1]) p.box(0.05, 0.37, 0.43, e * 0.36, 0.02, 0, CREAM);
  p.box(0.12, 0.05, 0.012, 0, 0.28, 0.21, BRASS);
  p.box(0.72, 0.01, 0.34, 0, 0.375, 0, '#8A5A3C');
  p.add(at(rbox(0.82, 0.04, 0.42, 0.015, 1), 0, 0.57, -0.25, -1.35), CREAM);
  // toys looking out: a ball, blocks, a bear's head, a ring stack, a drum stick
  p.add(at(new SphereGeometry(0.095, 16, 12), -0.23, 0.44, 0.03), '#E76F51');
  p.add(at(new TorusGeometry(0.0925, 0.007, 6, 22), -0.23, 0.44, 0.03, 0.7, 0.4), CREAM);
  p.add(at(rbox(0.09, 0.09, 0.09, 0.01, 1), -0.05, 0.42, 0.08, 0.3, 0.5, 0.2), '#2A9D8F');
  p.add(at(rbox(0.08, 0.08, 0.08, 0.01, 1), -0.08, 0.45, -0.07, 0.1, 0.2, 0.5), '#E9C46A');
  const fur = '#B07A4F';
  p.add(at(new SphereGeometry(0.085, 12, 10), 0.12, 0.46, 0), fur);
  p.add(at(new SphereGeometry(0.035, 10, 8), 0.12, 0.44, 0.072), '#F2E8CF');
  p.add(at(new SphereGeometry(0.011, 6, 5), 0.12, 0.45, 0.106), DARK);
  for (const e of [-1, 1]) {
    p.add(at(new SphereGeometry(0.03, 8, 6), 0.12 + e * 0.062, 0.53, 0), fur);
    p.add(at(new SphereGeometry(0.009, 6, 5), 0.12 + e * 0.03, 0.48, 0.078), DARK);
  }
  for (let i = 0; i < 3; i++)
    p.add(
      at(new TorusGeometry(0.055 - i * 0.012, 0.018, 8, 16), 0.29, 0.4 + i * 0.036, 0.02, HALF),
      pick(['#F28B82', '#E9C46A', '#74B9E8'], i),
    );
  // one block that did not make it
  p.add(at(rbox(0.08, 0.08, 0.08, 0.01, 1), 0.3, 0.04, 0.3, 0, 0.4), '#E76F51');
}

function rockingHorse(p: Parts, piece: DressPiece): void {
  const [coat, mane] = pick(
    [
      ['#D9B48A', '#5E3F2C'],
      ['#F2E8CF', '#A26769'],
      ['#B07A4F', '#F2DC9B'],
    ] as const,
    piece.variant,
  );
  const red = '#C8553D';
  // the runners: arcs that touch the floor in the middle
  for (const e of [-1, 1])
    for (let i = 0; i < 9; i++) {
      const a = -0.52 + i * 0.13;
      const R = 0.9;
      p.add(
        at(rbox(0.035, 0.035, 0.125, 0.01, 1), e * 0.14, 0.018 + R * (1 - Math.cos(a)), R * Math.sin(a), -a), // prettier-ignore
        red,
      );
    }
  for (const z of [-0.26, 0.26]) p.box(0.3, 0.025, 0.05, 0, 0.055, z, red);
  // the legs, the body, the neck and the head (it looks to the front)
  for (const e of [-1, 1])
    for (const f of [-1, 1])
      p.add(
        at(new CylinderGeometry(0.032, 0.026, 0.36, 10), e * 0.105, 0.24, f * 0.22, -f * 0.16, 0, e * 0.14), // prettier-ignore
        coat,
      );
  p.add(at(new SphereGeometry(0.15, 16, 12), 0, 0.47, 0, 0, 0, 0, [0.8, 0.84, 1.75]), coat);
  p.add(at(new CylinderGeometry(0.062, 0.095, 0.3, 12), 0, 0.65, 0.23, 0.5), coat);
  p.add(at(rbox(0.105, 0.125, 0.24, 0.045), 0, 0.8, 0.37, 0.3), coat);
  p.add(at(rbox(0.095, 0.085, 0.07, 0.03), 0, 0.77, 0.46, 0.3), CREAM);
  for (const e of [-1, 1]) {
    p.add(at(new ConeGeometry(0.024, 0.075, 8), e * 0.035, 0.895, 0.29, -0.15, 0, -e * 0.15), coat);
    p.add(at(new SphereGeometry(0.012, 8, 6), e * 0.054, 0.825, 0.375), DARK);
  }
  for (let i = 0; i < 6; i++)
    p.add(
      at(new SphereGeometry(0.038, 8, 6), 0, 0.87 - i * 0.052, 0.245 - i * 0.027, 0, 0, 0, [0.55, 1, 1]), // prettier-ignore
      mane,
    );
  for (let i = 0; i < 4; i++)
    p.add(
      at(new SphereGeometry(0.036, 8, 6), 0, 0.5 - i * 0.055, -0.275 - i * 0.02, 0, 0, 0, [0.7, 1.2, 0.8]), // prettier-ignore
      mane,
    );
  // the saddle, the bridle and the handle
  p.add(at(rbox(0.25, 0.05, 0.25, 0.024), 0, 0.592, -0.02), red);
  p.add(at(new CylinderGeometry(0.013, 0.013, 0.28, 10), 0, 0.72, 0.29, 0, 0, HALF), BRASS);
  p.add(at(rbox(0.112, 0.02, 0.09, 0.006, 1), 0, 0.79, 0.43, 0.3), red);
}

export function buildSet(p: Parts, piece: DressPiece): boolean {
  switch (piece.kind) {
    case 'mirrorWall':
      mirrorWall(p, piece);
      return true;
    case 'weightBench':
      weightBench(p, piece);
      return true;
    case 'treadmill':
      treadmill(p, piece);
      return true;
    case 'wallBars':
      wallBars(p, piece);
      return true;
    case 'punchBag':
      punchBag(p, piece);
      return true;
    case 'sparMat':
      sparMat(p, piece);
      return true;
    case 'screenDrapes':
      screenDrapes(p, piece);
      return true;
    case 'speaker':
      speaker(p, piece);
      return true;
    case 'playTent':
      playTent(p, piece);
      return true;
    case 'toyChest':
      toyChest(p, piece);
      return true;
    case 'rockingHorse':
      rockingHorse(p, piece);
      return true;
    default:
      return false;
  }
}
