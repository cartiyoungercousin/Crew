// Lighting: the five table lamps (a lava lamp, a banker's lamp, a mushroom lamp, a salt lamp, a
// moon lamp)

import { PAL, ball, cone, cyl, ellipsoid, glow, lathe, mix, moving, part, ring, tube, box, type ProcBuilder } from './kit';
import { halfPipe, patch } from './lightingKit';

const lavaLamp: ProcBuilder = (ctx) => {
  const g = part('lavaLamp');
  const look =
    ctx.look === 'rose'
      ? { body: '#C95C7B', wax: '#FFB4B8' }
      : ctx.look === 'teal'
        ? { body: '#2F9C8E', wax: '#A8EFCF' }
        : { body: '#E0703A', wax: '#FFC372' };
  const metal = '#9A6A3A';
  const base = 0.1;
  const bh = 0.24;
  const rBot = 0.056;
  const rTop = 0.034;
  lathe(g, [[0.001, 0], [0.076, 0], [0.078, 0.012], [0.068, 0.04], [0.057, base + 0.002]], metal, 0, 0, 0, 18);
  ring(g, 0.07, 0.006, '#6B4526', 0, 0.03, 0);
  cyl(g, rTop, rBot, bh, glow(look.body), 0, base + bh / 2, 0, 18);
  cyl(g, 0.04, 0.04, 0.026, metal, 0, base + bh + 0.012, 0, 14);
  cone(g, 0.037, 0.05, metal, 0, base + bh + 0.049, 0, 14);
  const radius = (y: number): number => rBot - (rBot - rTop) * ((y - base) / bh) + 0.003;
  // wax pooled at the bottom
  ellipsoid(g, radius(0.14), 0.034, radius(0.14), glow(look.wax), 0, 0.135, 0, 14);
  const blobs: { y: number; ry: number; amp: number; speed: number; phase: number }[] = [
    { y: 0.205, ry: 0.032, amp: 0.035, speed: 0.31, phase: 0 },
    { y: 0.265, ry: 0.025, amp: 0.04, speed: 0.23, phase: 2.2 },
    { y: 0.315, ry: 0.02, amp: 0.02, speed: 0.37, phase: 4.1 },
  ];
  const groups = blobs.map((b) => {
    const m = moving(part('wax', g));
    m.position.y = b.y;
    const r = radius(b.y);
    ellipsoid(m, r, b.ry, r, glow(look.wax), 0, 0, 0, 14);
    return m;
  });
  return {
    group: g,
    animate: (t, motion) => {
      const k = motion === 'still' ? 0 : motion === 'lean' ? 0.6 : 1;
      blobs.forEach((b, i) => {
        const m = groups[i];
        if (m) m.position.y = b.y + Math.sin(t * b.speed + b.phase) * b.amp * k;
      });
    },
  };
};

// A banker's lamp: a half-pipe of green glass over a brass stem and round brass foot, with a pull
// chain
const bankersLamp: ProcBuilder = (ctx) => {
  const g = part('bankersLamp');
  const glass = ctx.look === 'amber' ? '#D9983E' : ctx.look === 'blue' ? '#4C7FB5' : '#3E9C70';
  const brass = PAL.brass;
  lathe(g, [[0.001, 0], [0.09, 0], [0.09, 0.014], [0.07, 0.03], [0.022, 0.044]], brass, 0, 0, 0, 20);
  cyl(g, 0.012, 0.012, 0.26, brass, 0, 0.17, 0, 8);
  ring(g, 0.02, 0.007, '#9C7A2E', 0, 0.075, 0);
  const y = 0.3;
  halfPipe(g, 0.095, 0.28, glow(glass), 0, y, 0);
  // the lit underside and the brass rims
  box(g, 0.27, 0.006, 0.18, glow('#FFE6AE'), 0, y - 0.001, 0);
  box(g, 0.285, 0.01, 0.01, brass, 0, y + 0.002, 0.092);
  box(g, 0.285, 0.01, 0.01, brass, 0, y + 0.002, -0.092);
  // a brass band over the top of the shade
  halfPipe(g, 0.097, 0.03, '#9C7A2E', 0, y, 0);
  // pull chain with a bead
  tube(g, [[0.115, y - 0.002, 0.0], [0.119, y - 0.04, 0.0], [0.117, y - 0.075, 0.0]], 0.0025, brass, 6);
  ball(g, 0.009, brass, 0.117, y - 0.083, 0, 8);
  return { group: g };
};

const mushroomLamp: ProcBuilder = (ctx) => {
  const g = part('mushroomLamp');
  const cap = ctx.look === 'honey' ? '#F0C068' : ctx.look === 'sage' ? '#A5C99C' : '#E48A5E';
  const R = 0.1;
  const H = 0.12;
  const y0 = 0.135;
  const pts: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    pts.push([Math.max(0.001, R * Math.cos(a)), H * Math.sin(a)]);
  }
  // foot, stem
  lathe(g, [[0.001, 0], [0.075, 0], [0.075, 0.012], [0.05, 0.026], [0.03, 0.05], [0.036, y0 + 0.01]], '#EFE3CB', 0, 0, 0, 16);
  cyl(g, 0.036, 0.034, 0.06, '#EFE3CB', 0, 0.09, 0, 14);
  // the cap: a lit dome with a cream gill disc under it and spots on it
  cyl(g, R * 0.98, R * 0.98, 0.012, '#EFE3CB', 0, y0, 0, 20);
  lathe(g, pts, glow(cap), 0, y0 + 0.004, 0, 22);
  const spotColor = glow(mix(cap, '#FFF4D8', 0.7));
  const dots: [number, number, number][] = [
    [1.15, 0.2, 0.015],
    [0.75, 1.6, 0.017],
    [0.65, 3.4, 0.015],
    [0.85, 4.8, 0.016],
    [1.42, 3.0, 0.011],
  ];
  for (const [el, az, r] of dots) {
    const x = R * Math.cos(el) * Math.sin(az);
    const z = R * Math.cos(el) * Math.cos(az);
    const y = H * Math.sin(el);
    ball(g, r, spotColor, x, y0 + 0.004 + y, z, 8);
  }
  return { group: g };
};

// A Himalayan salt lamp: a faceted glowing block of rose and amber on a little wooden base.
const saltLamp: ProcBuilder = (ctx) => {
  const g = part('saltLamp');
  const tint =
    ctx.look === 'rose'
      ? ['#E9908A', '#D97874', '#F5B1A6']
      : ctx.look === 'pale'
        ? ['#F6D9B2', '#EBC596', '#FFEBCB']
        : ['#F59B5C', '#E88444', '#FFB574'];
  const wood = '#A5784F';
  lathe(g, [[0.001, 0], [0.098, 0], [0.104, 0.012], [0.096, 0.036], [0.001, 0.037]], wood, 0, 0, 0, 18);
  ring(g, 0.1, 0.007, '#7A5436', 0, 0.015, 0);
  // the block: three rough six-sided chunks turned against each other so their edges read as facets
  const a = cyl(g, 0.052, 0.082, 0.13, glow(tint[0] as string), 0, 0.1, 0, 6);
  a.rotation.y = 0.3;
  const b = cyl(g, 0.036, 0.062, 0.11, glow(tint[1] as string), 0.006, 0.165, -0.004, 6);
  b.rotation.y = 0.9;
  b.rotation.z = 0.06;
  const c = cyl(g, 0.016, 0.04, 0.075, glow(tint[2] as string), -0.024, 0.18, 0.02, 5);
  c.rotation.z = -0.2;
  c.rotation.y = 0.2;
  // a dark wire coming out of the base
  tube(g, [[0.09, 0.02, 0.02], [0.12, 0.012, 0.045]], 0.004, '#2E2622', 6);
  return { group: g };
};

/** A moon lamp: a softly glowing moon with shallow craters, cupped in a ring on a small wooden stand */
const moonLamp: ProcBuilder = (ctx) => {
  const g = part('moonLamp');
  const face = ctx.look === 'harvest' ? '#FFB35E' : ctx.look === 'blush' ? '#F5B4A0' : '#FFE3A0';
  const crater = mix(face, '#B58A4A', 0.28);
  const wood = '#C99A68';
  lathe(g, [[0.001, 0], [0.085, 0], [0.085, 0.02], [0.056, 0.034], [0.001, 0.036]], wood, 0, 0, 0, 18);
  const R = 0.1;
  const cy = 0.034 + R - 0.014;
  ring(g, 0.07, 0.009, '#8A5A3B', 0, 0.044, 0);
  ball(g, R, glow(face), 0, cy, 0, 20);
  const craters: [number, number, number, number, number][] = [
    [0.7, 0.6, 0.45, 0.025, 0.004],
    [-0.1, 0.5, 0.85, 0.018, 0.004],
    [0.45, 0.85, 0.35, 0.02, 0.004],
    [0.9, 0.2, 0.4, 0.016, 0.004],
    [0.3, 0.1, 1.0, 0.014, 0.004],
    [0.1, 1.0, 0.2, 0.017, 0.004],
  ];
  for (const [nx, ny, nz, rx, th] of craters) patch(g, R, [0, cy, 0], [nx, ny, nz], rx, th, glow(crater));
  return { group: g };
};

export const LIGHTING_TABLE_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  lavaLamp,
  bankersLamp,
  mushroomLamp,
  saltLamp,
  moonLamp,
};
