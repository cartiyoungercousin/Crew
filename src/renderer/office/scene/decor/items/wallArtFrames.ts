// Wall pieces, part one: things hung flat (framed art, mirrors, a tapestry).

import {
  PAL,
  ball,
  box,
  cyl,
  darken,
  ellipsoid,
  lighten,
  mix,
  part,
  ring,
  tones,
  tube,
  type ProcBuilder,
} from './kit';
import { archPoints, disc, hillPoints, ngon, pictureFrame, slab, type Pt } from './wallArtKit';

const GLASS = '#CFE3E6';
const MAT = '#F6EFE0';

const GALLERY_LOOKS: Record<string, readonly [string, string, string]> = {
  warm: ['#C97B55', '#D9A94E', '#8FA68A'],
  sage: ['#8FA68A', '#6C7F96', '#E2C79A'],
  dusk: ['#7A5C7E', '#3F5679', '#E0A99A'],
};

export const galleryTrio: ProcBuilder = (ctx) => {
  const g = part('galleryTrio');
  const [c0, c1, c2] = GALLERY_LOOKS[ctx.look ?? 'warm'] ?? GALLERY_LOOKS.warm!;
  const back = '#5E4A3C';

  // left, tall: a sun over two hills, in a dark walnut frame
  {
    const cx = -0.385;
    const cy = 0.35;
    const f = pictureFrame(g, cx, cy, 0.34, 0.46, 0.036, 0.042, '#8A5A3B', '#B58963', MAT, back);
    disc(g, 0.052, 0.006, c1, cx + 0.015, cy + 0.075, f.z + 0.003);
    slab(g, hillPoints(0.115, 0.1), 0.006, c0, cx - 0.01, cy - 0.17, f.z);
    slab(g, hillPoints(0.09, 0.07), 0.006, c2, cx + 0.065, cy - 0.17, f.z + 0.006);
    slab(g, hillPoints(0.06, 0.04), 0.006, mix(c0, '#2E221B', 0.2), cx - 0.07, cy - 0.17, f.z + 0.012);
  }
  // middle, square and high: an arch, a moon and two bars, in a honey frame
  {
    const cx = 0.0;
    const cy = 0.5;
    const f = pictureFrame(g, cx, cy, 0.42, 0.4, 0.036, 0.042, '#C99A68', '#E3C197', MAT, back);
    slab(g, archPoints(0.12, 0.2), 0.006, c0, cx - 0.085, cy - 0.12, f.z);
    slab(g, archPoints(0.07, 0.12), 0.006, c2, cx - 0.085, cy - 0.12, f.z + 0.006);
    disc(g, 0.04, 0.006, c1, cx + 0.07, cy + 0.07, f.z + 0.003);
    box(g, 0.14, 0.022, 0.006, c2, cx + 0.065, cy - 0.04, f.z + 0.003);
    box(g, 0.1, 0.022, 0.006, c0, cx + 0.085, cy - 0.085, f.z + 0.003);
  }
  // right, small: two overlapping circles, in a dark frame
  {
    const cx = 0.375;
    const cy = 0.15;
    const f = pictureFrame(g, cx, cy, 0.3, 0.3, 0.036, 0.04, '#3A2E28', '#6B5A4E', MAT, back);
    disc(g, 0.055, 0.006, c1, cx - 0.03, cy + 0.02, f.z + 0.003);
    disc(g, 0.055, 0.006, c0, cx + 0.03, cy - 0.015, f.z + 0.006);
    disc(g, 0.018, 0.006, c2, cx - 0.01, cy + 0.0, f.z + 0.01);
  }
  return { group: g };
};

const MAP_LOOKS: Record<string, { sheet: string; land: readonly [string, string]; line: string; star: string }> = {
  parchment: { sheet: '#EBDDBE', land: ['#A3B18A', '#C79A6B'], line: '#DCCBA5', star: '#B24A3E' },
  sea: { sheet: '#9DB7C4', land: ['#F0E4CB', '#D8C69E'], line: '#B6CBD5', star: '#3F5679' },
  dusk: { sheet: '#3F5679', land: ['#E0B48A', '#C97B55'], line: '#52688C', star: '#F1E6D2' },
};

// rough continents on a -1..1 by -0.55..0.55 sheet (plain blobs, rounded through their points)
const LANDS: readonly { pts: readonly Pt[]; tone: 0 | 1 }[] = [
  { tone: 0, pts: [[-0.92, 0.42], [-0.75, 0.5], [-0.5, 0.5], [-0.28, 0.42], [-0.38, 0.3], [-0.5, 0.15], [-0.58, 0.02], [-0.65, 0.04], [-0.72, 0.14], [-0.85, 0.26]] },
  { tone: 1, pts: [[-0.58, 0.0], [-0.48, -0.02], [-0.4, -0.12], [-0.44, -0.3], [-0.5, -0.5], [-0.55, -0.5], [-0.59, -0.3], [-0.62, -0.14]] },
  { tone: 1, pts: [[-0.36, 0.5], [-0.2, 0.52], [-0.22, 0.43], [-0.3, 0.4]] },
  { tone: 1, pts: [[-0.1, 0.38], [0.05, 0.46], [0.2, 0.42], [0.15, 0.3], [0.0, 0.25], [-0.1, 0.29]] },
  { tone: 0, pts: [[-0.1, 0.2], [0.1, 0.24], [0.22, 0.1], [0.3, 0.0], [0.22, -0.1], [0.18, -0.3], [0.08, -0.42], [0.0, -0.3], [-0.03, -0.05], [-0.12, 0.05]] },
  { tone: 0, pts: [[0.2, 0.46], [0.5, 0.5], [0.85, 0.42], [0.93, 0.25], [0.8, 0.12], [0.7, 0.0], [0.6, 0.1], [0.55, -0.04], [0.45, 0.06], [0.38, 0.2], [0.3, 0.25], [0.22, 0.34]] },
  { tone: 1, pts: [[0.62, -0.22], [0.8, -0.22], [0.9, -0.34], [0.78, -0.46], [0.62, -0.42], [0.58, -0.32]] },
  { tone: 1, pts: [[0.5, -0.1], [0.6, -0.12], [0.62, -0.18], [0.5, -0.16]] },
];

export const worldMap: ProcBuilder = (ctx) => {
  const g = part('worldMap');
  const c = MAP_LOOKS[ctx.look ?? 'parchment'] ?? MAP_LOOKS.parchment!;
  const cy = 0.35;
  const f = pictureFrame(g, 0, cy, 1.1, 0.7, 0.04, 0.062, '#8A5A3B', '#B58963', c.sheet, '#5E4A3C');
  // a faint grid of latitude and longitude lines
  const sx = 0.43;
  const sy = 0.44;
  for (const v of [-0.3, 0, 0.3]) box(g, 0.96, 0.003, 0.002, c.line, 0, cy + v * sy, f.z + 0.001);
  for (const u of [-0.66, -0.33, 0, 0.33, 0.66]) box(g, 0.003, 0.5, 0.002, c.line, u * sx, cy, f.z + 0.001);
  LANDS.forEach((l, i) => {
    const pts = l.pts.map(([x, y]) => [x * sx, y * sy] as const);
    slab(g, pts, 0.006, c.land[l.tone], 0, cy, f.z, true);
    void i;
  });
  // a compass star in the empty corner of the sea, and two pins
  const star: Pt[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = i % 4 === 0 ? 0.055 : i % 2 === 0 ? 0.03 : 0.014;
    star.push([r * Math.sin(a), r * Math.cos(a)]);
  }
  slab(g, star, 0.005, c.star, -0.38, cy - 0.17, f.z);
  disc(g, 0.009, 0.007, c.sheet, -0.38, cy - 0.17, f.z + 0.004, 10);
  for (const [px, py] of [[-0.2, 0.1], [0.13, 0.09]] as const) {
    const pz = f.z + 0.006;
    cyl(g, 0.0025, 0.0025, 0.026, '#C9C3B8', px, cy + py, pz + 0.013, 6).rotation.x = Math.PI / 2;
    ball(g, 0.011, '#B24A3E', px, cy + py, pz + 0.03, 8);
  }
  return { group: g };
};

export const archMirror: ProcBuilder = (ctx) => {
  const g = part('archMirror');
  const t = tones(ctx, { main: '#B07A4A', dark: '#7A4E2F', light: '#D2A06B' });
  const W = 0.56;
  const H = 0.8;
  const b = 0.05;
  const outer = archPoints(W, H);
  const inner = archPoints(W - 2 * b, H - 2 * b, b);
  slab(g, outer, 0.012, t.dark, 0, 0, 0);
  slab(g, archPoints(W - 2 * b + 0.01, H - 2 * b + 0.01, b - 0.005), 0.007, GLASS, 0, 0, 0.012);
  slab(g, outer, 0.04, t.main, 0, 0, 0, false, inner);
  // a thin brass bead where the glass meets the wood
  slab(g, archPoints(W - 2 * b + 0.012, H - 2 * b + 0.012, b - 0.006), 0.044, PAL.brass, 0, 0, 0, false,
    archPoints(W - 2 * b - 0.004, H - 2 * b - 0.004, b + 0.002));
  // two soft bands of light across the glass
  const sheen = lighten(GLASS, 0.6);
  box(g, 0.026, 0.32, 0.004, sheen, -0.085, 0.3, 0.021).rotation.z = 0.62;
  box(g, 0.014, 0.16, 0.004, sheen, 0.0, 0.2, 0.021).rotation.z = 0.62;
  return { group: g };
};

const ROPE_LOOKS: Record<string, { rope: string; band: string }> = {
  jute: { rope: '#C8A878', band: '#A8844F' },
  chalk: { rope: '#EAE1D0', band: '#CBBFA8' },
  espresso: { rope: '#6B5444', band: '#4A3B32' },
};

export const ropeMirror: ProcBuilder = (ctx) => {
  const g = part('ropeMirror');
  const c = ROPE_LOOKS[ctx.look ?? 'jute'] ?? ROPE_LOOKS.jute!;
  const cy = 0.35;
  const R = 0.31;
  disc(g, R + 0.005, 0.012, darken(c.rope, 0.45), 0, cy, 0.006, 36);
  disc(g, R, 0.01, GLASS, 0, cy, 0.017, 36);
  ring(g, R, 0.03, c.rope, 0, cy, 0.03, 0, 0);
  // the lay of the rope: bands wrapped across the tube
  const n = 34;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const m = ellipsoid(g, 0.011, 0.034, 0.034, i % 2 === 0 ? c.band : c.rope, Math.cos(a) * R, cy + Math.sin(a) * R, 0.03, 8);
    m.rotation.z = a;
  }
  // two bands of light across the glass
  const sheen = lighten(GLASS, 0.6);
  box(g, 0.03, 0.3, 0.004, sheen, -0.1, cy + 0.06, 0.024).rotation.z = 0.6;
  box(g, 0.016, 0.15, 0.004, sheen, -0.01, cy - 0.03, 0.024).rotation.z = 0.6;
  // a cord up to a nail
  const top = cy + R;
  const cordColor = darken(c.rope, 0.3);
  tube(g, [[-0.11, top - 0.02, 0.03], [-0.06, top + 0.05, 0.02], [0, top + 0.1, 0.012]], 0.005, cordColor, 8);
  tube(g, [[0.11, top - 0.02, 0.03], [0.06, top + 0.05, 0.02], [0, top + 0.1, 0.012]], 0.005, cordColor, 8);
  ball(g, 0.014, PAL.brass, 0, top + 0.1, 0.014, 8);
  return { group: g };
};

export const sunburstMirror: ProcBuilder = (ctx) => {
  const g = part('sunburstMirror');
  const t = tones(ctx, { main: '#C9A24A', dark: '#9C7A2E', light: '#E0C27A' });
  const cy = 0.4;
  const ray = (len: number, wid: number, from: number): Pt[] => [
    [0, from],
    [-wid / 2, from + len * 0.3],
    [0, from + len],
    [wid / 2, from + len * 0.3],
  ];
  const longRay = ray(0.215, 0.04, 0.17);
  const shortRay = ray(0.14, 0.034, 0.17);
  const count = 16;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const m = slab(g, longRay, 0.012, t.main, 0, cy, 0);
    m.rotation.z = a;
    const k = slab(g, shortRay, 0.012, t.dark, 0, cy, 0.012);
    k.rotation.z = a + Math.PI / count;
    // a bead at the tip of every long ray
    ball(g, 0.014, t.light, -Math.sin(a) * 0.392, cy + Math.cos(a) * 0.392, 0.012, 8);
  }
  disc(g, 0.2, 0.024, t.dark, 0, cy, 0.012, 32);
  disc(g, 0.17, 0.02, t.main, 0, cy, 0.034, 32);
  disc(g, 0.145, 0.014, GLASS, 0, cy, 0.04, 32);
  ring(g, 0.165, 0.014, t.light, 0, cy, 0.044, 0, 0);
  const sheen = lighten(GLASS, 0.6);
  box(g, 0.026, 0.19, 0.004, sheen, -0.04, cy + 0.03, 0.049).rotation.z = 0.6;
  box(g, 0.014, 0.09, 0.004, sheen, 0.03, cy - 0.04, 0.049).rotation.z = 0.6;
  return { group: g };
};

export const tapestry: ProcBuilder = (ctx) => {
  const g = part('tapestry');
  const t = tones(ctx, { main: '#DCC9A6', dark: '#B0623F', light: '#F4EBD8' });
  const W = 0.52;
  const top = 0.72;
  const bottom = 0.13;
  const mid = (top + bottom) / 2;
  const h = top - bottom;
  const accent = mix(t.main, t.dark, 0.5);
  // the cloth, then its design: a rainbow of arcs over bands and a row of triangles
  box(g, W, h, 0.012, t.main, 0, mid, 0.006);
  const arcY = top - 0.17;
  slab(g, hillPoints(0.2, 0.2), 0.006, t.dark, 0, arcY, 0.012);
  slab(g, hillPoints(0.15, 0.15), 0.006, t.light, 0, arcY, 0.018);
  slab(g, hillPoints(0.1, 0.1), 0.006, accent, 0, arcY, 0.024);
  slab(g, hillPoints(0.05, 0.05), 0.006, t.light, 0, arcY, 0.03);
  box(g, W, 0.026, 0.006, t.dark, 0, arcY - 0.045, 0.015);
  box(g, W, 0.012, 0.006, t.light, 0, arcY - 0.085, 0.015);
  const tri: Pt[] = [[-0.04, 0], [0.04, 0], [0, -0.07]];
  const triBand = arcY - 0.1;
  for (let i = -3; i <= 3; i++) slab(g, tri, 0.006, i % 2 === 0 ? t.dark : accent, i * 0.07, triBand, 0.012);
  box(g, W, 0.022, 0.006, t.dark, 0, triBand - 0.1, 0.015);
  box(g, W, 0.012, 0.006, t.light, 0, triBand - 0.13, 0.015);
  const dia = ngon(0.05, 4, 0);
  for (let i = -2; i <= 2; i++) slab(g, dia, 0.006, i % 2 === 0 ? t.light : t.dark, i * 0.1, bottom + 0.075, 0.012);
  // the fringe
  const n = 17;
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * (W - 0.01);
    const len = 0.13 + (i % 3 === 0 ? 0.012 : 0) - (i % 2) * 0.01;
    box(g, 0.017, len, 0.006, i % 2 === 0 ? t.light : mix(t.light, t.main, 0.5), x, bottom + 0.008 - len / 2, 0.007);
  }
  // the dowel it hangs from, with a knob at each end, and a cord up to a nail
  const rod = cyl(g, 0.014, 0.014, W + 0.1, PAL.woodDark, 0, top + 0.012, 0.02, 10);
  rod.rotation.z = Math.PI / 2;
  ball(g, 0.02, PAL.woodDark, -(W + 0.1) / 2, top + 0.012, 0.02, 8);
  ball(g, 0.02, PAL.woodDark, (W + 0.1) / 2, top + 0.012, 0.02, 8);
  const cord = darken(t.light, 0.35);
  tube(g, [[-W / 2 - 0.04, top + 0.02, 0.02], [-0.12, top + 0.045, 0.016], [0, top + 0.075, 0.012]], 0.004, cord, 8);
  tube(g, [[W / 2 + 0.04, top + 0.02, 0.02], [0.12, top + 0.045, 0.016], [0, top + 0.075, 0.012]], 0.004, cord, 8);
  ball(g, 0.013, PAL.brass, 0, top + 0.075, 0.013, 8);
  return { group: g };
};
