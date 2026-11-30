import { Group } from 'three';
import {
  PAL,
  ball,
  box,
  cone,
  cyl,
  darken,
  ellipsoid,
  glow,
  leaf,
  lathe,
  lighten,
  part,
  tube,
  type ProcBuilder,
} from './kit';
import { HOOK_Z, band, bead, disc, fit, flatLeaf, pick, sagLine, wallHook } from './petsSeasonalKit';

const TREE_LOOKS: Record<string, { balls: [string, string, string]; ribbon: string }> = {
  warm: { balls: ['#B8503F', '#D9A441', '#F1E6D2'], ribbon: '#D9A441' },
  frost: { balls: ['#6C7F96', '#C9D1D6', '#F1E6D2'], ribbon: '#C9D1D6' },
};

const xmasTree: ProcBuilder = (ctx) => {
  const g = part('xmasTree');
  const look = TREE_LOOKS[ctx.look ?? 'warm'] ?? (TREE_LOOKS.warm as (typeof TREE_LOOKS)['warm']);
  const pineA = '#3F6F53';
  const pineB = '#4E8660';
  // the skirt, the trunk
  lathe(g, [[0.001, 0], [0.31, 0], [0.31, 0.022], [0.08, 0.12], [0.001, 0.12]], PAL.cream, 0, 0, 0, 20);
  cyl(g, 0.035, 0.04, 0.22, '#6B4A35', 0, 0.2, 0, 8);
  // the tiers
  const tiers = [
    { r: 0.33, h: 0.5, y: 0.14 },
    { r: 0.28, h: 0.46, y: 0.41 },
    { r: 0.22, h: 0.42, y: 0.69 },
    { r: 0.16, h: 0.38, y: 0.96 },
    { r: 0.1, h: 0.32, y: 1.21 },
  ];
  tiers.forEach((t, i) => {
    cone(g, t.r, t.h, i % 2 ? pineB : pineA, 0, t.y + t.h / 2, 0, 12);
    if (i < 4) {
      const n = 9;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + i * 0.5;
        // a spray of needles drooping from the tier's lower edge
        const b = cone(g, t.r * 0.12, t.r * 0.52, i % 2 ? pineA : pineB, Math.sin(a) * t.r * 0.76, t.y + 0.05, Math.cos(a) * t.r * 0.76, 6);
        b.rotation.order = 'YXZ';
        b.rotation.y = a;
        b.rotation.x = Math.PI / 2 + 0.4;
      }
    }
  });
  const treeR = (y: number): number => {
    let r = 0;
    for (const t of tiers) if (y >= t.y && y <= t.y + t.h) r = Math.max(r, t.r * (1 - (y - t.y) / t.h));
    return r;
  };
  // fairy lights spiralling up the tree (glowing beads), and baubles in between
  const warm = [glow('#FFD58A'), glow('#FFC27A'), glow('#FFE9B8')];
  const lights = 26;
  for (let i = 0; i < lights; i++) {
    const u = (i + 0.5) / lights;
    const y = 0.26 + u * 1.12;
    const a = u * Math.PI * 2 * 3.1;
    const r = treeR(y) + 0.008;
    ball(g, 0.02, pick(warm, i), Math.sin(a) * r, y, Math.cos(a) * r, 5);
  }
  for (let i = 0; i < 9; i++) {
    const u = (i + 0.5) / 9;
    const y = 0.32 + u * 0.95;
    const a = u * Math.PI * 2 * 2.3 + 1.1;
    const r = treeR(y) + 0.012;
    ball(g, 0.03, pick(look.balls, i), Math.sin(a) * r, y, Math.cos(a) * r, 7);
  }
  // the star
  const star = glow('#FFD98A');
  const sy = 1.61;
  ball(g, 0.034, star, 0, sy, 0, 8);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const m = cone(g, 0.026, 0.075, star, Math.sin(a) * 0.0375, sy + Math.cos(a) * 0.0375, 0, 5);
    m.rotation.z = -a;
    m.scale.z = 0.6;
  }
  // presents at the foot
  const gift = (w: number, h: number, d: number, x: number, z: number, yaw: number, c: string, rb: string): void => {
    const p = part('gift', g);
    p.position.set(x, 0, z);
    p.rotation.y = yaw;
    box(p, w, h, d, c, 0, h / 2, 0);
    box(p, w * 0.2, h + 0.004, d + 0.004, rb, 0, h / 2, 0);
    box(p, w + 0.004, h + 0.004, d * 0.2, rb, 0, h / 2, 0);
    ball(p, 0.014, rb, 0, h + 0.008, 0, 6);
  };
  gift(0.14, 0.12, 0.12, 0.2, 0.22, 0.35, look.balls[0], look.ribbon);
  gift(0.1, 0.09, 0.1, -0.22, 0.24, -0.3, look.balls[2], look.balls[0]);
  gift(0.09, 0.07, 0.09, 0.02, 0.31, 0.1, look.balls[1], look.balls[2]);
  return { group: fit(g, ctx.kind) };
};

const SCARF: Record<string, string> = { terracotta: '#C97A5D', sage: '#7E9C7A', slate: '#6C7F96' };

const snowman: ProcBuilder = (ctx) => {
  const g = part('snowman');
  const scarf = SCARF[ctx.look ?? 'terracotta'] ?? (SCARF.terracotta as string);
  const snow = '#F4F1EA';
  const coal = PAL.ink;
  cyl(g, 0.082, 0.088, 0.016, snow, 0, 0.008, 0, 14);
  ball(g, 0.075, snow, 0, 0.082, 0, 14);
  ball(g, 0.055, snow, 0, 0.18, 0, 14);
  ball(g, 0.042, snow, 0, 0.255, 0, 12);
  // the scarf: a wrap round the neck and a tail
  band(g, 0.043, 0.014, scarf, 0, 0.212, 0, Math.PI / 2);
  box(g, 0.024, 0.08, 0.012, scarf, 0.028, 0.17, 0.05);
  box(g, 0.026, 0.01, 0.014, lighten(scarf, 0.45), 0.028, 0.16, 0.05);
  box(g, 0.026, 0.01, 0.014, lighten(scarf, 0.45), 0.028, 0.14, 0.05);
  // the hat, with a pom-pom
  cyl(g, 0.046, 0.046, 0.016, scarf, 0, 0.284, 0, 14);
  lathe(g, [[0.001, 0.29], [0.044, 0.29], [0.044, 0.3], [0.036, 0.318], [0.02, 0.33], [0.001, 0.333]], lighten(scarf, 0.25), 0, 0, 0, 14);
  ball(g, 0.014, snow, 0, 0.344, 0, 8);
  // face and buttons
  ball(g, 0.006, coal, -0.017, 0.262, 0.036, 6);
  ball(g, 0.006, coal, 0.017, 0.262, 0.036, 6);
  cone(g, 0.008, 0.04, '#D9803F', 0, 0.248, 0.058, 8).rotation.x = Math.PI / 2;
  for (let i = 0; i < 3; i++) ball(g, 0.0045, coal, (i - 1) * 0.014, 0.232 - (i === 1 ? 0.004 : 0), 0.04, 5);
  ball(g, 0.008, coal, 0, 0.19, 0.054, 6);
  ball(g, 0.008, coal, 0, 0.158, 0.054, 6);
  // twig arms
  for (const sx of [-1, 1]) {
    tube(g, [[sx * 0.05, 0.18, 0.0], [sx * 0.085, 0.2, 0.0], [sx * 0.115, 0.235, 0.0]], 0.005, '#6B4A35', 6);
    tube(g, [[sx * 0.1, 0.212, 0.0], [sx * 0.118, 0.215, 0.0], [sx * 0.13, 0.22, 0.0]], 0.0035, '#6B4A35', 4);
  }
  return { group: fit(g, ctx.kind) };
};

const WREATH_RIBBON: Record<string, string> = { brick: '#B8503F', cream: '#EADFCB', plum: '#7A5C7E' };

const wreath: ProcBuilder = (ctx) => {
  const g = part('wreath');
  const ribbon = WREATH_RIBBON[ctx.look ?? 'brick'] ?? (WREATH_RIBBON.brick as string);
  const R = 0.22;
  const cy = 0.3;
  const z0 = 0.06;
  band(g, R, 0.03, '#3A5E48', 0, cy, z0, 0);
  const n = 34;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = R + (i % 2 ? 0.022 : -0.022);
    const c = cone(g, 0.026, 0.13, i % 3 === 0 ? '#4E8660' : i % 3 === 1 ? '#3F6F53' : '#5C9468', Math.cos(a) * rr, cy + Math.sin(a) * rr, z0 + (i % 3) * 0.01 - 0.01, 6);
    // pointing along the circle, a little outward
    c.rotation.z = a - Math.PI / 2 + (i % 2 ? 0.35 : -0.35);
    c.scale.z = 0.8;
  }
  // berries
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    const rr = R + (i % 2 ? 0.03 : -0.03);
    bead(g, 0.012, '#B8503F', Math.cos(a) * rr, cy + Math.sin(a) * rr, z0 + 0.035);
  }
  // the bow at the lower right
  const bx = 0.07;
  const by = cy - R * 0.97;
  const bz = z0 + 0.04;
  ellipsoid(g, 0.05, 0.026, 0.012, ribbon, bx - 0.05, by + 0.012, bz, 8).rotation.z = 0.35;
  ellipsoid(g, 0.05, 0.026, 0.012, ribbon, bx + 0.05, by + 0.012, bz, 8).rotation.z = -0.35;
  box(g, 0.028, 0.07, 0.01, ribbon, bx - 0.022, by - 0.04, bz - 0.005).rotation.z = -0.25;
  box(g, 0.028, 0.07, 0.01, ribbon, bx + 0.022, by - 0.04, bz - 0.005).rotation.z = 0.25;
  ball(g, 0.02, darken(ribbon, 0.15), bx, by, bz + 0.004, 8);
  // the hook, and the ribbon it hangs on
  const top = cy + R + 0.045;
  wallHook(g, 0, top + 0.03);
  tube(g, [[0, top + 0.03, HOOK_Z], [0.004, top + 0.01, 0.045], [0, top - 0.012, z0]], 0.006, ribbon, 6);
  return { group: fit(g, 'wall') };
};

const STOCKING_LOOKS: Record<string, [string, string, string]> = {
  classic: ['#B8503F', '#4E7A5A', '#EADFCB'],
  soft: ['#C97A5D', '#7E9C7A', '#6C7F96'],
};

// A little mantel ledge with a pine garland and three stockings hung from hooks on its front.
const stockings: ProcBuilder = (ctx) => {
  const g = part('stockings');
  const cols = STOCKING_LOOKS[ctx.look ?? 'classic'] ?? (STOCKING_LOOKS.classic as [string, string, string]);
  const top = 0.55;
  const depth = 0.15;
  // the ledge: a top, a fascia, two corbels
  box(g, 1.0, 0.03, depth, PAL.wood, 0, top - 0.015, depth / 2);
  box(g, 0.96, 0.05, 0.022, PAL.woodDark, 0, top - 0.055, depth - 0.011);
  for (const sx of [-1, 1]) {
    box(g, 0.04, 0.09, 0.12, PAL.woodDark, sx * 0.42, top - 0.075, 0.06);
    box(g, 0.04, 0.04, 0.14, PAL.wood, sx * 0.42, top - 0.14, 0.07);
  }
  // greenery along the ledge with berries and two small baubles
  for (let i = 0; i < 11; i++) {
    const x = -0.44 + i * 0.088;
    const c = cone(g, 0.022, 0.1, i % 2 ? '#4E8660' : '#3F6F53', x, top + 0.014, 0.07 + (i % 3) * 0.025, 6);
    c.rotation.z = Math.PI / 2 + (i % 2 ? 0.3 : -0.3);
    c.scale.z = 0.8;
  }
  for (const [x, z] of [[-0.3, 0.1], [0.12, 0.12], [0.36, 0.09]] as const) bead(g, 0.012, '#B8503F', x, top + 0.03, z);
  ball(g, 0.028, '#D9A441', -0.12, top + 0.028, 0.09, 8);
  ball(g, 0.028, '#EADFCB', 0.24, top + 0.028, 0.1, 8);
  // the stockings
  const hookY = top - 0.055;
  [-0.3, 0, 0.3].forEach((x, i) => {
    const body = cols[i] as string;
    const trim = i === 2 ? '#7E9C7A' : '#F6EFE0';
    // hook and loop
    ball(g, 0.011, '#B38B45', x, hookY, depth + 0.012, 6);
    box(g, 0.014, 0.04, 0.008, trim, x, hookY - 0.016, depth + 0.02);
    const p = part('stocking', g);
    p.position.set(x, hookY - 0.04, depth + 0.026);
    box(p, 0.11, 0.055, 0.034, trim, 0, -0.025, 0);
    ellipsoid(p, 0.02, 0.0275, 0.017, trim, -0.055, -0.025, 0, 6);
    ellipsoid(p, 0.02, 0.0275, 0.017, trim, 0.055, -0.025, 0, 6);
    box(p, 0.092, 0.2, 0.028, body, 0, -0.14, 0);
    box(p, 0.094, 0.022, 0.03, i === 2 ? '#B8503F' : trim, 0, -0.12, 0);
    box(p, 0.094, 0.014, 0.03, i === 2 ? '#B8503F' : trim, 0, -0.155, 0);
    // the foot, pointing sideways
    box(p, 0.12, 0.07, 0.028, body, 0.014, -0.255, 0);
    ellipsoid(p, 0.03, 0.035, 0.014, body, -0.044, -0.255, 0, 7);
    ellipsoid(p, 0.026, 0.036, 0.014, trim, 0.08, -0.26, 0, 8);
  });
  return { group: fit(g, 'wall') };
};

// A ribbed pumpkin from eight overlapping lobes in two alternating shades; returns the height of
// its crown.
function pumpkin(p: Group, r: number, c1: string, c2: string, x: number, y: number, z: number, yaw = 0): number {
  const holder = part('pumpkin', p);
  holder.position.set(x, y, z);
  holder.rotation.y = yaw;
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const m = ellipsoid(holder, r * 0.4, r * 0.76, r * 0.6, i % 2 ? c2 : c1, Math.sin(a) * r * 0.42, 0, Math.cos(a) * r * 0.42, 7);
    m.rotation.y = a;
  }
  return y + r * 0.76;
}

function stem(p: Group, r: number, x: number, crown: number, z: number, color: string, lean = 0.15): void {
  const m = cyl(p, r * 0.08, r * 0.13, r * 0.4, color, x, crown + r * 0.1, z, 6);
  m.rotation.z = lean;
}

const PUMPKINS: Record<string, [string, string, string]> = {
  harvest: ['#D17F3B', '#E4EAD7', '#C26A34'],
  frost: ['#E4D2AE', '#8FA68A', '#D9A441'],
};

const pumpkinStack: ProcBuilder = (ctx) => {
  const g = part('pumpkinStack');
  const pal = PUMPKINS[ctx.look ?? 'harvest'] ?? (PUMPKINS.harvest as [string, string, string]);
  const olive = '#6D7A44';
  const A = pal[0];
  const B = pal[1];
  const C = pal[2];
  const rA = 0.105;
  const rB = 0.082;
  const rC = 0.06;
  const topA = pumpkin(g, rA, A, darken(A, 0.08), -0.06, rA * 0.76, -0.01, 0.2);
  stem(g, rA, -0.06, topA - 0.02, -0.01, olive, 0.1);
  const topB = pumpkin(g, rB, B, darken(B, 0.07), 0.09, rB * 0.76, 0.03, 0.5);
  stem(g, rB, 0.09, topB - 0.02, 0.03, olive, -0.2);
  const yC = rA * 0.76 * 2 - 0.02 + rC * 0.76;
  const topC = pumpkin(g, rC, C, darken(C, 0.08), -0.045, yC, 0.0, 0.9);
  stem(g, rC, -0.045, topC - 0.015, 0.0, olive, 0.25);
  // the vine: from the pale pumpkin's stem, round the front and along the table, with leaves
  tube(g, [[0.09, topB + 0.025, 0.03], [0.135, topB + 0.015, 0.06], [0.15, 0.06, 0.09], [0.115, 0.02, 0.11], [0.07, 0.012, 0.115], [0.03, 0.016, 0.105]], 0.006, olive, 10);
  leaf(g, 0.09, 0.065, '#8A8F4B', 0.02, 0.012, 0.1, 1.45, 0.4);
  leaf(g, 0.08, 0.055, '#6D7A44', 0.1, 0.012, 0.12, 1.45, -0.5);
  leaf(g, 0.065, 0.05, '#A19B4F', 0.15, 0.012, 0.06, 1.4, -1.1);
  return { group: fit(g, ctx.kind) };
};

const JACK: Record<string, [string, string]> = {
  orange: ['#D17F3B', '#C26A34'],
  cream: ['#E4D2AE', '#D4BF96'],
};

const jackOLantern: ProcBuilder = (ctx) => {
  const g = part('jackOLantern');
  const pal = JACK[ctx.look ?? 'orange'] ?? (JACK.orange as [string, string]);
  const r = 0.1;
  const y = r * 0.76;
  const body = part('body', g);
  body.rotation.y = 0.5;
  const crown = pumpkin(body, r, pal[0], pal[1], 0, y, 0, Math.PI / 8);
  stem(body, r, 0, crown - 0.02, 0, '#6D7A44', 0.12);
  const lit = glow('#FFB347');
  const zf = 0.085;
  // eyes and nose: triangles with their points up
  for (const sx of [-1, 1]) {
    const m = cone(body, 0.024, 0.03, lit, sx * 0.034, y + 0.025, zf, 3);
    m.rotation.x = -Math.PI / 2;
  }
  cone(body, 0.012, 0.03, lit, 0, y - 0.006, zf + 0.004, 3).rotation.x = -Math.PI / 2;
  // a wide grin: a curve of lit blocks with two teeth left standing
  for (let i = 0; i < 9; i++) {
    const x = -0.056 + i * 0.014;
    const k = x / 0.056;
    const m = box(body, 0.016, 0.018, 0.03, lit, x, y - 0.04 + k * k * 0.024, zf - Math.abs(k) * 0.012);
    m.rotation.z = -k * 0.45;
  }
  box(body, 0.012, 0.014, 0.034, pal[0], -0.014, y - 0.024, zf - 0.003);
  box(body, 0.012, 0.014, 0.034, pal[0], 0.018, y - 0.026, zf - 0.003);
  // a curling tendril and two fallen leaves
  tube(body, [[0.008, crown, 0], [0.04, crown + 0.03, 0.01], [0.06, crown + 0.012, 0.0], [0.05, crown - 0.008, -0.01]], 0.0035, '#6D7A44', 8);
  leaf(g, 0.07, 0.05, '#B5552F', 0.075, 0.006, 0.07, 1.5, 0.6);
  leaf(g, 0.06, 0.045, '#D9A441', 0.03, 0.006, 0.09, 1.5, -0.2);
  return { group: fit(g, ctx.kind) };
};

const LEAVES: Record<string, string[]> = {
  harvest: ['#B5552F', '#D9A441', '#C98B3A', '#8A8F4B'],
  meadow: ['#7E9C7A', '#A9BC8B', '#D9C28A', '#C98B3A'],
};

const leafGarland: ProcBuilder = (ctx) => {
  const g = part('leafGarland');
  const cols = LEAVES[ctx.look ?? 'harvest'] ?? (LEAVES.harvest as string[]);
  const x0 = -0.55;
  const x1 = 0.55;
  const hy = 0.4;
  const line = sagLine(x0, hy, x1, hy, 0.17);
  wallHook(g, x0, hy);
  wallHook(g, x1, hy);
  tube(g, line.points, 0.0065, '#6B4A35', 30);
  const N = 36;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N;
    const [px, py, pz] = line.at(t);
    const c = pick(cols, i + (i > 12 ? 1 : 0));
    const z = pz + 0.004 + (i % 3) * 0.009;
    if (i % 2 === 0) {
      flatLeaf(g, 0.105 + (i % 4) * 0.015, 0.062, c, px, py, z, Math.PI + Math.sin(i * 1.7) * 0.75, 0.2, 6);
    } else {
      flatLeaf(g, 0.075 + (i % 3) * 0.012, 0.046, c, px, py, z, (i % 4 < 2 ? 1 : -1) * (0.55 + (i % 3) * 0.25), -0.2, 6);
    }
  }
  // three little pumpkins on threads
  for (const t of [0.24, 0.5, 0.76]) {
    const [px, py, pz] = line.at(t);
    const len = t === 0.5 ? 0.1 : 0.085;
    cyl(g, 0.0025, 0.0025, len, '#6B4A35', px, py - len / 2, pz, 5);
    ellipsoid(g, 0.026, 0.021, 0.026, '#D17F3B', px, py - len - 0.016, pz + 0.004, 8);
    cone(g, 0.005, 0.014, '#6D7A44', px, py - len + 0.008, pz + 0.004, 5);
  }
  return { group: fit(g, 'wall') };
};

const BLOSSOMS: Record<string, [string, string, string]> = {
  pink: ['#F2C4CB', '#F7E1E1', '#E5A0B0'],
  white: ['#F6EFE6', '#FBF7F1', '#E8DCD0'],
  peach: ['#F4C9A8', '#F9E0C9', '#E8A98A'],
};

const blossomJar: ProcBuilder = (ctx) => {
  const g = part('blossomJar');
  const pal = BLOSSOMS[ctx.look ?? 'pink'] ?? (BLOSSOMS.pink as [string, string, string]);
  const glass = '#DCEEF4';
  // the jar (a thin glass shell, outside then inside), the water in it
  lathe(
    g,
    [
      [0.001, 0], [0.045, 0], [0.054, 0.012], [0.058, 0.05], [0.052, 0.098], [0.041, 0.118], [0.043, 0.14],
      [0.036, 0.14], [0.035, 0.12], [0.046, 0.098], [0.052, 0.05], [0.049, 0.014], [0.04, 0.008], [0.001, 0.008],
    ],
    glass,
    0,
    0,
    0,
    18,
  );
  cyl(g, 0.036, 0.036, 0.004, '#B9DCE6', 0, 0.106, 0, 14);
  band(g, 0.043, 0.0045, '#C8AC7A', 0, 0.126, 0, Math.PI / 2);
  // twigs
  const twig = '#5E4332';
  const branches: [number, number, number][][] = [
    [[0, 0.03, 0], [0.012, 0.19, 0.01], [0.055, 0.31, 0.0], [0.11, 0.4, -0.01]],
    [[0, 0.03, 0], [-0.03, 0.18, -0.01], [-0.075, 0.28, 0.01], [-0.115, 0.36, 0.02]],
    [[0, 0.03, 0], [0.0, 0.2, 0.03], [0.02, 0.33, 0.06], [0.0, 0.43, 0.075]],
    [[0, 0.03, 0], [0.012, 0.18, -0.03], [-0.01, 0.3, -0.07], [0.04, 0.37, -0.09]],
  ];
  let k = 0;
  for (const b of branches) {
    tube(g, b, 0.0065, twig, 7, );
    // blossoms along the upper half, and a side twig with its own
    for (let i = 1; i <= 3; i++) {
      const p = b[i] as [number, number, number];
      const q = b[i - 1] as [number, number, number];
      for (const t of i === 3 ? [0.4, 1] : [0.6]) {
        const x = q[0] + (p[0] - q[0]) * t;
        const y = q[1] + (p[1] - q[1]) * t;
        const z = q[2] + (p[2] - q[2]) * t;
        if (y < 0.2) continue;
        ellipsoid(g, 0.019, 0.016, 0.019, pick(pal, k++), x, y + 0.006, z, 6);
        ellipsoid(g, 0.014, 0.013, 0.014, pick(pal, k++), x + 0.012, y - 0.008, z + 0.01, 6);
      }
    }
    const e = b[3] as [number, number, number];
    const m = b[2] as [number, number, number];
    const sx = (e[0] - m[0]) * 0.9 + (k % 2 ? 0.05 : -0.05);
    tube(g, [[m[0], m[1], m[2]], [m[0] + sx * 0.5, m[1] + 0.04, m[2] + 0.01], [m[0] + sx, m[1] + 0.065, m[2] + 0.02]], 0.004, twig, 5);
    ellipsoid(g, 0.018, 0.015, 0.018, pick(pal, k++), m[0] + sx, m[1] + 0.07, m[2] + 0.02, 6);
    ellipsoid(g, 0.014, 0.012, 0.014, pick(pal, k++), m[0] + sx * 0.5, m[1] + 0.045, m[2] + 0.02, 6);
    ellipsoid(g, 0.013, 0.012, 0.013, '#E9A8B6', e[0], e[1] + 0.015, e[2], 6);
  }
  // fallen petals
  ellipsoid(g, 0.012, 0.003, 0.008, pal[0], 0.075, 0.003, 0.06, 6);
  ellipsoid(g, 0.011, 0.003, 0.007, pal[2], 0.095, 0.003, 0.03, 6).rotation.y = 0.8;
  ellipsoid(g, 0.011, 0.003, 0.007, pal[1], -0.07, 0.003, 0.08, 6).rotation.y = -0.5;
  return { group: fit(g, ctx.kind) };
};

const LANTERNS: Record<string, [string, string, string, string]> = {
  coral: ['#FF9C7C', '#C4DDA8', '#C9604A', '#7E9C7A'],
  honey: ['#FFC27A', '#F6E6C4', '#C98B3A', '#B5A17A'],
};

const lanternString: ProcBuilder = (ctx) => {
  const g = part('lanternString');
  const pal = LANTERNS[ctx.look ?? 'coral'] ?? (LANTERNS.coral as [string, string, string, string]);
  const lit = [glow(pal[0]), glow(pal[1])];
  const x0 = -0.55;
  const x1 = 0.55;
  const hy = 0.42;
  const line = sagLine(x0, hy, x1, hy, 0.15);
  wallHook(g, x0, hy);
  wallHook(g, x1, hy);
  tube(g, line.points, 0.0045, '#4A3A30', 28);
  const n = 7;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const [px, py, pz] = line.at(t);
    const drop = i % 2 ? 0.045 : 0.07;
    const cy = py - drop - 0.055;
    const rib = i % 2 ? pal[3] : pal[2];
    cyl(g, 0.0022, 0.0022, drop + 0.01, '#4A3A30', px, py - drop / 2 - 0.005, pz, 5);
    // the lantern: glowing paper body, ribs, a cap and a base with a tassel
    ellipsoid(g, 0.05, 0.06, 0.05, pick(lit, i), px, cy, pz, 10);
    for (const dy of [-0.026, 0.026]) cyl(g, 0.0475, 0.0475, 0.006, rib, px, cy + dy, pz, 12);
    cyl(g, 0.016, 0.022, 0.012, rib, px, cy + 0.062, pz, 8);
    cyl(g, 0.022, 0.016, 0.012, rib, px, cy - 0.062, pz, 8);
    cyl(g, 0.0025, 0.0025, 0.03, rib, px, cy - 0.083, pz, 4);
    ball(g, 0.008, rib, px, cy - 0.1, pz, 6);
  }
  return { group: fit(g, 'wall') };
};

const HEARTS: Record<string, string[]> = {
  blush: ['#D9826F', '#E7B2A8', '#EADFCB', '#D1A64A'],
  earth: ['#C97A5D', '#A35C42', '#D1A64A', '#8FA68A'],
};

function heart(p: Group, s: number, color: string, x: number, y: number, z: number, tilt: number): void {
  const h = part('heart', p);
  h.position.set(x, y, z);
  h.rotation.z = tilt;
  const d = box(h, s, s, 0.012, color, 0, 0, 0);
  d.rotation.z = Math.PI / 4;
  for (const sx of [-1, 1]) disc(h, s / 2, 0.012, color, sx * s * 0.354, s * 0.354, 0, 12);
  bead(h, 0.006, '#F6EFE0', 0, s * 0.18, 0.009);
}

/** A garland of felt hearts on short threads from a cord sagging between two wall hooks */
const heartGarland: ProcBuilder = (ctx) => {
  const g = part('heartGarland');
  const cols = HEARTS[ctx.look ?? 'blush'] ?? (HEARTS.blush as string[]);
  const x0 = -0.48;
  const x1 = 0.48;
  const hy = 0.3;
  const line = sagLine(x0, hy, x1, hy, 0.1);
  wallHook(g, x0, hy);
  wallHook(g, x1, hy);
  tube(g, line.points, 0.0045, '#A8805A', 24);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const [px, py, pz] = line.at(t);
    const s = 0.055 + (i % 3) * 0.008;
    const len = i % 2 ? 0.045 : 0.075;
    cyl(g, 0.0022, 0.0022, len, '#A8805A', px, py - len / 2, pz, 5);
    // the heart hangs by its notch: the notch is 0.707 s above the centre
    heart(g, s, pick(cols, i), px, py - len - s * 0.707, pz, (i % 2 ? -1 : 1) * 0.08);
  }
  return { group: fit(g, 'wall') };
};

export const SEASON_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  xmasTree,
  snowman,
  wreath,
  stockings,
  pumpkinStack,
  jackOLantern,
  leafGarland,
  blossomJar,
  lanternString,
  heartGarland,
};

