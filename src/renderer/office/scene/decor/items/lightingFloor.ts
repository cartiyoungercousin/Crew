// Lighting: the four floor lamps

import { PAL, ball, cone, cyl, glow, lathe, mix, part, ring, tones, tube, type ProcBuilder } from './kit';
import { lantern, lit } from './lightingKit';

const tripodLamp: ProcBuilder = (ctx) => {
  const g = part('tripodLamp');
  const c = tones(ctx, { main: '#EADFCB', dark: '#CDBFA5', light: '#F6EFE0' });
  const wood = '#9A6B45';
  const R = 0.2;
  const hubY = 0.98;
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const fx = Math.sin(a) * R;
    const fz = Math.cos(a) * R;
    tube(g, [[fx, 0.02, fz], [fx * 0.5 + Math.sin(a) * 0.01, hubY * 0.5, fz * 0.5 + Math.cos(a) * 0.01], [fx * 0.1, hubY, fz * 0.1]], 0.0145, wood, 12);
    ball(g, 0.019, PAL.brass, fx, 0.019, fz, 8);
  }
  // a ring brace that ties the legs together
  ring(g, 0.135, 0.008, PAL.brass, 0, 0.4, 0);
  // brass hub and socket
  cyl(g, 0.045, 0.05, 0.08, PAL.brass, 0, hubY, 0, 12);
  cyl(g, 0.02, 0.02, 0.12, PAL.brass, 0, hubY + 0.06, 0, 8);
  // the drum shade, lit: dark trim rings top and bottom, a brighter bulb glow on top
  const shadeBottom = hubY + 0.04;
  const h = 0.25;
  cyl(g, 0.17, 0.17, h, glow(lit(c.main, 0.5)), 0, shadeBottom + h / 2, 0, 20);
  ring(g, 0.17, 0.008, c.dark, 0, shadeBottom + 0.002, 0);
  ring(g, 0.17, 0.008, c.dark, 0, shadeBottom + h - 0.002, 0);
  cyl(g, 0.13, 0.13, 0.006, glow('#FFE3A8'), 0, shadeBottom + h + 0.002, 0, 16);
  return { group: g };
};

const paperLanternFloor: ProcBuilder = (ctx) => {
  const g = part('paperLanternFloor');
  const paper = ctx.look === 'rust' ? '#E58A55' : ctx.look === 'sage' ? '#A6C98E' : '#EDB972';
  const rib = mix(paper, '#7A4A2A', 0.4);
  const iron = '#3D3733';
  // the foot: a low dome on a flat disc
  lathe(g, [[0.001, 0], [0.17, 0], [0.17, 0.012], [0.12, 0.03], [0.03, 0.06], [0.016, 0.1]], iron, 0, 0, 0, 20);
  cyl(g, 0.012, 0.012, 0.76, iron, 0, 0.46, 0, 8);
  cyl(g, 0.026, 0.026, 0.03, PAL.brass, 0, 0.84, 0, 10);
  const ry = 0.24;
  const cy = 1.25 - ry;
  lantern(g, 0.21, ry, paper, rib, iron, 0, cy, 0, 9);
  return { group: g };
};

const brassGlobeLamp: ProcBuilder = (ctx) => {
  const g = part('brassGlobeLamp');
  const m = tones(ctx, { main: '#C9A24A', dark: '#9C7A2E', light: '#E0C27A' });
  lathe(g, [[0.001, 0], [0.15, 0], [0.15, 0.014], [0.07, 0.05], [0.028, 0.14], [0.02, 0.2]], m.main, 0, 0, 0, 20);
  cyl(g, 0.013, 0.013, 0.78, m.main, 0, 0.58, 0, 8);
  ring(g, 0.024, 0.008, m.dark, 0, 0.35, 0);
  ring(g, 0.024, 0.008, m.dark, 0, 0.8, 0);
  const r = 0.17;
  const cy = 1.25 - r - 0.005;
  cyl(g, 0.05, 0.03, 0.06, m.dark, 0, cy - r - 0.01, 0, 12);
  ball(g, r, glow('#FFD58A'), 0, cy, 0, 18);
  // the cage: a ring round the middle and two upright rings
  ring(g, r + 0.003, 0.0065, m.main, 0, cy, 0);
  ring(g, r + 0.003, 0.0065, m.main, 0, cy, 0, 0, 0);
  ring(g, r + 0.003, 0.0065, m.main, 0, cy, 0, 0, 0).rotation.set(0, Math.PI / 2, 0);
  cone(g, 0.034, 0.05, m.main, 0, cy + r + 0.012, 0, 10);
  ball(g, 0.014, m.dark, 0, cy + r + 0.04, 0, 8);
  return { group: g };
};

/** A torchiere: a slim stem and a wide uplight bowl whose lit top shines up and into the room */
const torchiereLamp: ProcBuilder = (ctx) => {
  const g = part('torchiereLamp');
  const m = tones(ctx, { main: '#8A6A3A', dark: '#634A25', light: '#A98A5A' });
  lathe(g, [[0.001, 0], [0.19, 0], [0.19, 0.016], [0.1, 0.034], [0.03, 0.07], [0.018, 0.12]], m.main, 0, 0, 0, 20);
  cyl(g, 0.014, 0.014, 0.98, m.main, 0, 0.55, 0, 8);
  cyl(g, 0.03, 0.03, 0.025, m.dark, 0, 0.5, 0, 10);
  cyl(g, 0.03, 0.03, 0.025, m.dark, 0, 0.9, 0, 10);
  // the bowl: a cone that opens upwards, a rim, and the lit top
  const top = 1.3;
  const bh = 0.26;
  cyl(g, 0.19, 0.045, bh, m.dark, 0, top - bh / 2, 0, 20);
  ring(g, 0.19, 0.012, m.main, 0, top - 0.004, 0);
  cyl(g, 0.178, 0.178, 0.006, glow('#FFC879'), 0, top - 0.004, 0, 20);
  cyl(g, 0.1, 0.1, 0.006, glow('#FFE3A8'), 0, top - 0.0, 0, 16);
  return { group: g };
};

export const LIGHTING_FLOOR_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  tripodLamp,
  paperLanternFloor,
  brassGlobeLamp,
  torchiereLamp,
};
