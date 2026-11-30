import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  TorusGeometry,
  Matrix4,
  PlaneGeometry,
  SphereGeometry,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { DressPiece } from './dressPlan';
import { at, type Parts, type PartRole } from './pieces';

const pick = <T>(list: readonly T[], i: number): T =>
  list[((i % list.length) + list.length) % list.length] as T;

function rbox(w: number, h: number, d: number, r: number, seg = 2): BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) * 0.999);
}

/** Apply one matrix to several geometries and add them */
function addAll(
  p: Parts,
  m: Matrix4,
  list: [BufferGeometry, string][],
  role: PartRole = 'solid',
): void {
  for (const [g, c] of list) p.add(g.applyMatrix4(m), c, role);
}

const SOFT = [
  '#E9C46A',
  '#F4A261',
  '#E76F51',
  '#2A9D8F',
  '#8AB17D',
  '#F2E8CF',
  '#A26769',
  '#6D597A',
  '#94B0DA',
  '#D98E73',
  '#F28B82',
  '#7C9EB2',
];
const METALS = ['#C9A15B', '#2F2A28', '#D8D2C8'];
const WOODS = ['#8A5A3C', '#B07A4F', '#5E3F2C', '#C99A6B'];

function cushion(p: Parts, piece: DressPiece): void {
  const s = piece.width ?? 0.42;
  const v = piece.variant;
  const main = pick(SOFT, v);
  const accent = pick(SOFT, v * 7 + 5);
  const lean = 0.32;
  const m = new Matrix4()
    .makeTranslation(0, (s / 2) * Math.cos(lean) + 0.03, 0.02)
    .multiply(new Matrix4().makeRotationX(-lean));
  const list: [BufferGeometry, string][] = [[rbox(s, s, 0.15, 0.065, 3), main]];
  switch (v % 4) {
    case 1:
      // piping: a thin plate a little bigger than the cushion shows round its edge
      list.push([rbox(s + 0.025, s + 0.025, 0.035, 0.02, 1), accent]);
      break;
    case 2:
      list.push([new BoxGeometry(s + 0.004, s * 0.22, 0.145), accent]);
      break;
    case 3:
      list.push([at(new CylinderGeometry(0.02, 0.02, 0.02, 10), 0, 0, 0.07, Math.PI / 2), accent]);
      list.push([at(new CylinderGeometry(0.02, 0.02, 0.02, 10), 0, 0, -0.07, Math.PI / 2), accent]);
      break;
    default:
      break;
  }
  addAll(p, m, list);
}

// A knitted throw over a sofa's arm
function throwBlanket(p: Parts, piece: DressPiece): void {
  const aw = piece.width ?? 0.18;
  const drop = piece.length ?? 0.25;
  const a = pick(SOFT, piece.variant + 3);
  const b = pick(['#FFF9EE', '#2F2A28', '#F2DC9B'], piece.variant);
  const d = 0.46;
  const z = 0.04;
  p.add(at(rbox(aw + 0.06, 0.03, d, 0.012, 1), 0, 0.015, z), a);
  p.box(0.028, drop + 0.02, d, -(aw / 2 + 0.03), -drop, z, a);
  p.box(0.028, 0.3, d * 0.96, aw / 2 + 0.03, -0.29, z, a);
  for (const sz of [-0.15, 0.15]) {
    p.box(aw + 0.066, 0.034, 0.045, 0, -0.002, z + sz, b);
    p.box(0.032, drop + 0.02, 0.045, -(aw / 2 + 0.03), -drop + 0.001, z + sz, b);
    p.box(0.032, 0.3, 0.045, aw / 2 + 0.03, -0.29, z + sz, b);
  }
}

function blanket(p: Parts, piece: DressPiece): void {
  const w = (piece.width ?? 1.0) + 0.04;
  const a = pick(SOFT, piece.variant + 1);
  const b = pick(['#FFF9EE', '#F2DC9B', '#3E5C76'], piece.variant >> 2);
  const d = 0.5;
  p.add(at(rbox(w, 0.05, d, 0.02, 1), 0, 0.023, 0), a);
  p.box(0.03, 0.22, d, -w / 2 - 0.005, -0.19, 0, a);
  p.box(0.03, 0.22, d, w / 2 + 0.005, -0.19, 0, a);
  for (const z of [-0.16, 0.16]) {
    p.box(w + 0.006, 0.054, 0.05, 0, -0.004, z, b);
    p.box(0.034, 0.22, 0.05, -w / 2 - 0.005, -0.19, z, b);
    p.box(0.034, 0.22, 0.05, w / 2 + 0.005, -0.19, z, b);
  }
}

const RUGS: readonly (readonly [string, string, string])[] = [
  ['#B5523B', '#F2DC9B', '#3E5C76'],
  ['#3E5C76', '#E8D8B0', '#C8553D'],
  ['#6B8F71', '#F2E8CF', '#B5838D'],
  ['#8E5572', '#F4E3B2', '#4F7F7A'],
];

// A runner rug: a border, a row of diamonds down the middle and a fringe at the ends.
function runner(p: Parts, piece: DressPiece): void {
  const w = piece.width ?? 0.84;
  const l = piece.length ?? 3;
  const [a, b, c] = pick(RUGS, piece.variant);
  p.box(w, 0.012, l, 0, 0.002, 0, a);
  p.box(0.06, 0.014, l - 0.12, -(w / 2 - 0.09), 0.002, 0, b);
  p.box(0.06, 0.014, l - 0.12, w / 2 - 0.09, 0.002, 0, b);
  p.box(w - 0.12, 0.014, 0.06, 0, 0.002, -(l / 2 - 0.09), b);
  p.box(w - 0.12, 0.014, 0.06, 0, 0.002, l / 2 - 0.09, b);
  const n = Math.max(1, Math.floor((l - 0.4) / 0.55));
  for (let i = 0; i < n; i++) {
    const z = -((n - 1) * 0.55) / 2 + i * 0.55;
    p.box(0.17, 0.0135, 0.17, 0, 0.002, z, i % 2 === 0 ? c : b, 'solid', Math.PI / 4);
  }
  p.box(w - 0.06, 0.006, 0.04, 0, 0.002, -(l / 2 + 0.02), '#F4ECE0');
  p.box(w - 0.06, 0.006, 0.04, 0, 0.002, l / 2 + 0.02, '#F4ECE0');
}

function areaRug(p: Parts, piece: DressPiece): void {
  const w = piece.width ?? 2.4;
  const l = piece.length ?? 1.7;
  const [a, b, c] = pick(RUGS, piece.variant);
  p.box(w, 0.012, l, 0, 0.002, 0, a);
  const band = 0.13;
  p.box(band, 0.0135, l - 0.04, -(w / 2 - band / 2 - 0.02), 0.002, 0, b);
  p.box(band, 0.0135, l - 0.04, w / 2 - band / 2 - 0.02, 0.002, 0, b);
  p.box(w - 0.04 - band * 2, 0.0135, band, 0, 0.002, -(l / 2 - band / 2 - 0.02), b);
  p.box(w - 0.04 - band * 2, 0.0135, band, 0, 0.002, l / 2 - band / 2 - 0.02, b);
  // a fine line inside the border
  const i = band + 0.09;
  p.box(0.028, 0.014, l - i * 2, -(w / 2 - i), 0.002, 0, c);
  p.box(0.028, 0.014, l - i * 2, w / 2 - i, 0.002, 0, c);
  p.box(w - i * 2, 0.014, 0.028, 0, 0.002, -(l / 2 - i), c);
  p.box(w - i * 2, 0.014, 0.028, 0, 0.002, l / 2 - i, c);
  // a lattice of small diamonds over the field, clear of the medallion
  const inner = { w: w - i * 2 - 0.2, l: l - i * 2 - 0.2 };
  const step = 0.34;
  const nx = Math.max(0, Math.floor(inner.w / step));
  const nz = Math.max(0, Math.floor(inner.l / step));
  const med = Math.min(0.62, Math.min(w, l) * 0.32);
  for (let ix = 0; ix <= nx; ix++)
    for (let iz = 0; iz <= nz; iz++) {
      if ((ix + iz) % 2) continue;
      const x = -inner.w / 2 + (nx ? (ix * inner.w) / nx : inner.w / 2);
      const z = -inner.l / 2 + (nz ? (iz * inner.l) / nz : inner.l / 2);
      if (Math.abs(x) + Math.abs(z) < med * 0.95) continue;
      p.box(0.075, 0.0138, 0.075, x, 0.002, z, (ix + iz) % 4 ? b : c, 'solid', Math.PI / 4);
    }
  // the medallion: nested diamonds
  p.box(med, 0.0142, med, 0, 0.002, 0, c, 'solid', Math.PI / 4);
  p.box(med * 0.66, 0.0146, med * 0.66, 0, 0.002, 0, a, 'solid', Math.PI / 4);
  p.box(med * 0.3, 0.015, med * 0.3, 0, 0.002, 0, b, 'solid', Math.PI / 4);
  // a fringe at the two ends
  const n = Math.max(4, Math.floor((w - 0.08) / 0.06));
  for (let k = 0; k < n; k++) {
    const x = -(w - 0.08) / 2 + ((k + 0.5) * (w - 0.08)) / n;
    for (const e of [-1, 1]) p.box(0.022, 0.005, 0.07, x, 0.002, e * (l / 2 + 0.035), '#F4ECE0');
  }
}

function bathMat(p: Parts, piece: DressPiece): void {
  const [a, b] = pick(RUGS, piece.variant + 1);
  p.add(at(rbox(0.75, 0.016, 0.48, 0.03, 1), 0, 0.01, 0), a);
  p.box(0.6, 0.018, 0.04, 0, 0.002, -0.12, b);
  p.box(0.6, 0.018, 0.04, 0, 0.002, 0.12, b);
}

function tv(p: Parts, piece: DressPiece): void {
  const w = piece.width ?? 0.95;
  const h = w * 0.5625;
  const body = pick(['#24242A', '#2F2A28', '#3A3F4A'], piece.variant);
  p.add(at(rbox(0.36, 0.016, 0.2, 0.006, 1), 0, 0.008, 0), body);
  p.box(0.06, 0.11, 0.03, 0, 0.012, -0.02, body);
  p.add(at(rbox(w, h, 0.035, 0.012, 1), 0, 0.11 + h / 2, 0), body);
  p.add(at(new PlaneGeometry(w - 0.03, h - 0.03), 0, 0.11 + h / 2, 0.0181), '#121419');
  p.box(0.012, 0.006, 0.004, w / 2 - 0.05, 0.112, 0.017, '#E8744A');
  const screen = at(new PlaneGeometry(w - 0.03, h - 0.03), 0, 0.11 + h / 2, 0.0186);
  p.add(screen, '#FFFFFF', 'screen');
}

function gameConsole(p: Parts, piece: DressPiece): void {
  const c = pick(['#FFF9EE', '#2F2A28', '#3E5C76'], piece.variant);
  p.add(at(rbox(0.2, 0.045, 0.16, 0.012, 1), 0, 0.0225, 0), c);
  p.box(0.15, 0.004, 0.004, 0, 0.02, 0.081, '#74B9E8');
  // the controller
  const pad = pick(['#2F2A28', '#FFF9EE', '#E8744A'], piece.variant + 1);
  const m = new Matrix4()
    .makeTranslation(-0.36, 0.014, 0.12)
    .multiply(new Matrix4().makeRotationY(0.35));
  addAll(p, m, [
    [rbox(0.13, 0.028, 0.075, 0.012, 1), pad],
    [at(new SphereGeometry(0.03, 8, 6), -0.055, -0.002, 0.02, 0, 0, 0, [1, 0.5, 1]), pad],
    [at(new SphereGeometry(0.03, 8, 6), 0.055, -0.002, 0.02, 0, 0, 0, [1, 0.5, 1]), pad],
    [at(new CylinderGeometry(0.009, 0.009, 0.012, 8), -0.025, 0.018, -0.005), '#555'],
    [at(new CylinderGeometry(0.009, 0.009, 0.012, 8), 0.025, 0.018, 0.012), '#555'],
    [at(new BoxGeometry(0.008, 0.006, 0.008), 0.04, 0.016, -0.012), '#E84A4A'],
    [at(new BoxGeometry(0.008, 0.006, 0.008), 0.052, 0.016, -0.002), '#8DC27A'],
  ]);
}

function remote(p: Parts): void {
  p.add(at(rbox(0.045, 0.018, 0.16, 0.008, 1), 0, 0.009, 0), '#2F2A28');
  p.box(0.012, 0.004, 0.012, 0, 0.017, -0.05, '#E84A4A');
  p.box(0.025, 0.004, 0.025, 0, 0.017, 0.0, '#555');
  p.box(0.025, 0.004, 0.04, 0, 0.017, 0.045, '#444');
}

/** The photo album: a thick book with a photo on its cover (E opens the album) */
function album(p: Parts): void {
  p.add(at(rbox(0.32, 0.05, 0.25, 0.01, 1), 0, 0.025, 0), '#7A3B2E');
  p.box(0.305, 0.04, 0.235, 0.008, 0.005, 0, '#FFF6E6');
  p.box(0.03, 0.052, 0.252, -0.145, 0, 0, '#5E2A20');
  p.box(0.15, 0.003, 0.11, 0.02, 0.05, -0.01, '#F4ECE0');
  p.box(0.12, 0.004, 0.08, 0.02, 0.05, -0.01, '#74B9E8');
  p.box(0.12, 0.0045, 0.03, 0.02, 0.05, 0.015, '#8DC27A');
  p.box(0.08, 0.004, 0.015, 0.02, 0.05, 0.075, '#C9A15B');
}

function mirror(p: Parts, piece: DressPiece): void {
  const w = piece.width ?? 0.52;
  const h = w > 0.55 ? 0.8 : 1.0;
  const frame = pick(['#C9A15B', '#5E3F2C', '#FFF9EE'], piece.variant);
  const t = 0.05;
  p.add(at(rbox(w + t * 2, t, 0.04, 0.012, 1), 0, h / 2 + t / 2, 0.02), frame);
  p.add(at(rbox(w + t * 2, t, 0.04, 0.012, 1), 0, -h / 2 - t / 2, 0.02), frame);
  p.add(at(rbox(t, h, 0.04, 0.012, 1), -w / 2 - t / 2, 0, 0.02), frame);
  p.add(at(rbox(t, h, 0.04, 0.012, 1), w / 2 + t / 2, 0, 0.02), frame);
  p.add(at(new PlaneGeometry(w, h), 0, 0, 0.012), '#B9D4DE');
  // the light on the glass: two soft streaks
  p.add(at(new PlaneGeometry(0.06, h * 0.8), -w * 0.18, 0.02, 0.0135, 0, 0, 0.45), '#E3F0F4');
  p.add(at(new PlaneGeometry(0.025, h * 0.6), -w * 0.02, 0.06, 0.0135, 0, 0, 0.45), '#E3F0F4');
}

// A wall sconce: a round plate, a short arm and an open shade (its shade and bulb glow at night).
function sconce(p: Parts, piece: DressPiece): void {
  const metal = pick(METALS, piece.variant);
  // (drawn 1.35 times the measures below: at 1.8 m on a 3 m wall a smaller one read as a speck)
  const k = 1.35;
  p.add(at(new CylinderGeometry(0.055 * k, 0.055 * k, 0.02, 16), 0, 0, 0.01, Math.PI / 2), metal);
  p.box(0.018 * k, 0.018 * k, 0.12 * k, 0, -0.009 * k, 0.07 * k, metal);
  p.add(at(new CylinderGeometry(0.018 * k, 0.018 * k, 0.04 * k, 8), 0, 0.01 * k, 0.13 * k), metal);
  p.add(
    at(new CylinderGeometry(0.09 * k, 0.055 * k, 0.15 * k, 16, 1, true), 0, 0.1 * k, 0.13 * k),
    '#FBE7C4',
    'sconceGlow',
  );
  p.add(at(new SphereGeometry(0.028 * k, 8, 6), 0, 0.06 * k, 0.13 * k), '#FFF3D0', 'sconceGlow');
}

function towelRail(p: Parts, piece: DressPiece): void {
  const chrome = '#D8D2C8';
  p.add(at(new CylinderGeometry(0.012, 0.012, 0.62, 8), 0, 0, 0.07, 0, 0, Math.PI / 2), chrome);
  p.box(0.02, 0.02, 0.07, -0.3, -0.01, 0.035, chrome);
  p.box(0.02, 0.02, 0.07, 0.3, -0.01, 0.035, chrome);
  const a = pick(SOFT, piece.variant + 4);
  const b = pick(['#FFF9EE', '#94B0DA', '#F2DC9B'], piece.variant);
  for (const [x, c] of [
    [-0.14, a],
    [0.15, b],
  ] as const) {
    p.box(0.25, 0.46, 0.022, x, -0.45, 0.086, c);
    p.box(0.25, 0.3, 0.022, x, -0.29, 0.052, c);
    p.box(0.252, 0.03, 0.05, x, -0.006, 0.07, c);
  }
}

/** an acoustic guitar leaning back against the wall */
function guitar(p: Parts, piece: DressPiece): void {
  const body = pick(['#C8803E', '#7A3B2E', '#2F2A28'], piece.variant);
  const top = pick(['#E8B064', '#C8803E', '#F2DEC0'], piece.variant);
  const m = new Matrix4()
    .makeTranslation(0, -0.04, 0.04)
    .multiply(new Matrix4().makeRotationX(-0.13));
  addAll(p, m, [
    [at(new SphereGeometry(0.19, 14, 10), 0, 0.24, 0, 0, 0, 0, [1, 1, 0.27]), body],
    [at(new SphereGeometry(0.145, 14, 10), 0, 0.5, 0, 0, 0, 0, [1, 1, 0.27]), body],
    [at(new CylinderGeometry(0.17, 0.17, 0.004, 18), 0, 0.25, 0.049, Math.PI / 2), top],
    [at(new CylinderGeometry(0.13, 0.13, 0.004, 18), 0, 0.5, 0.037, Math.PI / 2), top],
    [at(new CylinderGeometry(0.048, 0.048, 0.006, 16), 0, 0.42, 0.045, Math.PI / 2), '#2F2A28'],
    [at(new BoxGeometry(0.11, 0.02, 0.012), 0, 0.22, 0.055), '#2F2A28'],
    [at(new BoxGeometry(0.05, 0.5, 0.026), 0, 0.86, 0.02), '#5E3F2C'],
    [at(new BoxGeometry(0.075, 0.16, 0.022), 0, 1.18, 0.012), '#2F2A28'],
    [at(new BoxGeometry(0.022, 0.86, 0.003), 0, 0.68, 0.054), '#F4ECE0'],
  ]);
  for (let i = 0; i < 3; i++)
    for (const s of [-1, 1])
      p.add(
        at(
          new CylinderGeometry(0.007, 0.007, 0.03, 6),
          s * 0.045,
          1.13 + i * 0.04,
          0.01,
          0,
          0,
          Math.PI / 2,
        ).applyMatrix4(m),
        '#D8D2C8',
      );
}

function utensils(p: Parts, piece: DressPiece): void {
  const crock = pick(['#FFF1D6', '#4F7F7A', '#D98E73'], piece.variant);
  p.cyl(0.055, 0.05, 0.13, 0, 0, 0, crock, 'solid', 14);
  p.cyl(0.05, 0.05, 0.004, 0, 0.125, 0, '#5B4334', 'solid', 14);
  const tools: [number, number, number, string][] = [
    [-0.02, 0.2, 0.25, '#B07A4F'],
    [0.025, -0.25, 0.3, '#2F2A28'],
    [0.0, 0.05, 0.27, '#C9A15B'],
    [-0.015, -0.1, 0.22, '#B07A4F'],
  ];
  for (const [x, tilt, len, c] of tools) {
    p.add(
      at(
        new CylinderGeometry(0.006, 0.006, len, 6),
        x,
        0.1 + len / 2 - 0.05,
        x * 0.6,
        tilt,
        0,
        tilt * 0.6,
      ),
      c,
    );
    p.add(
      at(
        new SphereGeometry(0.022, 8, 6),
        x + Math.sin(tilt * 0.6) * -len * 0.5,
        0.05 + len,
        x * 0.6 + Math.sin(tilt) * len * 0.45,
        0,
        0,
        0,
        [1, 1.3, 0.4],
      ),
      c,
    );
  }
}

function cuttingBoard(p: Parts, piece: DressPiece): void {
  const wood = pick(WOODS, piece.variant + 1);
  p.add(at(rbox(0.36, 0.022, 0.24, 0.02, 1), 0, 0.011, 0), wood);
  p.add(at(new CylinderGeometry(0.016, 0.016, 0.024, 10), 0.15, 0.011, 0), '#5B4334');
  // a knife and a loaf or two tomatoes
  p.box(0.16, 0.004, 0.03, -0.04, 0.022, 0.07, '#D8D2C8', 'solid', 0.15);
  p.box(0.08, 0.016, 0.022, 0.08, 0.022, 0.09, '#2F2A28', 'solid', 0.15);
  if (piece.variant % 2 === 0) {
    p.add(
      at(new SphereGeometry(0.07, 12, 8), -0.04, 0.06, -0.03, 0, 0.3, 0, [1.5, 0.7, 0.9]),
      '#D9A05B',
    );
    p.add(
      at(new SphereGeometry(0.069, 12, 8), -0.04, 0.062, -0.03, 0, 0.3, 0, [1.48, 0.6, 0.6]),
      '#E8B97A',
    );
  } else {
    p.add(at(new SphereGeometry(0.035, 10, 8), -0.06, 0.055, -0.04), '#E84A4A');
    p.add(
      at(new SphereGeometry(0.035, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0.02, 0.022, -0.05),
      '#E84A4A',
    );
    p.add(at(new CylinderGeometry(0.034, 0.034, 0.002, 10), 0.02, 0.023, -0.05), '#F28B82');
  }
}

function toaster(p: Parts, piece: DressPiece): void {
  const c = pick(['#E8744A', '#D8D2C8', '#8FB89A'], piece.variant);
  p.add(at(rbox(0.26, 0.17, 0.15, 0.04, 2), 0, 0.085, 0), c);
  p.box(0.18, 0.006, 0.025, 0, 0.168, -0.03, '#2F2A28');
  p.box(0.18, 0.006, 0.025, 0, 0.168, 0.03, '#2F2A28');
  p.box(0.025, 0.04, 0.02, 0.14, 0.09, 0, '#2F2A28');
  p.box(0.27, 0.01, 0.16, 0, 0, 0, '#2F2A28');
}

function soap(p: Parts, piece: DressPiece): void {
  const c = pick(['#8DC27A', '#F28B82', '#74B9E8'], piece.variant);
  p.cyl(0.03, 0.03, 0.12, 0, 0, 0, c, 'solid', 10);
  p.cyl(0.01, 0.01, 0.03, 0, 0.12, 0, '#FFF9EE', 'solid', 8);
  p.box(0.03, 0.01, 0.01, 0.012, 0.145, 0, '#FFF9EE');
  p.box(0.09, 0.03, 0.06, -0.07, 0, 0.03, '#F6D06F', 'solid', 0.3);
  p.box(0.09, 0.012, 0.06, -0.07, 0.03, 0.03, '#78B36E', 'solid', 0.3);
}

function pot(p: Parts, piece: DressPiece): void {
  const c = pick(['#C8553D', '#3E5C76', '#D8D2C8'], piece.variant);
  p.cyl(0.115, 0.105, 0.12, 0, 0.004, 0, c, 'solid', 18);
  p.cyl(0.12, 0.12, 0.014, 0, 0.124, 0, c, 'solid', 18);
  p.add(at(new SphereGeometry(0.11, 14, 6, 0, Math.PI * 2, 0, 0.5), 0, 0.09, 0), c);
  p.cyl(0.018, 0.018, 0.03, 0, 0.145, 0, '#2F2A28', 'solid', 8);
  p.box(0.05, 0.02, 0.03, -0.14, 0.09, 0, '#2F2A28');
  p.box(0.05, 0.02, 0.03, 0.14, 0.09, 0, '#2F2A28');
}

function magnets(p: Parts, piece: DressPiece): void {
  const notes = ['#F6D06F', '#F2A7B5', '#9ED4C8', '#BFD7F2', '#FFF9EE'];
  const spots: [number, number, number][] = [
    [-0.1, 0.25, 0.1],
    [0.04, 0.18, -0.12],
    [-0.16, -0.02, -0.05],
    [0.02, -0.12, 0.08],
  ];
  spots.forEach(([x, y, rot], i) => {
    p.add(
      at(new BoxGeometry(0.1, 0.1, 0.003), x, y, 0.0015, 0, 0, rot),
      pick(notes, piece.variant + i),
    );
    p.add(
      at(new CylinderGeometry(0.013, 0.013, 0.01, 10), x, y + 0.04, 0.006, Math.PI / 2),
      pick(['#E84A4A', '#74B9E8', '#8DC27A', '#F6D06F'], i + piece.variant),
    );
  });
  // the drawing: a house and a sun
  p.add(at(new BoxGeometry(0.15, 0.2, 0.003), -0.04, 0.05, 0.003, 0, 0, 0.04), '#FFFFFF');
  p.add(at(new BoxGeometry(0.06, 0.05, 0.002), -0.05, 0.0, 0.0055, 0, 0, 0.04), '#E84A4A');
  p.add(
    at(new ConeGeometry(0.05, 0.04, 3), -0.05, 0.045, 0.0055, 0, 0, 0.04, [1, 1, 0.05]),
    '#5E3F2C',
  );
  p.add(
    at(new CylinderGeometry(0.018, 0.018, 0.002, 10), 0.0, 0.11, 0.0055, Math.PI / 2),
    '#F6D06F',
  );
  p.add(at(new BoxGeometry(0.13, 0.015, 0.002), -0.04, -0.035, 0.0055, 0, 0, 0.04), '#8DC27A');
}

function vase(p: Parts, piece: DressPiece): void {
  const c = pick(['#4F7F7A', '#FFF1D6', '#D98E73', '#3E5C76'], piece.variant);
  p.add(at(new CylinderGeometry(0.035, 0.05, 0.18, 14), 0, 0.09, 0), c);
  p.add(at(new SphereGeometry(0.055, 12, 8), 0, 0.06, 0, 0, 0, 0, [1, 0.8, 1]), c);
  const heads = ['#F28B82', '#F6D06F', '#FFF9EE', '#B5838D', '#E76F51'];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + piece.variant;
    const lean = 0.18 + (i % 2) * 0.1;
    const len = 0.16 + (i % 3) * 0.04;
    p.add(
      at(
        new CylinderGeometry(0.004, 0.004, len, 5),
        Math.cos(a) * 0.02,
        0.17 + len / 2,
        Math.sin(a) * 0.02,
        Math.sin(a) * lean,
        0,
        -Math.cos(a) * lean,
      ),
      '#5E8C4A',
    );
    p.add(
      at(
        new SphereGeometry(0.026, 8, 6),
        Math.cos(a) * (0.02 + Math.sin(lean) * len),
        0.17 + Math.cos(lean) * len,
        Math.sin(a) * (0.02 + Math.sin(lean) * len),
      ),
      pick(heads, i + piece.variant),
    );
  }
}

function saltPepper(p: Parts): void {
  p.cyl(0.018, 0.02, 0.07, -0.03, 0, 0, '#FFF9EE', 'solid', 10);
  p.add(
    at(new SphereGeometry(0.018, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), -0.03, 0.07, 0),
    '#D8D2C8',
  );
  p.cyl(0.018, 0.02, 0.07, 0.03, 0, 0, '#2F2A28', 'solid', 10);
  p.add(
    at(new SphereGeometry(0.018, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0.03, 0.07, 0),
    '#D8D2C8',
  );
}

function penCup(p: Parts, piece: DressPiece): void {
  const c = pick(['#3E5C76', '#E8B04B', '#2F2A28', '#8FB89A'], piece.variant);
  p.cyl(0.036, 0.034, 0.095, 0, 0, 0, c, 'solid', 12);
  const pens: [number, number, number, string][] = [
    [-0.012, 0.2, 0.15, '#E84A4A'],
    [0.014, -0.18, 0.14, '#F6D06F'],
    [0.0, 0.05, 0.16, '#3E5C76'],
  ];
  for (const [x, tilt, len, col] of pens)
    p.add(
      at(
        new CylinderGeometry(0.0045, 0.0045, len, 6),
        x,
        0.04 + len / 2,
        x * 0.5,
        tilt,
        0,
        tilt * 0.5,
      ),
      col,
    );
  p.add(at(new BoxGeometry(0.012, 0.16, 0.004), 0.01, 0.12, -0.01, 0.12, 0, -0.25), '#C9A15B');
}

function papers(p: Parts, piece: DressPiece): void {
  const n = 3 + (piece.variant % 2);
  for (let i = 0; i < n; i++)
    p.box(
      0.21,
      0.004,
      0.29,
      (i % 2) * 0.006,
      i * 0.004,
      (i % 3) * 0.004,
      i === n - 1 ? '#FFFFFF' : '#F4ECE0',
      'solid',
      (i - 1) * 0.06,
    );
  p.box(0.03, 0.008, 0.012, -0.06, n * 0.004, -0.14, '#C9A15B');
  // a few lines of writing on the top sheet
  for (let k = 0; k < 4; k++)
    p.box(
      0.14 - (k % 2) * 0.04,
      0.0015,
      0.008,
      -0.01,
      n * 0.004,
      -0.08 + k * 0.035,
      '#9AA0AA',
      'solid',
      (n - 2) * 0.06,
    );
}

function succulent(p: Parts, piece: DressPiece): void {
  const pot = pick(['#D98E73', '#FFF1D6', '#3E5C76'], piece.variant);
  p.cyl(0.045, 0.035, 0.06, 0, 0, 0, pot, 'solid', 12);
  p.cyl(0.04, 0.04, 0.004, 0, 0.058, 0, '#5B4334', 'solid', 12);
  for (let ring = 0; ring < 2; ring++)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + ring * 0.5;
      const r = ring === 0 ? 0.028 : 0.012;
      p.add(
        at(
          new ConeGeometry(0.012, 0.045 - ring * 0.01, 5),
          Math.cos(a) * r,
          0.075 + ring * 0.012,
          Math.sin(a) * r,
          Math.sin(a) * (0.8 - ring * 0.4),
          0,
          -Math.cos(a) * (0.8 - ring * 0.4),
        ),
        ring === 0 ? '#78B36E' : '#9ED48A',
      );
    }
}

function alarm(p: Parts, piece: DressPiece): void {
  const c = pick(['#E8744A', '#74B9E8', '#FFF9EE'], piece.variant);
  p.add(at(new CylinderGeometry(0.05, 0.05, 0.035, 18), 0, 0.06, 0, Math.PI / 2), c);
  p.add(at(new CylinderGeometry(0.042, 0.042, 0.004, 18), 0, 0.06, 0.018, Math.PI / 2), '#FFF9EE');
  p.box(0.004, 0.03, 0.002, 0, 0.06, 0.021, '#2F2A28');
  p.box(0.022, 0.004, 0.002, 0.009, 0.06, 0.021, '#2F2A28');
  for (const s of [-1, 1]) {
    p.add(
      at(
        new SphereGeometry(0.02, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2),
        s * 0.03,
        0.1,
        0,
        0,
        0,
        -s * 0.4,
      ),
      '#C9A15B',
    );
    p.box(0.008, 0.03, 0.008, s * 0.03, 0, 0, '#2F2A28', 'solid', 0);
  }
}

function waterGlass(p: Parts): void {
  p.cyl(0.032, 0.028, 0.11, 0, 0, 0, '#D6E8EE', 'solid', 14);
  p.cyl(0.0295, 0.027, 0.07, 0, 0.004, 0, '#9FCBDD', 'solid', 14);
}

function photoFrame(p: Parts, piece: DressPiece): void {
  const f = pick(['#C9A15B', '#5E3F2C', '#FFF9EE', '#2F2A28'], piece.variant);
  const m = new Matrix4().makeTranslation(0, 0.09, 0).multiply(new Matrix4().makeRotationX(-0.2));
  addAll(p, m, [
    [rbox(0.15, 0.19, 0.02, 0.008, 1), f],
    [new BoxGeometry(0.11, 0.15, 0.022), '#F4ECE0'],
    [
      at(new BoxGeometry(0.09, 0.07, 0.024), 0, 0.02, 0),
      pick(['#74B9E8', '#8DC27A', '#F28B82', '#E9C46A'], piece.variant + 1),
    ],
    [
      at(new BoxGeometry(0.09, 0.04, 0.024), 0, -0.035, 0),
      pick(['#8DC27A', '#C8803E', '#94B0DA'], piece.variant),
    ],
  ]);
  p.box(0.02, 0.15, 0.012, 0, 0, -0.06, f, 'solid', 0);
}

function candle(p: Parts, piece: DressPiece): void {
  const jar = pick(['#F2DC9B', '#D6E8EE', '#F2A7B5', '#FFF1D6'], piece.variant);
  p.cyl(0.045, 0.045, 0.09, 0, 0, 0, jar, 'solid', 14);
  p.cyl(0.04, 0.04, 0.004, 0, 0.07, 0, '#FFF9EE', 'solid', 14);
  p.cyl(0.002, 0.002, 0.012, 0, 0.074, 0, '#2F2A28', 'solid', 4);
  p.add(at(new ConeGeometry(0.008, 0.022, 6), 0, 0.095, 0), '#FFC76B');
}

const PORCELAIN = '#F7F4EE';

function toilet(p: Parts): void {
  p.add(at(rbox(0.4, 0.38, 0.18, 0.03, 2), 0, 0.57, -0.24), PORCELAIN);
  p.add(at(rbox(0.42, 0.03, 0.2, 0.012, 1), 0, 0.775, -0.24), PORCELAIN);
  p.cyl(0.02, 0.02, 0.012, 0, 0.79, -0.24, '#D8D2C8', 'solid', 10);
  p.add(
    at(new CylinderGeometry(0.19, 0.13, 0.36, 18), 0, 0.18, 0.04, 0, 0, 0, [1, 1, 1.3]),
    PORCELAIN,
  );
  p.add(
    at(new CylinderGeometry(0.2, 0.2, 0.03, 18), 0, 0.375, 0.045, 0, 0, 0, [1, 1, 1.3]),
    '#FFFFFF',
  );
  p.add(
    at(new CylinderGeometry(0.12, 0.12, 0.004, 16), 0, 0.392, 0.05, 0, 0, 0, [1, 1, 1.3]),
    '#BFDCE6',
  );
}

function basin(p: Parts, piece: DressPiece): void {
  p.cyl(0.075, 0.11, 0.72, 0, 0, -0.06, PORCELAIN, 'solid', 14);
  p.add(at(rbox(0.56, 0.16, 0.42, 0.06, 2), 0, 0.8, 0), PORCELAIN);
  p.add(at(rbox(0.44, 0.01, 0.28, 0.004, 1), 0, 0.882, 0.02), '#CFE3EA');
  p.cyl(0.018, 0.018, 0.12, 0, 0.88, -0.17, '#D8D2C8', 'solid', 10);
  p.box(0.025, 0.02, 0.1, 0, 0.98, -0.13, '#D8D2C8');
  p.add(at(new SphereGeometry(0.02, 8, 6), 0.09, 0.9, -0.17), '#D8D2C8');
  p.add(at(new SphereGeometry(0.02, 8, 6), -0.09, 0.9, -0.17), '#D8D2C8');
  // a cup with a toothbrush and a bar of soap
  p.cyl(0.025, 0.022, 0.08, 0.2, 0.88, -0.14, pick(SOFT, piece.variant), 'solid', 10);
  p.add(at(new CylinderGeometry(0.004, 0.004, 0.15, 5), 0.2, 0.96, -0.14, 0.2), '#74B9E8');
  p.box(0.07, 0.02, 0.045, -0.19, 0.88, -0.13, '#F2A7B5', 'solid', 0.2);
}

function bath(p: Parts, piece: DressPiece): void {
  const L = piece.width ?? 1.6;
  const D = piece.length ?? 0.78;
  const t = 0.07;
  const h = 0.55;
  const shell = pick([PORCELAIN, '#3E5C76', '#F2E8CF'], piece.variant);
  p.add(at(rbox(L, t, D, 0.03, 1), 0, h - t / 2, 0), PORCELAIN);
  p.box(L, h - t, t, 0, 0.04, D / 2 - t / 2, shell);
  p.box(L, h - t, t, 0, 0.04, -D / 2 + t / 2, shell);
  p.box(t, h - t, D - 2 * t, -L / 2 + t / 2, 0.04, 0, shell);
  p.box(t, h - t, D - 2 * t, L / 2 - t / 2, 0.04, 0, shell);
  p.box(L - 2 * t, 0.02, D - 2 * t, 0, 0.12, 0, PORCELAIN);
  p.box(L - 2 * t, 0.006, D - 2 * t, 0, 0.36, 0, '#A9D7E6');
  for (const [x, z] of [
    [-L / 2 + 0.12, -D / 2 + 0.1],
    [L / 2 - 0.12, -D / 2 + 0.1],
    [-L / 2 + 0.12, D / 2 - 0.1],
    [L / 2 - 0.12, D / 2 - 0.1],
  ] as const)
    p.add(at(new SphereGeometry(0.05, 8, 6), x, 0.04, z), '#C9A15B');
  // the taps at one end, a rubber duck on the rim
  p.cyl(0.018, 0.018, 0.12, L / 2 - 0.05, h, -D / 2 + 0.05, '#D8D2C8', 'solid', 8);
  p.box(0.12, 0.02, 0.025, L / 2 - 0.11, h + 0.1, -D / 2 + 0.05, '#D8D2C8');
  p.add(at(new SphereGeometry(0.035, 10, 8), -L / 2 + 0.2, h + 0.03, D / 2 - 0.035), '#F6D06F');
  p.add(at(new SphereGeometry(0.022, 8, 6), -L / 2 + 0.22, h + 0.07, D / 2 - 0.035), '#F6D06F');
  p.add(
    at(
      new ConeGeometry(0.01, 0.02, 6),
      -L / 2 + 0.245,
      h + 0.07,
      D / 2 - 0.035,
      0,
      0,
      -Math.PI / 2,
    ),
    '#E8744A',
  );
}

function dumbbells(p: Parts, piece: DressPiece): void {
  const frame = pick(['#2F2A28', '#5B5550', '#3E5C76'], piece.variant);
  p.box(0.05, 0.62, 0.3, -0.42, 0, 0, frame);
  p.box(0.05, 0.62, 0.3, 0.42, 0, 0, frame);
  p.box(0.86, 0.03, 0.08, 0, 0.28, 0.06, frame);
  p.box(0.86, 0.03, 0.08, 0, 0.56, -0.04, frame);
  const weights = ['#E76F51', '#E9C46A', '#2A9D8F', '#6D597A', '#2F2A28'];
  for (let i = 0; i < 5; i++) {
    const x = -0.32 + i * 0.16;
    const r = 0.03 + i * 0.006;
    for (const [y, z] of [
      [0.31 + r, 0.06],
      [0.59 + r * 0.8, -0.04],
    ] as const) {
      const rr = y > 0.5 ? r * 0.8 : r;
      p.add(
        at(new CylinderGeometry(rr, rr, 0.035, 10), x, y, z - 0.07, Math.PI / 2),
        weights[i] as string,
      );
      p.add(
        at(new CylinderGeometry(rr, rr, 0.035, 10), x, y, z + 0.07, Math.PI / 2),
        weights[i] as string,
      );
      p.add(at(new CylinderGeometry(0.012, 0.012, 0.12, 6), x, y, z, Math.PI / 2), '#8E8579');
    }
  }
  p.add(at(new SphereGeometry(0.1, 12, 10), 0.62, 0.1, 0.02), '#2F2A28');
  p.add(at(new TorusGeometry(0.05, 0.015, 6, 12, Math.PI), 0.62, 0.19, 0.02), '#2F2A28');
}

function yogaMat(p: Parts, piece: DressPiece): void {
  const c = pick(['#8AB17D', '#94B0DA', '#E76F51', '#6D597A'], piece.variant);
  p.add(at(rbox(0.62, 0.012, 1.75, 0.02, 1), 0, 0.007, 0), c);
  p.box(0.22, 0.08, 0.14, -0.15, 0.012, -0.72, '#F2DC9B');
  p.add(
    at(new CylinderGeometry(0.045, 0.045, 0.34, 10), 0.14, 0.057, -0.72, 0, 0, Math.PI / 2),
    '#FFF9EE',
  );
}

function exerciseBall(p: Parts, piece: DressPiece): void {
  const c = pick(['#94B0DA', '#E9C46A', '#F28B82'], piece.variant);
  p.add(at(new SphereGeometry(0.3, 16, 12), 0, 0.3, 0), c);
  p.add(at(new TorusGeometry(0.3, 0.008, 4, 24), 0, 0.3, 0, Math.PI / 2), '#FFF9EE');
}

function chandelier(p: Parts, piece: DressPiece): void {
  const metal = pick(['#C9A15B', '#2F2A28', '#D8D2C8'], piece.variant);
  p.add(at(new CylinderGeometry(0.1, 0.12, 0.04, 16), 0, -0.02, 0), metal);
  p.add(at(new CylinderGeometry(0.012, 0.012, 0.45, 6), 0, -0.26, 0), metal);
  p.add(at(new SphereGeometry(0.07, 12, 8), 0, -0.52, 0, 0, 0, 0, [1, 1.3, 1]), metal);
  for (const [ring, r, y, n] of [
    [0, 0.42, -0.62, 8],
    [1, 0.24, -0.5, 5],
  ] as const) {
    p.add(at(new TorusGeometry(r, 0.012, 6, 32), 0, y - 0.04, 0, Math.PI / 2), metal);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.3;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      p.add(at(new CylinderGeometry(0.03, 0.022, 0.03, 10), x, y, z), metal);
      p.add(at(new CylinderGeometry(0.012, 0.012, 0.07, 6), x, y + 0.05, z), '#FFF9EE');
      p.add(at(new ConeGeometry(0.014, 0.035, 6), x, y + 0.1, z), '#FFE7A8', 'sconceGlow');
      p.add(at(new ConeGeometry(0.016, 0.06, 4), x * 1.05, y - 0.08, z * 1.05, Math.PI), '#E3F0F4');
    }
  }
  p.add(at(new ConeGeometry(0.05, 0.14, 6), 0, -0.68, 0, Math.PI), '#E3F0F4');
}

// A console table against a wall with a lamp, a bowl and a stack of books on it.
function consoleTable(p: Parts, piece: DressPiece): void {
  const wood = pick(WOODS, piece.variant);
  p.add(at(rbox(1.2, 0.05, 0.4, 0.015, 1), 0, 0.8, 0), wood);
  for (const [x, z] of [
    [-0.55, -0.16],
    [0.55, -0.16],
    [-0.55, 0.16],
    [0.55, 0.16],
  ] as const)
    p.add(at(new CylinderGeometry(0.022, 0.016, 0.78, 8), x, 0.39, z), wood);
  p.box(1.1, 0.03, 0.34, 0, 0.18, 0, wood);
  p.box(1.1, 0.12, 0.02, 0, 0.66, 0.19, wood);
  // on top: a lamp, a bowl, books; underneath: two baskets
  p.cyl(0.07, 0.09, 0.04, -0.4, 0.825, 0, '#C9A15B', 'solid', 14);
  p.add(
    at(new SphereGeometry(0.09, 12, 10), -0.4, 0.95, 0, 0, 0, 0, [1, 1.2, 1]),
    pick(['#4F7F7A', '#D98E73', '#FFF1D6'], piece.variant),
  );
  p.cyl(0.13, 0.19, 0.22, -0.4, 1.06, 0, '#FBE7C4', 'sconceGlow', 16);
  p.add(
    at(
      new SphereGeometry(0.11, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      0.1,
      0.9,
      0,
      0,
      0,
      0,
      [1, 0.5, 1],
    ),
    '#3E5C76',
  );
  p.cyl(0.1, 0.1, 0.006, 0.1, 0.89, 0, '#F2DC9B', 'solid', 14);
  p.box(0.22, 0.05, 0.16, 0.42, 0.825, -0.02, '#C8553D', 'solid', 0.1);
  p.box(0.2, 0.04, 0.15, 0.42, 0.875, -0.02, '#F2DC9B', 'solid', -0.12);
  for (const x of [-0.27, 0.27]) p.add(at(rbox(0.36, 0.2, 0.28, 0.03, 1), x, 0.3, 0), '#C9A16E');
}

// A long-case clock (its pendulum swings behind a glass door: still here, the clock on the wall
// keeps the time).
function grandClock(p: Parts, piece: DressPiece): void {
  const wood = pick(['#5E3F2C', '#8A5A3C', '#2F2A28'], piece.variant);
  p.add(at(rbox(0.5, 0.36, 0.32, 0.02, 1), 0, 0.18, 0), wood);
  p.add(at(rbox(0.38, 1.1, 0.26, 0.02, 1), 0, 0.91, 0), wood);
  p.add(at(rbox(0.5, 0.5, 0.32, 0.03, 1), 0, 1.71, 0), wood);
  p.add(at(new ConeGeometry(0.3, 0.16, 4), 0, 2.04, 0, 0, Math.PI / 4, 0, [1, 1, 0.6]), wood);
  p.add(at(new CylinderGeometry(0.17, 0.17, 0.02, 24), 0, 1.71, 0.16, Math.PI / 2), '#FFF6E6');
  p.add(at(new TorusGeometry(0.17, 0.012, 6, 24), 0, 1.71, 0.172), '#C9A15B');
  p.box(0.012, 0.12, 0.004, 0, 1.71, 0.172, '#2F2A28');
  p.box(0.09, 0.012, 0.004, 0.04, 1.71, 0.174, '#2F2A28');
  p.box(0.26, 0.8, 0.004, 0, 0.55, 0.132, '#9FB8C2');
  p.box(0.012, 0.55, 0.006, 0, 0.7, 0.136, '#C9A15B');
  p.add(at(new CylinderGeometry(0.06, 0.06, 0.012, 16), 0, 0.42, 0.14, Math.PI / 2), '#C9A15B');
}

function urn(p: Parts, piece: DressPiece): void {
  const c = pick(['#3E5C76', '#FFF1D6', '#4F7F7A'], piece.variant);
  p.add(at(new CylinderGeometry(0.1, 0.13, 0.08, 16), 0, 0.04, 0), c);
  p.add(at(new SphereGeometry(0.19, 16, 12), 0, 0.36, 0, 0, 0, 0, [1, 1.4, 1]), c);
  p.add(at(new CylinderGeometry(0.09, 0.12, 0.14, 16), 0, 0.66, 0), c);
  p.add(at(new TorusGeometry(0.1, 0.015, 6, 18), 0, 0.73, 0, Math.PI / 2), '#C9A15B');
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const lean = 0.2 + (i % 3) * 0.12;
    const len = 0.7 + (i % 2) * 0.25;
    p.add(
      at(
        new CylinderGeometry(0.006, 0.01, len, 5),
        Math.cos(a) * 0.05 + Math.sin(lean) * Math.cos(a) * len * 0.5,
        0.72 + Math.cos(lean) * len * 0.5,
        Math.sin(a) * 0.05 + Math.sin(lean) * Math.sin(a) * len * 0.5,
        Math.sin(a) * lean,
        0,
        -Math.cos(a) * lean,
      ),
      '#8A6A4A',
    );
    p.add(
      at(
        new SphereGeometry(0.04, 6, 5),
        Math.cos(a) * (0.05 + Math.sin(lean) * len),
        0.72 + Math.cos(lean) * len,
        Math.sin(a) * (0.05 + Math.sin(lean) * len),
        0,
        0,
        0,
        [1, 1.6, 1],
      ),
      pick(['#E9C46A', '#F2DEC0', '#D98E73'], i),
    );
  }
}

function piano(p: Parts, piece: DressPiece): void {
  const body = pick(['#2F2A28', '#5E3F2C', '#FFF9EE'], piece.variant);
  p.add(at(rbox(1.48, 1.25, 0.38, 0.03, 1), 0, 0.625, -0.11), body);
  p.add(at(rbox(1.48, 0.12, 0.26, 0.02, 1), 0, 0.68, 0.18), body);
  p.box(1.36, 0.03, 0.18, 0, 0.74, 0.19, '#FFFFFF');
  for (let i = 0; i < 26; i++) {
    if (i % 7 === 2 || i % 7 === 6) continue;
    p.box(0.025, 0.02, 0.1, -0.64 + i * 0.052, 0.77, 0.15, '#1E1B1A');
  }
  p.box(0.08, 0.66, 0.24, -0.7, 0, 0.18, body);
  p.box(0.08, 0.66, 0.24, 0.7, 0, 0.18, body);
  p.box(0.4, 0.28, 0.01, 0, 0.9, 0.09, '#FFF6E6', 'solid', 0);
  p.cyl(0.03, 0.03, 0.12, -0.55, 1.25, -0.12, '#C9A15B', 'solid', 10);
  // the stool
  p.add(at(rbox(0.55, 0.06, 0.32, 0.02, 1), 0, 0.48, 0.58), body);
  for (const [x, z] of [
    [-0.23, 0.46],
    [0.23, 0.46],
    [-0.23, 0.7],
    [0.23, 0.7],
  ] as const)
    p.box(0.04, 0.45, 0.04, x, 0, z, body);
}

/** A wine rack: a lattice of bottles lying on their sides */
function wineRack(p: Parts, piece: DressPiece): void {
  const wood = pick(WOODS, piece.variant + 1);
  p.box(1.0, 1.9, 0.04, 0, 0, -0.18, wood);
  p.box(0.04, 1.9, 0.4, -0.48, 0, 0, wood);
  p.box(0.04, 1.9, 0.4, 0.48, 0, 0, wood);
  for (let row = 0; row < 7; row++) {
    const y = 0.12 + row * 0.26;
    p.box(0.96, 0.025, 0.36, 0, y - 0.03, 0, wood);
    for (let i = 0; i < 6; i++) {
      if ((row * 7 + i * 3 + piece.variant) % 9 === 0) continue;
      const x = -0.4 + i * 0.16;
      const c = pick(['#3B1F2B', '#2F4A2A', '#5B2A2A', '#F2DC9B'], row + i);
      p.add(at(new CylinderGeometry(0.038, 0.038, 0.26, 10), x, y + 0.04, 0.01, Math.PI / 2), c);
      p.add(at(new CylinderGeometry(0.014, 0.02, 0.08, 8), x, y + 0.04, 0.17, Math.PI / 2), c);
      p.add(
        at(new CylinderGeometry(0.0145, 0.0145, 0.025, 8), x, y + 0.04, 0.215, Math.PI / 2),
        '#C9A15B',
      );
    }
  }
}

function telescope(p: Parts, piece: DressPiece): void {
  const metal = pick(['#C9A15B', '#2F2A28', '#D8D2C8'], piece.variant);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    p.add(
      at(
        new CylinderGeometry(0.012, 0.015, 1.1, 6),
        Math.cos(a) * 0.14,
        0.52,
        Math.sin(a) * 0.14,
        Math.sin(a) * 0.26,
        0,
        -Math.cos(a) * 0.26,
      ),
      '#5E3F2C',
    );
  }
  p.add(at(new SphereGeometry(0.05, 10, 8), 0, 1.06, 0), metal);
  const m = new Matrix4().makeTranslation(0, 1.12, 0).multiply(new Matrix4().makeRotationX(-0.7));
  addAll(p, m, [
    [new CylinderGeometry(0.055, 0.045, 0.9, 14), '#3E5C76'],
    [at(new CylinderGeometry(0.065, 0.065, 0.1, 14), 0, 0.42, 0), metal],
    [at(new CylinderGeometry(0.02, 0.02, 0.1, 8), 0, -0.48, 0), metal],
    [at(new CylinderGeometry(0.016, 0.016, 0.22, 6), 0.08, 0.05, 0), metal],
  ]);
}

function barShelf(p: Parts, piece: DressPiece): void {
  const wood = pick(WOODS, piece.variant);
  p.box(1.1, 0.03, 0.22, 0, -0.3, 0.11, wood);
  p.box(1.1, 0.025, 0.22, 0, 0.12, 0.11, '#CFE3EA');
  p.add(at(new CylinderGeometry(0.01, 0.01, 1.1, 6), 0, -0.36, 0.2, 0, 0, Math.PI / 2), '#C9A15B');
  for (const [y, row] of [
    [-0.27, 0],
    [0.145, 1],
  ] as const)
    for (let i = 0; i < 8; i++) {
      const x = -0.46 + i * 0.13;
      const k = row * 8 + i + piece.variant;
      if (k % 4 === 3) {
        p.cyl(0.03, 0.025, 0.09, x, y, 0.11, '#E3F0F4', 'solid', 10);
        continue;
      }
      const h = 0.2 + (k % 3) * 0.05;
      const c = pick(['#5B2A2A', '#2F4A2A', '#C8803E', '#F2DC9B', '#3E5C76'], k);
      p.cyl(0.035, 0.035, h * 0.7, x, y, 0.11, c, 'solid', 10);
      p.cyl(0.012, 0.03, h * 0.3, x, y + h * 0.7, 0.11, c, 'solid', 8);
    }
}

function citrusTree(p: Parts, piece: DressPiece): void {
  const pot = pick(['#D98E73', '#FFF1D6', '#3E5C76'], piece.variant);
  p.cyl(0.2, 0.16, 0.38, 0, 0, 0, pot, 'solid', 16);
  p.cyl(0.21, 0.21, 0.03, 0, 0.36, 0, pot, 'solid', 16);
  p.cyl(0.18, 0.18, 0.01, 0, 0.37, 0, '#5B4334', 'solid', 16);
  p.add(at(new CylinderGeometry(0.025, 0.035, 0.75, 7), 0, 0.75, 0), '#6B5338');
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + piece.variant;
    p.add(
      at(
        new SphereGeometry(0.24, 10, 8),
        Math.cos(a) * 0.16,
        1.28 + (i % 2) * 0.1,
        Math.sin(a) * 0.16,
      ),
      pick(['#4B8A5B', '#5E9C63', '#78B36E'], i),
    );
  }
  p.add(at(new SphereGeometry(0.26, 10, 8), 0, 1.45, 0), '#5E9C63');
  const fruit = piece.variant % 2 === 0 ? '#F28B4B' : '#F6D06F';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const y = 1.2 + (i % 3) * 0.13;
    const r = 0.36 - Math.abs(y - 1.35) * 0.5;
    p.add(at(new SphereGeometry(0.04, 8, 6), Math.cos(a) * r, y, Math.sin(a) * r), fruit);
  }
}

function woodStove(p: Parts, piece: DressPiece): void {
  const iron = pick(['#2F2A28', '#3A3F4A', '#5B2A2A'], piece.variant);
  p.add(at(rbox(0.9, 0.06, 0.75, 0.02, 1), 0, 0.03, 0), '#9C948A');
  p.add(at(rbox(0.52, 0.5, 0.42, 0.04, 2), 0, 0.42, -0.04), iron);
  for (const [x, z] of [
    [-0.2, -0.2],
    [0.2, -0.2],
    [-0.2, 0.13],
    [0.2, 0.13],
  ] as const)
    p.box(0.05, 0.12, 0.05, x, 0.06, z, iron);
  p.box(0.32, 0.24, 0.01, 0, 0.3, 0.171, '#1E1B1A');
  p.add(at(new PlaneGeometry(0.26, 0.18), 0, 0.42, 0.178), '#FF9A4A', 'sconceGlow');
  p.add(at(new CylinderGeometry(0.012, 0.012, 0.06, 6), 0.19, 0.42, 0.2, Math.PI / 2), '#C9A15B');
  p.add(at(new CylinderGeometry(0.075, 0.075, 2.3, 12), 0, 1.82, -0.1), iron);
  p.add(at(new CylinderGeometry(0.09, 0.09, 0.05, 12), 0, 0.7, -0.1), iron);
  // the log basket and a kettle on top
  p.add(at(new CylinderGeometry(0.17, 0.15, 0.24, 14), 0.42, 0.06, 0.18), '#B8875A');
  for (let i = 0; i < 4; i++)
    p.add(
      at(
        new CylinderGeometry(0.035, 0.035, 0.36, 7),
        0.42 + (i - 1.5) * 0.06,
        0.3 + (i % 2) * 0.03,
        0.18,
        Math.PI / 2,
        0.3 * i,
        0,
      ),
      '#8A5A3C',
    );
  p.cyl(0.07, 0.08, 0.11, -0.12, 0.67, 0.05, '#C8553D', 'solid', 12);
}

// A pegboard of tools over a workbench (or a lab's wall): hammers, spanners, a saw, a coil of wire.
function toolboard(p: Parts, piece: DressPiece): void {
  const board = pick(['#C9A16E', '#8FB89A', '#94B0DA'], piece.variant);
  p.box(1.2, 0.8, 0.02, 0, -0.4, 0.01, board);
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 4; j++)
      p.cyl(
        0.006,
        0.006,
        0.004,
        -0.5 + i * 0.2,
        -0.3 + j * 0.2 - 0.0,
        0.022,
        '#5B4334',
        'solid',
        5,
      );
  // a hammer, a spanner, a saw, scissors, a coil, a ruler
  p.box(0.03, 0.26, 0.02, -0.45, -0.3, 0.04, '#B07A4F');
  p.box(0.12, 0.04, 0.03, -0.45, -0.05, 0.04, '#5B5550');
  p.box(0.025, 0.24, 0.012, -0.28, -0.3, 0.035, '#D8D2C8');
  p.add(at(new TorusGeometry(0.03, 0.01, 5, 10), -0.28, -0.05, 0.035), '#D8D2C8');
  p.add(at(new BoxGeometry(0.34, 0.12, 0.006), -0.02, -0.18, 0.035, 0, 0, 0.1), '#D8D2C8');
  p.box(0.12, 0.04, 0.03, 0.18, -0.13, 0.04, '#E8744A');
  p.add(at(new TorusGeometry(0.07, 0.02, 6, 14), 0.38, -0.25, 0.045), '#E8744A');
  p.box(0.5, 0.03, 0.006, 0.1, -0.68, 0.035, '#F2DC9B');
  p.box(0.02, 0.2, 0.02, 0.48, -0.55, 0.04, '#E84A4A');
}

export function ceilingRose(p: Parts): void {
  const plaster = '#FBF3E6';
  p.add(at(new CylinderGeometry(0.24, 0.26, 0.022, 28), 0, -0.011, 0), plaster);
  p.add(at(new CylinderGeometry(0.17, 0.2, 0.03, 24), 0, -0.032, 0), plaster);
  p.add(at(new TorusGeometry(0.2, 0.012, 6, 28), 0, -0.024, 0, Math.PI / 2), '#F1E4CF');
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    p.add(
      at(
        new SphereGeometry(0.018, 6, 4),
        Math.cos(a) * 0.225,
        -0.024,
        Math.sin(a) * 0.225,
        0,
        0,
        0,
        [1, 0.6, 1],
      ),
      '#F1E4CF',
    );
  }
  p.add(at(new CylinderGeometry(0.08, 0.1, 0.03, 18), 0, -0.06, 0), plaster);
}

export function buildMore(p: Parts, piece: DressPiece): void {
  switch (piece.kind) {
    case 'cushion':
      cushion(p, piece);
      break;
    case 'throw':
      throwBlanket(p, piece);
      break;
    case 'blanket':
      blanket(p, piece);
      break;
    case 'runner':
      runner(p, piece);
      break;
    case 'areaRug':
      areaRug(p, piece);
      break;
    case 'bathMat':
      bathMat(p, piece);
      break;
    case 'tv':
      tv(p, piece);
      break;
    case 'console':
      gameConsole(p, piece);
      break;
    case 'remote':
      remote(p);
      break;
    case 'album':
      album(p);
      break;
    case 'mirror':
      mirror(p, piece);
      break;
    case 'sconce':
      sconce(p, piece);
      break;
    case 'towelRail':
      towelRail(p, piece);
      break;
    case 'guitar':
      guitar(p, piece);
      break;
    case 'utensils':
      utensils(p, piece);
      break;
    case 'cuttingBoard':
      cuttingBoard(p, piece);
      break;
    case 'toaster':
      toaster(p, piece);
      break;
    case 'soap':
      soap(p, piece);
      break;
    case 'pot':
      pot(p, piece);
      break;
    case 'magnets':
      magnets(p, piece);
      break;
    case 'vase':
      vase(p, piece);
      break;
    case 'saltPepper':
      saltPepper(p);
      break;
    case 'penCup':
      penCup(p, piece);
      break;
    case 'papers':
      papers(p, piece);
      break;
    case 'succulent':
      succulent(p, piece);
      break;
    case 'alarm':
      alarm(p, piece);
      break;
    case 'waterGlass':
      waterGlass(p);
      break;
    case 'photoFrame':
      photoFrame(p, piece);
      break;
    case 'candle':
      candle(p, piece);
      break;
    case 'toilet':
      toilet(p);
      break;
    case 'basin':
      basin(p, piece);
      break;
    case 'bath':
      bath(p, piece);
      break;
    case 'dumbbells':
      dumbbells(p, piece);
      break;
    case 'yogaMat':
      yogaMat(p, piece);
      break;
    case 'exerciseBall':
      exerciseBall(p, piece);
      break;
    case 'chandelier':
      chandelier(p, piece);
      break;
    case 'consoleTable':
      consoleTable(p, piece);
      break;
    case 'grandClock':
      grandClock(p, piece);
      break;
    case 'urn':
      urn(p, piece);
      break;
    case 'piano':
      piano(p, piece);
      break;
    case 'wineRack':
      wineRack(p, piece);
      break;
    case 'telescope':
      telescope(p, piece);
      break;
    case 'barShelf':
      barShelf(p, piece);
      break;
    case 'citrusTree':
      citrusTree(p, piece);
      break;
    case 'woodStove':
      woodStove(p, piece);
      break;
    case 'toolboard':
      toolboard(p, piece);
      break;
    default:
      // the tap and the openings have no fixed parts: the interior draws them when they run or open
      break;
  }
}
