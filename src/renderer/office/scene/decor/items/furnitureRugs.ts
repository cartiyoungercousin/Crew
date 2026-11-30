// Furniture: rugs and doormats.

import { box, darken, ellipsoid, lighten, mix, part, ring, tones, type ProcBuilder } from './kit';
import { around, disc, rng, slab } from './furnitureParts';

const rugBraided: ProcBuilder = (ctx) => {
  const g = part('rugBraided');
  const c = tones(ctx, { main: '#D8C2A0', dark: '#9C6A4B', light: '#EFE4CF' });
  const accent = mix(c.dark, c.main, 0.45);
  disc(g, 0.77, 0.77, 0.016, c.dark, 0, 0, 0, 56);
  // bands of braid, each a hair higher than the one outside it
  const bands: [number, number, string][] = [
    [0.76, 0.019, c.main],
    [0.64, 0.021, c.dark],
    [0.56, 0.023, c.light],
    [0.45, 0.025, c.main],
    [0.35, 0.027, accent],
    [0.25, 0.029, c.light],
    [0.13, 0.031, c.dark],
  ];
  for (const [r, top, color] of bands) disc(g, r, r, top, color, 0, 0, 0, 56);
  // the rope that finishes the edge
  ring(g, 0.78, 0.016, c.dark, 0, 0.016, 0);
  ring(g, 0.78, 0.0125, c.main, 0, 0.0175, 0);
  // herringbone of the braid: short strands leaning one way, then the other
  around(60, (a, i) => {
    const t = box(g, 0.011, 0.004, 0.034, i % 2 === 0 ? c.light : c.dark, Math.sin(a) * 0.78, 0.0325, Math.cos(a) * 0.78);
    t.rotation.y = a + (i % 2 === 0 ? 0.7 : -0.7);
  });
  around(48, (a, i) => {
    const t = box(g, 0.012, 0.003, 0.05, i % 2 === 0 ? c.main : accent, Math.sin(a) * 0.6, 0.0245, Math.cos(a) * 0.6);
    t.rotation.y = a + (i % 2 === 0 ? 0.6 : -0.6);
  });
  around(30, (a, i) => {
    const t = box(g, 0.012, 0.003, 0.045, i % 2 === 0 ? c.dark : c.light, Math.sin(a) * 0.4, 0.0265, Math.cos(a) * 0.4);
    t.rotation.y = a + (i % 2 === 0 ? 0.6 : -0.6);
  });
  return { group: g };
};

const rugOval: ProcBuilder = (ctx) => {
  const g = part('rugOval');
  const c = tones(ctx, { main: '#E3D6BC', dark: '#A98466', light: '#F4EBD8' });
  const rx = 1.1;
  const rz = 0.75;
  const layers: [number, number, string][] = [
    [1, 0.018, c.dark],
    [0.94, 0.02, c.main],
    [0.89, 0.022, c.dark],
    [0.86, 0.024, c.light],
    [0.7, 0.026, c.main],
    [0.675, 0.028, c.dark],
    [0.65, 0.03, c.light],
  ];
  for (const [s, top, color] of layers) disc(g, rx * s, rz * s, top, color, 0, 0, 0, 56);
  // flecks of coloured wool across the field, in a fixed scatter
  const rand = rng(7);
  for (let i = 0; i < 44; i++) {
    const a = rand() * Math.PI * 2;
    const rf = Math.sqrt(rand()) * 0.58;
    const x = Math.cos(a) * rx * rf;
    const z = Math.sin(a) * rz * rf;
    const fleck = i % 3 === 0 ? c.dark : i % 3 === 1 ? c.main : mix(c.dark, c.light, 0.5);
    disc(g, 0.028 + rand() * 0.016, 0.02 + rand() * 0.012, 0.003, fleck, x, 0.03, z, 7);
  }
  return { group: g };
};

// A runner-style kilim: dark border, rows of diamonds down the field, striped ends and a fringe.
const rugKilim: ProcBuilder = (ctx) => {
  const g = part('rugKilim');
  const c = tones(ctx, { main: '#C98A62', dark: '#7A3F2E', light: '#EBD9B8' });
  const gold = ctx.tone ? mix(c.main, '#D9B04A', 0.55) : '#D4A747';
  slab(g, 2.3, 1.0, 0.018, c.dark, 0, 0, 0);
  slab(g, 2.16, 0.86, 0.021, c.light, 0, 0, 0);
  slab(g, 2.12, 0.82, 0.024, c.main, 0, 0, 0);
  // striped ends of the field
  for (const s of [-1, 1]) {
    const stripes: [number, number, string][] = [
      [0.945, 0.046, gold],
      [0.991, 0.046, c.light],
      [1.037, 0.046, c.dark],
    ];
    for (const [x, w, color] of stripes) slab(g, w, 0.82, 0.027, color, s * x, 0, 0);
    // the fringe
    for (let k = 0; k < 29; k++) slab(g, 0.06, 0.012, 0.006, c.light, s * 1.18, 0, -0.44 + k * 0.0315);
  }
  // the diamonds, each with a diamond in it and a dot at its heart
  const centres = [-0.6, 0, 0.6];
  centres.forEach((x, i) => {
    const outer = i % 2 === 0 ? c.dark : gold;
    const d1 = slab(g, 0.424, 0.424, 0.003, outer, x, 0.024, 0);
    d1.rotation.y = Math.PI / 4;
    const d2 = slab(g, 0.27, 0.27, 0.003, c.light, x, 0.027, 0);
    d2.rotation.y = Math.PI / 4;
    const d3 = slab(g, 0.12, 0.12, 0.003, i % 2 === 0 ? gold : c.dark, x, 0.03, 0);
    d3.rotation.y = Math.PI / 4;
  });
  // small lozenges in the gaps between the diamonds
  for (const x of [-0.3, 0.3])
    for (const z of [-0.3, 0.3]) {
      const d = slab(g, 0.09, 0.09, 0.003, x < 0 ? gold : c.dark, x, 0.024, z);
      d.rotation.y = Math.PI / 4;
    }
  return { group: g };
};

// A shaggy rug: rows of soft pile, long tufts laid side by side with the rows staggered.
const rugShaggy: ProcBuilder = (ctx) => {
  const g = part('rugShaggy');
  const c = tones(ctx, { main: '#E6DAC2', dark: '#BBA98A', light: '#F6EEDC' });
  slab(g, 1.74, 1.34, 0.018, c.dark, 0, 0, 0);
  const rowStep = 0.12;
  const rows = 11;
  for (let r = 0; r < rows; r++) {
    const z = (r - (rows - 1) / 2) * rowStep;
    const colour = r % 2 === 0 ? c.light : mix(c.main, c.dark, 0.5);
    const pieces: [number, number][] =
      r % 2 === 0
        ? [
            [-0.56, 0.31],
            [0, 0.31],
            [0.56, 0.31],
          ]
        : [
            [-0.72, 0.16],
            [-0.28, 0.3],
            [0.28, 0.3],
            [0.72, 0.16],
          ];
    for (const [x, len] of pieces) {
      // an elongated pillow of pile
      ellipsoid(g, len, 0.02, 0.07, colour, x, 0.017 + (g.children.length % 3 === 0 ? 0.002 : 0), z, 8);
    }
  }
  return { group: g };
};

const rugPatchwork: ProcBuilder = (ctx) => {
  const g = part('rugPatchwork');
  const c = tones(ctx, { main: '#C9936B', dark: '#7E5A48', light: '#EADFCB' });
  const sage = ctx.tone ? mix(c.light, '#8FA68A', 0.7) : '#8FA68A';
  const gold = ctx.tone ? mix(c.main, '#D1A64A', 0.6) : '#D1A64A';
  const slate = ctx.tone ? mix(c.dark, '#6C7F96', 0.6) : '#6C7F96';
  const cloth = [c.main, c.light, sage, gold, slate, c.dark];
  slab(g, 2.0, 1.5, 0.018, c.dark, 0, 0, 0);
  const cols = 5;
  const rows = 4;
  const pw = 0.38;
  const pd = 0.34;
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const x = (i - (cols - 1) / 2) * pw;
      const z = (j - (rows - 1) / 2) * pd;
      const k = (i * 3 + j * 5) % cloth.length;
      const base = cloth[k] as string;
      slab(g, pw - 0.03, pd - 0.03, 0.023, base, x, 0, z);
      const trim = k === 1 || k === 3 ? c.dark : lighten(base, 0.45);
      switch ((i + j * 2) % 5) {
        case 0:
          slab(g, pw - 0.1, pd - 0.1, 0.027, trim, x, 0, z);
          slab(g, pw - 0.15, pd - 0.15, 0.03, base, x, 0, z);
          break;
        case 1: {
          const d = slab(g, 0.19, 0.19, 0.027, trim, x, 0, z);
          d.rotation.y = Math.PI / 4;
          break;
        }
        case 2:
          slab(g, pw - 0.07, 0.04, 0.027, trim, x, 0, z - 0.06);
          slab(g, pw - 0.07, 0.04, 0.027, trim, x, 0, z + 0.06);
          break;
        case 3:
          slab(g, 0.04, pd - 0.07, 0.027, trim, x - 0.07, 0, z);
          slab(g, 0.04, pd - 0.07, 0.027, trim, x + 0.07, 0, z);
          break;
        default:
          disc(g, 0.07, 0.07, 0.004, trim, x, 0.023, z, 14);
      }
    }
  return { group: g };
};

type MatLook = { body: string; edge: string; weave: string; tuft: string };

const MAT_LOOKS: Readonly<Record<string, MatLook>> = {
  natural: { body: '#B99C6E', edge: '#6E4E36', weave: '#CDB383', tuft: '#8C6D49' },
  sage: { body: '#9DB098', edge: '#4F6A52', weave: '#B7C7B1', tuft: '#6E856A' },
  slate: { body: '#7E90A5', edge: '#3F4F66', weave: '#9DADBF', tuft: '#566A82' },
  rust: { body: '#C58564', edge: '#7A3F2E', weave: '#DCA487', tuft: '#9C5B40' },
};

// A woven doormat: a basket-weave field in a border.
const matWoven: ProcBuilder = (ctx) => {
  const g = part('matWoven');
  const m = MAT_LOOKS[ctx.look ?? 'natural'] ?? (MAT_LOOKS.natural as MatLook);
  slab(g, 0.9, 0.5, 0.022, m.edge, 0, 0, 0);
  slab(g, 0.84, 0.44, 0.025, m.tuft, 0, 0, 0);
  slab(g, 0.8, 0.4, 0.027, m.body, 0, 0, 0);
  // basket weave: alternate cells stand a little proud, long ways then crossways
  const cols = 10;
  const rows = 5;
  const cw = 0.8 / cols;
  const cd = 0.4 / rows;
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const x = (i - (cols - 1) / 2) * cw;
      const z = (j - (rows - 1) / 2) * cd;
      const across = (i + j) % 2 === 0;
      if (across) slab(g, cw - 0.012, cd * 0.42, 0.004, m.weave, x, 0.027, z - cd * 0.23);
      if (across) slab(g, cw - 0.012, cd * 0.42, 0.004, m.weave, x, 0.027, z + cd * 0.23);
      else {
        slab(g, cw * 0.42, cd - 0.012, 0.004, m.weave, x - cw * 0.23, 0.027, z);
        slab(g, cw * 0.42, cd - 0.012, 0.004, m.weave, x + cw * 0.23, 0.027, z);
      }
    }
  return { group: g };
};

const matPaw: ProcBuilder = (ctx) => {
  const g = part('matPaw');
  const looks: Readonly<Record<string, { body: string; edge: string; paw: string }>> = {
    cream: { body: '#E6D8B9', edge: '#B5744F', paw: '#4A3A30' },
    slate: { body: '#7E90A5', edge: '#3F4F66', paw: '#F1E6D2' },
    sage: { body: '#B9C7B0', edge: '#5F7A60', paw: '#3A4A3A' },
  };
  const m = looks[ctx.look ?? 'cream'] ?? (looks.cream as { body: string; edge: string; paw: string });
  slab(g, 0.9, 0.5, 0.022, m.edge, 0, 0, 0);
  slab(g, 0.84, 0.44, 0.026, m.body, 0, 0, 0);
  // a thin line inside the border
  const line = darken(m.body, 0.12);
  slab(g, 0.8, 0.012, 0.028, line, 0, 0, 0.2);
  slab(g, 0.8, 0.012, 0.028, line, 0, 0, -0.2);
  slab(g, 0.012, 0.4, 0.028, line, 0.4, 0, 0);
  slab(g, 0.012, 0.4, 0.028, line, -0.4, 0, 0);
  const paw = (x: number, z: number, turn: number): void => {
    const p = part('paw', g);
    p.position.set(x, 0.026, z);
    p.rotation.y = turn;
    disc(p, 0.1, 0.075, 0.006, m.paw, 0, 0, 0.03, 22);
    disc(p, 0.05, 0.04, 0.006, m.paw, -0.06, 0, 0.06, 16);
    disc(p, 0.05, 0.04, 0.006, m.paw, 0.06, 0, 0.06, 16);
    const toes: [number, number][] = [
      [-0.125, -0.07],
      [-0.045, -0.135],
      [0.045, -0.135],
      [0.125, -0.07],
    ];
    toes.forEach(([tx, tz], i) => {
      const t = disc(p, 0.036, 0.048, 0.006, m.paw, tx, 0, tz, 16);
      t.rotation.y = (i < 2 ? 1 : -1) * (i === 0 || i === 3 ? 0.5 : 0.18);
    });
  };
  paw(-0.2, 0.05, 0.28);
  paw(0.2, 0.0, -0.28);
  return { group: g };
};

export const FURNITURE_RUG_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  rugBraided,
  rugOval,
  rugKilim,
  rugShaggy,
  rugPatchwork,
  matWoven,
  matPaw,
};
