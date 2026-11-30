// Wall pieces, part three: the wall shelves (cube shelves, two ledges, a pegboard).

import { Group } from 'three';
import {
  PAL,
  ball,
  box,
  cyl,
  darken,
  ellipsoid,
  leaf,
  lathe,
  lighten,
  part,
  pot,
  ring,
  tones,
  tube,
  type ProcBuilder,
} from './kit';
import { archPoints, disc, hillPoints, pictureFrame, slab } from './wallArtKit';

const BOOKS = ['#C97B55', '#6C7F96', '#D9A94E', PAL.leaf, '#EAE1D0', '#6C7F96', '#C97B55'] as const;
const CREAM = '#F6EFE0';
const GOLD = '#D9A94E';
const CLAY = '#C97B55';
const SAGE = '#8FA68A';

function bracket(g: Group, x: number, top: number, depth: number, height: number, thick: number, color: string): void {
  const m = slab(g, [[0, top - height], [0, top], [depth, top]], thick, color, x + thick / 2, 0, 0);
  m.rotation.y = -Math.PI / 2;
}

export const cubeShelves: ProcBuilder = (ctx) => {
  const g = part('cubeShelves');
  const t = tones(ctx, { main: '#C99A68', dark: '#8A5A3B', light: '#E3C197' });
  const S = 0.36;
  const D = 0.22;
  const th = 0.02;
  const cube = (cx: number, cy: number): number => {
    box(g, S, th, D, t.main, cx, cy + S / 2 - th / 2, D / 2);
    box(g, S, th, D, t.main, cx, cy - S / 2 + th / 2, D / 2);
    box(g, th, S - 2 * th, D, t.main, cx - S / 2 + th / 2, cy, D / 2);
    box(g, th, S - 2 * th, D, t.main, cx + S / 2 - th / 2, cy, D / 2);
    box(g, S - 2 * th, S - 2 * th, 0.01, t.dark, cx, cy, 0.005);
    // a lighter edge along the front of the top and bottom panels
    box(g, S, 0.004, 0.004, t.light, cx, cy + S / 2 - 0.002, D - 0.002);
    box(g, S, 0.004, 0.004, t.light, cx, cy - S / 2 + 0.002, D - 0.002);
    return cy - S / 2 + th;
  };
  // left, low: a row of books with one leaning on the end
  {
    const cx = -0.36;
    const cy = 0.18;
    const floor = cube(cx, cy);
    const books: readonly (readonly [number, number, number])[] = [
      [0.022, 0.2, 0],
      [0.03, 0.17, 1],
      [0.02, 0.19, 2],
      [0.026, 0.15, 3],
      [0.024, 0.18, 4],
    ];
    let x = cx - S / 2 + th + 0.012;
    for (const [w, h, c] of books) {
      box(g, w, h, 0.15, BOOKS[c] as string, x + w / 2, floor + h / 2, 0.11);
      x += w + 0.0015;
    }
    const lean = box(g, 0.026, 0.17, 0.15, BOOKS[5] as string, x + 0.036, floor + 0.0845 * Math.cos(0.4) + 0.013 * Math.sin(0.4), 0.11);
    lean.rotation.z = -0.4;
  }
  // middle, high: a bowl of fruit and a short stack of books
  {
    const cx = 0;
    const cy = 0.54;
    const floor = cube(cx, cy);
    lathe(g, [[0.001, 0], [0.04, 0], [0.06, 0.014], [0.082, 0.05], [0.074, 0.05], [0.055, 0.024], [0.001, 0.02]], '#EAE1D0', cx - 0.065, floor, 0.11, 18);
    ball(g, 0.026, CLAY, cx - 0.085, floor + 0.04, 0.11, 10);
    ball(g, 0.024, GOLD, cx - 0.04, floor + 0.04, 0.115, 10);
    ball(g, 0.022, PAL.leaf, cx - 0.065, floor + 0.062, 0.1, 10);
    box(g, 0.1, 0.022, 0.13, BOOKS[1] as string, cx + 0.085, floor + 0.011, 0.11);
    box(g, 0.09, 0.02, 0.12, BOOKS[4] as string, cx + 0.09, floor + 0.032, 0.11);
    box(g, 0.08, 0.018, 0.11, BOOKS[2] as string, cx + 0.082, floor + 0.051, 0.11);
  }
  // right, middle: a little succulent in a pot, and a stack with a wooden bead on top
  {
    const cx = 0.36;
    const cy = 0.33;
    const floor = cube(cx, cy);
    const p = new Group();
    p.position.set(cx - 0.06, floor, 0.11);
    g.add(p);
    const top = pot(p, { tone: null, look: null, kind: 'wall' }, 0.05, 0.075);
    for (let i = 0; i < 7; i++) leaf(p, 0.06, 0.028, PAL.leaf, 0, top - 0.005, 0, 0.5 + 0.12 * (i % 3), (i / 7) * Math.PI * 2);
    box(g, 0.1, 0.02, 0.13, BOOKS[0] as string, cx + 0.085, floor + 0.01, 0.11);
    box(g, 0.085, 0.018, 0.11, BOOKS[3] as string, cx + 0.09, floor + 0.029, 0.11);
    ball(g, 0.022, t.light, cx + 0.09, floor + 0.038 + 0.02, 0.11, 10);
  }
  return { group: g };
};

export const pictureLedge: ProcBuilder = (ctx) => {
  const g = part('pictureLedge');
  const t = tones(ctx, { main: '#C99A68', dark: '#8A5A3B', light: '#E3C197' });
  const W = 1.0;
  const top = 0.035;
  const ink = '#3A2E28';
  box(g, W, top, 0.12, t.main, 0, top / 2, 0.06);
  box(g, W, 0.024, 0.012, t.dark, 0, top + 0.012, 0.114);
  // frame one: small, dark, a sun over a hill
  {
    const f = new Group();
    f.position.set(-0.32, top, 0.068);
    f.rotation.x = -0.2;
    g.add(f);
    const h = 0.27;
    const fr = pictureFrame(f, 0, h / 2, 0.21, h, 0.026, 0.03, t.dark, t.main, CREAM, t.dark);
    disc(f, 0.032, 0.005, GOLD, -0.012, h / 2 + 0.045, fr.z + 0.002);
    slab(f, hillPoints(0.07, 0.065), 0.005, SAGE, 0, h / 2 - 0.1, fr.z);
    slab(f, hillPoints(0.045, 0.04), 0.005, CLAY, 0.04, h / 2 - 0.1, fr.z + 0.005);
  }
  // frame two: taller, a light wood frame, an arch and a moon
  {
    const f = new Group();
    f.position.set(-0.075, top, 0.07);
    f.rotation.x = -0.2;
    g.add(f);
    const h = 0.31;
    const fr = pictureFrame(f, 0, h / 2, 0.19, h, 0.026, 0.028, t.light, t.main, CREAM, t.dark);
    slab(f, archPoints(0.09, 0.15), 0.005, CLAY, 0, h / 2 - 0.1, fr.z);
    slab(f, archPoints(0.05, 0.1), 0.005, CREAM, 0, h / 2 - 0.1, fr.z + 0.005);
    disc(f, 0.017, 0.005, GOLD, 0.03, h / 2 + 0.085, fr.z + 0.002);
  }
  // a pillar candle in a brass dish, and a bud vase of dried stems
  lathe(g, [[0.001, 0], [0.04, 0], [0.046, 0.008], [0.046, 0.013], [0.036, 0.011], [0.001, 0.011]], PAL.brass, 0.2, top, 0.07, 16);
  cyl(g, 0.03, 0.03, 0.095, CREAM, 0.2, top + 0.0575, 0.07, 16);
  cyl(g, 0.0025, 0.0025, 0.014, ink, 0.2, top + 0.1, 0.07, 5);
  lathe(g, [[0.001, 0], [0.026, 0], [0.034, 0.03], [0.02, 0.07], [0.012, 0.095], [0.016, 0.11], [0.012, 0.11], [0.008, 0.095]], SAGE, 0.38, top, 0.07, 14);
  const stems: readonly (readonly [number, number, string])[] = [[-0.02, 0.26, GOLD], [0.0, 0.3, CREAM], [0.022, 0.24, CLAY]];
  for (const [dx, h, c] of stems) {
    tube(g, [[0.38, top + 0.1, 0.07], [0.38 + dx * 0.6, top + h * 0.55, 0.07], [0.38 + dx, top + h, 0.07]], 0.0025, t.dark, 8);
    ellipsoid(g, 0.012, 0.018, 0.012, c, 0.38 + dx, top + h + 0.008, 0.07, 8);
  }
  return { group: g };
};

export const trophyLedge: ProcBuilder = (ctx) => {
  const g = part('trophyLedge');
  const t = tones(ctx, { main: '#9A6A44', dark: '#5E3B27', light: '#C99A68' });
  const bottom = 0.11;
  const top = bottom + 0.04;
  const boardTop = 0.68;
  // the shelf, its two brackets and a backboard behind everything
  box(g, 0.9, 0.04, 0.13, t.light, 0, bottom + 0.02, 0.065);
  box(g, 0.9, 0.014, 0.012, t.dark, 0, top + 0.007, 0.124);
  bracket(g, -0.32, bottom, 0.12, bottom, 0.022, t.dark);
  bracket(g, 0.32, bottom, 0.12, bottom, 0.022, t.dark);
  box(g, 0.9, boardTop - top, 0.016, t.main, 0, (boardTop + top) / 2, 0.008);
  box(g, 0.9, 0.012, 0.024, t.dark, 0, boardTop - 0.006, 0.012);
  const cup = (x: number, s: number, color: string, plinth: number): void => {
    box(g, 0.1 * s, plinth, 0.09 * s, t.dark, x, top + plinth / 2, 0.07);
    box(g, 0.05 * s, 0.012, 0.004, PAL.brass, x, top + plinth / 2, 0.07 + 0.045 * s + 0.001);
    const prof: [number, number][] = [[0.001, 0], [0.042, 0], [0.042, 0.01], [0.025, 0.016], [0.012, 0.03], [0.012, 0.058], [0.03, 0.07], [0.05, 0.12], [0.056, 0.17], [0.001, 0.165]];
    lathe(g, prof.map(([r, h]) => [r * s, h * s] as const), color, x, top + plinth, 0.07, 18);
    for (const sx of [-1, 1]) {
      tube(g, [[x + sx * 0.052 * s, top + plinth + 0.14 * s, 0.07], [x + sx * 0.088 * s, top + plinth + 0.125 * s, 0.07], [x + sx * 0.064 * s, top + plinth + 0.088 * s, 0.07], [x + sx * 0.03 * s, top + plinth + 0.072 * s, 0.07]], 0.0055 * s + 0.001, color, 10);
    }
  };
  cup(0.1, 1.25, PAL.brass, 0.03);
  cup(-0.28, 0.8, '#BFC3C4', 0.022);
  // two rosette ribbons hang from brass pegs on the backboard
  const rosette = (x: number, color: string, tail: string): void => {
    const py = 0.6;
    cyl(g, 0.007, 0.007, 0.04, PAL.brass, x, py, 0.036, 8).rotation.x = Math.PI / 2;
    ball(g, 0.011, PAL.brass, x, py, 0.056, 8);
    const cy = py - 0.045;
    const z = 0.04;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ball(g, 0.013, color, x + Math.cos(a) * 0.033, cy + Math.sin(a) * 0.033, z, 6);
    }
    disc(g, 0.036, 0.012, color, x, cy, z, 18);
    disc(g, 0.024, 0.016, lighten(color, 0.35), x, cy, z, 16);
    disc(g, 0.011, 0.02, GOLD, x, cy, z, 10);
    for (const s of [-1, 1]) {
      const m = slab(g, [[-0.014, 0], [0.014, 0], [0.014, -0.12], [0, -0.098], [-0.014, -0.12]], 0.005, tail, x + s * 0.017, cy - 0.025, 0.02);
      m.rotation.z = s * 0.12;
    }
  };
  rosette(-0.1, '#B24A3E', '#8E3A31');
  rosette(0.31, '#4A6A92', '#37506F');
  return { group: g };
};

// ---- a pegboard with hooks, a mug and a hammer

const PEG_LOOKS: Record<string, string> = { sage: '#9DB39A', cream: '#EADFC8', clay: '#C58B6E' };

export const pegboard: ProcBuilder = (ctx) => {
  const g = part('pegboard');
  const board = PEG_LOOKS[ctx.look ?? 'sage'] ?? PEG_LOOKS.sage!;
  const wood = '#8A5A3B';
  const W = 0.8;
  const H = 0.6;
  const cy = H / 2;
  const front = 0.018;
  box(g, W - 0.02, H - 0.02, front, board, 0, cy, front / 2);
  // a wooden frame round the edge
  box(g, W, 0.03, 0.03, wood, 0, H - 0.015, 0.015);
  box(g, W, 0.03, 0.03, wood, 0, 0.015, 0.015);
  box(g, 0.03, H - 0.06, 0.03, wood, -W / 2 + 0.015, cy, 0.015);
  box(g, 0.03, H - 0.06, 0.03, wood, W / 2 - 0.015, cy, 0.015);
  // the grid of holes
  const hole = darken(board, 0.45);
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 10; c++) box(g, 0.011, 0.011, 0.002, hole, (c - 4.5) * 0.068, cy + (r - 3.5) * 0.068, front + 0.0005);
  const peg = (x: number, y: number, len: number, hookUp = false): void => {
    const pts: [number, number, number][] = hookUp
      ? [[x, y, front], [x, y, front + len], [x, y + 0.016, front + len + 0.01]]
      : [[x, y, front], [x, y, front + len]];
    tube(g, pts, 0.0042, PAL.metal, 8);
    const e = pts[pts.length - 1]!;
    ball(g, 0.0062, PAL.metal, e[0], e[1], e[2], 6);
  };
  // a mug hung by its handle
  {
    const px = -0.2;
    peg(px, 0.505, 0.05);
    const mugX = px - 0.048;
    lathe(g, [[0.001, 0], [0.034, 0], [0.037, 0.005], [0.037, 0.082], [0.032, 0.082], [0.032, 0.008], [0.001, 0.006]], CLAY, mugX, 0.44, 0.055, 16);
    ring(g, 0.02, 0.0045, CLAY, px, 0.482, 0.055, 0, 0);
  }
  // a hammer resting on two upturned hooks
  {
    const y = 0.43;
    const handle = '#C8A878';
    peg(-0.04, y, 0.04, true);
    peg(0.14, y, 0.04, true);
    box(g, 0.26, 0.017, 0.014, handle, 0.1, y + 0.0125, front + 0.04);
    box(g, 0.036, 0.04, 0.03, PAL.metal, 0.232, y + 0.0215, front + 0.04);
    box(g, 0.02, 0.018, 0.026, PAL.metal, 0.258, y + 0.0105, front + 0.04);
  }
  // a coil of twine on a hook
  {
    peg(0.28, 0.51, 0.06);
    ring(g, 0.032, 0.012, '#C8A878', 0.28, 0.472, front + 0.04, 0, 0);
  }
  // a little tray on two brackets, with a pencil cup and a small plant
  {
    const ty = 0.22;
    const depth = 0.1;
    box(g, 0.4, 0.012, depth, wood, -0.1, ty + 0.006, front + depth / 2);
    box(g, 0.4, 0.03, 0.006, wood, -0.1, ty + 0.015, front + depth - 0.003);
    for (const x of [-0.26, 0.06]) bracket(g, x, ty, front + depth - 0.01, 0.09, 0.016, wood);
    const ty2 = ty + 0.012;
    lathe(g, [[0.001, 0], [0.026, 0], [0.028, 0.004], [0.03, 0.07], [0.026, 0.07], [0.0245, 0.008], [0.001, 0.006]], '#6C7F96', -0.22, ty2, front + 0.05, 14);
    const pens: readonly (readonly [number, string, number, number])[] = [[-0.01, GOLD, 0.12, 0.25], [0.004, '#B24A3E', 0.14, -0.1], [0.014, PAL.leaf, 0.11, -0.3]];
    for (const [dx, c, len, tilt] of pens) {
      const m = cyl(g, 0.0042, 0.0042, len, c, -0.22 + dx + tilt * 0.03, ty2 + 0.03 + len / 2 - 0.01, front + 0.05, 6);
      m.rotation.z = tilt * 0.35;
    }
    lathe(g, [[0.001, 0], [0.026, 0], [0.034, 0.055], [0.001, 0.05]], CLAY, -0.07, ty2, front + 0.05, 12);
    for (let i = 0; i < 6; i++) leaf(g, 0.075, 0.022, PAL.leaf, -0.07, ty2 + 0.05, front + 0.05, 0.35 + 0.12 * (i % 3), (i / 6) * Math.PI * 2 + 0.3);
    box(g, 0.06, 0.03, 0.05, GOLD, -0.04 + 0.04, ty2 + 0.015, front + 0.04);
  }
  return { group: g };
};
