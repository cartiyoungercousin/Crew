import {
  PAL,
  ball,
  cyl,
  ellipsoid,
  glow,
  lathe,
  mix,
  moving,
  part,
  ring,
  soft,
  tones,
  tube,
  type ProcBuilder,
} from './kit';
import { lantern, lit, polyTube, zcyl } from './lightingKit';

const IRON = '#4E4036';

const brassSconce: ProcBuilder = (ctx) => {
  const g = part('brassSconce');
  const c = tones(ctx, { main: '#EADFCB', dark: '#CDBFA5', light: '#F6EFE0' });
  const sz = 0.16;
  soft(g, 0.1, 0.3, 0.02, 0.009, PAL.brass, 0, 0.15, 0.01);
  zcyl(g, 0.026, 0.026, 0.02, '#9C7A2E', 0, 0.1, 0.025, 12);
  ball(g, 0.02, PAL.brass, 0, 0.012, 0.02, 8);
  tube(g, [[0, 0.1, 0.025], [0, 0.072, 0.09], [0, 0.092, sz]], 0.0095, PAL.brass, 14);
  cyl(g, 0.02, 0.026, 0.1, PAL.brass, 0, 0.14, sz, 10);
  const h = 0.17;
  const y = 0.18 + h / 2;
  cyl(g, 0.068, 0.098, h, glow(lit(c.main, 0.5)), 0, y, sz, 20);
  ring(g, 0.098, 0.007, c.dark, 0, y - h / 2 + 0.002, sz);
  ring(g, 0.068, 0.007, c.dark, 0, y + h / 2 - 0.002, sz);
  cyl(g, 0.05, 0.05, 0.006, glow('#FFE3A8'), 0, y + h / 2 + 0.002, sz, 14);
  return { group: g };
};

const swingArmLamp: ProcBuilder = (ctx) => {
  const g = part('swingArmLamp');
  const m = tones(ctx, { main: '#9A7B4A', dark: '#6B5030', light: '#B8985F' });
  soft(g, 0.07, 0.36, 0.02, 0.009, m.dark, -0.22, 0.18, 0.01);
  zcyl(g, 0.03, 0.03, 0.03, m.main, -0.22, 0.27, 0.035, 12);
  const E: [number, number, number] = [-0.03, 0.5, 0.11];
  const H: [number, number, number] = [0.17, 0.4, 0.15];
  tube(g, [[-0.22, 0.27, 0.04], E], 0.0085, m.main, 2);
  tube(g, [[-0.22, 0.235, 0.04], [E[0] - 0.005, E[1] - 0.035, E[2]]], 0.006, m.dark, 2);
  ball(g, 0.019, m.dark, E[0], E[1], E[2], 10);
  tube(g, [E, H], 0.0085, m.main, 2);
  const head = part('head', g);
  head.position.set(H[0], H[1], H[2]);
  head.rotation.x = -0.6;
  ball(head, 0.024, m.dark, 0, 0, 0, 10);
  cyl(head, 0.03, 0.085, 0.11, m.main, 0, -0.07, 0, 18);
  ring(head, 0.085, 0.007, m.dark, 0, -0.123, 0);
  cyl(head, 0.081, 0.081, 0.008, glow('#FFD58C'), 0, -0.126, 0, 18);
  ball(head, 0.034, glow('#FFE3A8'), 0, -0.14, 0, 10);
  return { group: g };
};

// A pendant lamp on a wall bracket
const pendantArmLamp: ProcBuilder = (ctx) => {
  const g = part('pendantArmLamp');
  const glass = ctx.look === 'amber' ? '#E49A45' : ctx.look === 'sage' ? '#9CC59E' : '#F2CE8C';
  soft(g, 0.08, 0.3, 0.02, 0.009, IRON, -0.3, 0.65, 0.01);
  tube(g, [[-0.3, 0.74, 0.02], [-0.3, 0.768, 0.1], [-0.24, 0.785, 0.16], [-0.12, 0.785, 0.16], [0.1, 0.78, 0.16]], 0.0095, IRON, 24);
  tube(g, [[-0.3, 0.56, 0.02], [-0.2, 0.765, 0.15]], 0.007, IRON, 2);
  ball(g, 0.016, PAL.brass, 0.1, 0.78, 0.16, 8);
  const x = 0.1;
  const z = 0.16;
  tube(g, [[x, 0.78, z], [x, 0.2, z]], 0.0042, IRON, 2);
  cyl(g, 0.03, 0.04, 0.045, PAL.brass, x, 0.19, z, 12);
  lathe(g, [[0.13, 0], [0.128, 0.02], [0.115, 0.06], [0.085, 0.1], [0.05, 0.13], [0.034, 0.16]], glow(glass), x, 0, z, 22);
  cyl(g, 0.129, 0.129, 0.006, glow('#FFE7B0'), x, 0.003, z, 22);
  ring(g, 0.129, 0.0065, PAL.brass, x, 0.005, z);
  return { group: g };
};

const stringLightSwag: ProcBuilder = (ctx) => {
  const g = part('stringLightSwag');
  const bulb = ctx.look === 'amber' ? '#FFBE6A' : ctx.look === 'rose' ? '#FFB7A3' : '#FFD27E';
  const half = 0.58;
  const top = 0.36;
  const sag = 0.29;
  const z = 0.03;
  const yAt = (x: number): number => top - sag * (1 - (x / half) ** 2);
  for (const s of [-1, 1]) {
    zcyl(g, 0.02, 0.02, 0.012, PAL.brass, s * half, top, 0.006, 12);
    ball(g, 0.012, PAL.brass, s * half, top, 0.022, 8);
  }
  const cord: [number, number, number][] = [];
  for (let i = 0; i <= 16; i++) {
    const x = -half + (i / 16) * 2 * half;
    cord.push([x, yAt(x), z]);
  }
  tube(g, cord, 0.0033, '#3A2E28', 48);
  const xs = Array.from({ length: 10 }, (_, i) => (i - 4.5) * 0.117);
  const bulbs = xs.map((x, i) => {
    const y = yAt(x);
    cyl(g, 0.008, 0.01, 0.022, '#3A2E28', x, y - 0.01, z, 8);
    const holder = moving(part('bulb', g));
    holder.position.set(x, y - 0.039, z);
    ball(holder, 0.025, glow(bulb), 0, 0, 0, 10);
    return { holder, phase: i * 1.7 + (i % 3) };
  });
  return {
    group: g,
    animate: (t, motion) => {
      const k = motion === 'still' ? 0 : motion === 'lean' ? 0.6 : 1;
      for (const b of bulbs) {
        const s = 1 + (Math.sin(t * 1.3 + b.phase) * 0.5 + Math.sin(t * 2.1 + b.phase * 2.3) * 0.5) * 0.09 * k;
        b.holder.scale.setScalar(s);
      }
    },
  };
};

type Pt = readonly [number, number];

/** Glyph outlines for the neon sign (no letters): centred on (0, 0) in a box about 0.4 wide */
function glyph(kind: string): { pts: Pt[]; closed: boolean; smooth: boolean }[] {
  const out: { pts: Pt[]; closed: boolean; smooth: boolean }[] = [];
  if (kind === 'bolt') {
    out.push({
      pts: [[0.08, 0.2], [-0.1, -0.02], [-0.01, -0.02], [-0.08, -0.2], [0.1, 0.03], [0.01, 0.03]],
      closed: true,
      smooth: false,
    });
  } else if (kind === 'star') {
    const pts: Pt[] = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 0.21 : 0.09;
      pts.push([Math.cos(a) * r, Math.sin(a) * r + 0.012]);
    }
    out.push({ pts, closed: true, smooth: false });
  } else if (kind === 'moon') {
    const pts: Pt[] = [];
    const a0 = (51 * Math.PI) / 180;
    for (let i = 0; i <= 18; i++) {
      const a = a0 + (i / 18) * (Math.PI * 2 - 2 * a0);
      pts.push([Math.cos(a) * 0.2 - 0.03, Math.sin(a) * 0.2]);
    }
    for (let i = 1; i <= 12; i++) {
      const a = (283 * Math.PI) / 180 - (i / 12) * ((283 - 77) * Math.PI) / 180;
      pts.push([0.09 + Math.cos(a) * 0.16 - 0.03, Math.sin(a) * 0.16]);
    }
    out.push({ pts, closed: false, smooth: false });
  } else if (kind === 'cup') {
    out.push({ pts: [[-0.13, 0.03], [0.07, 0.03], [0.05, -0.1], [-0.11, -0.1]], closed: true, smooth: false });
    const handle: Pt[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI / 2 - (i / 8) * Math.PI;
      handle.push([0.065 + Math.cos(a) * 0.065, -0.035 + Math.sin(a) * 0.055]);
    }
    out.push({ pts: handle, closed: false, smooth: false });
    out.push({ pts: [[-0.19, -0.14], [0.15, -0.14]], closed: false, smooth: false });
    out.push({ pts: [[-0.08, 0.07], [-0.055, 0.115], [-0.08, 0.16], [-0.055, 0.205]], closed: false, smooth: true });
    out.push({ pts: [[0.0, 0.07], [0.025, 0.115], [0.0, 0.16], [0.025, 0.205]], closed: false, smooth: true });
  } else {
    const pts: Pt[] = [];
    for (let i = 0; i < 36; i++) {
      const t = (i / 36) * Math.PI * 2;
      const x = 16 * Math.sin(t) ** 3;
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push([(x / 17) * 0.2, (y / 17) * 0.2 + 0.02]);
    }
    out.push({ pts, closed: true, smooth: true });
  }
  return out;
}

const NEON: Record<string, string> = {
  heart: '#FF6F8E',
  bolt: '#FFC03D',
  cup: '#FFA24D',
  star: '#FFE27A',
  moon: '#9ED8FF',
};

const neonSign: ProcBuilder = (ctx) => {
  const g = part('neonSign');
  const kind = ctx.look && NEON[ctx.look] ? ctx.look : 'heart';
  const color = glow(NEON[kind] as string);
  const cy = 0.26;
  // the acrylic plate, four standoffs with brass caps
  soft(g, 0.52, 0.52, 0.012, 0.006, '#D8E6EA', 0, cy, 0.046);
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      zcyl(g, 0.011, 0.011, 0.04, PAL.brass, sx * 0.22, cy + sy * 0.22, 0.02, 10);
      ball(g, 0.015, PAL.brass, sx * 0.22, cy + sy * 0.22, 0.052, 8);
    }
  // the tube, with a few small dark clips that hold it to the plate
  const z = 0.061;
  for (const line of glyph(kind)) {
    const pts = line.pts.map(([x, y]) => [x, y + cy] as const);
    if (line.smooth) {
      const path = line.closed ? [...pts, pts[0] as Pt] : pts;
      tube(g, path.map(([x, y]) => [x, y, z] as const), 0.0085, color, path.length * 3);
    } else {
      polyTube(g, pts, z, 0.0085, color, line.closed);
    }
    const step = Math.max(2, Math.floor(pts.length / 4));
    for (let i = 0; i < pts.length; i += step) {
      const p = pts[i] as Pt;
      zcyl(g, 0.0065, 0.0065, 0.012, '#4A3F38', p[0], p[1], 0.0555, 6);
    }
  }
  return { group: g };
};

const candleSconce: ProcBuilder = (ctx) => {
  const g = part('candleSconce');
  const m = tones(ctx, { main: '#C9A24A', dark: '#9C7A2E', light: '#E0C27A' });
  const z = 0.15;
  ellipsoid(g, 0.078, 0.15, 0.012, m.main, 0, 0.15, 0.012, 16);
  ellipsoid(g, 0.052, 0.112, 0.012, m.light, 0, 0.15, 0.017, 14);
  ball(g, 0.014, m.dark, 0, 0.1, 0.03, 8);
  tube(g, [[0, 0.1, 0.03], [0, 0.088, 0.08], [0, 0.098, z - 0.01]], 0.0095, m.main, 12);
  cyl(g, 0.048, 0.032, 0.02, m.main, 0, 0.104, z, 16);
  ring(g, 0.048, 0.005, m.dark, 0, 0.114, z);
  cyl(g, 0.0185, 0.0185, 0.12, '#F2E8D0', 0, 0.173, z, 12);
  ellipsoid(g, 0.007, 0.022, 0.007, '#E4D6B6', 0.0165, 0.215, z, 8);
  cyl(g, 0.0028, 0.0028, 0.014, '#3A2E28', 0, 0.239, z, 6);
  const flame = moving(part('flame', g));
  flame.position.set(0, 0.268, z);
  ellipsoid(flame, 0.016, 0.034, 0.016, glow('#FFAE45'), 0, 0, 0, 10);
  ellipsoid(flame, 0.007, 0.017, 0.007, glow('#FFEBA6'), 0, -0.005, 0.006, 8);
  return {
    group: g,
    animate: (t, motion) => {
      const k = motion === 'still' ? 0 : motion === 'lean' ? 0.5 : 1;
      flame.scale.y = 1 + (Math.sin(t * 5.3) * 0.06 + Math.sin(t * 8.7 + 1.1) * 0.035) * k;
      flame.scale.x = 1 - (Math.sin(t * 5.3) * 0.03) * k;
      flame.rotation.z = Math.sin(t * 2.6) * 0.07 * k;
    },
  };
};

const lanternCluster: ProcBuilder = (ctx) => {
  const g = part('lanternCluster');
  const base = ctx.look === 'rust' ? '#E58A55' : ctx.look === 'sage' ? '#A6C98E' : '#EDB972';
  const barY = 0.76;
  const barZ = 0.18;
  soft(g, 0.1, 0.2, 0.02, 0.009, IRON, 0, 0.7, 0.01);
  tube(g, [[0, 0.76, 0.02], [0, 0.762, 0.1], [0, barY, barZ]], 0.0105, IRON, 8);
  tube(g, [[0, 0.62, 0.02], [0, barY - 0.014, barZ - 0.01]], 0.0075, IRON, 2);
  tube(g, [[-0.3, barY, barZ], [0.3, barY, barZ]], 0.0105, IRON, 2);
  for (const x of [-0.3, 0.3]) ball(g, 0.017, PAL.brass, x, barY, barZ, 8);
  const set: { x: number; rx: number; ry: number; bottom: number; tint: number }[] = [
    { x: -0.27, rx: 0.1, ry: 0.12, bottom: 0.3, tint: 0.0 },
    { x: 0.0, rx: 0.11, ry: 0.13, bottom: 0.1, tint: 0.18 },
    { x: 0.27, rx: 0.088, ry: 0.108, bottom: 0.0, tint: 0.34 },
  ];
  for (const l of set) {
    const colour = mix(base, '#FFD9A0', l.tint * 0.5);
    const top = lantern(g, l.rx, l.ry, colour, mix(colour, '#7A4A2A', 0.4), IRON, l.x, l.bottom + l.ry, barZ, 7);
    ball(g, 0.012, PAL.brass, l.x, barY, barZ, 8);
    tube(g, [[l.x, barY, barZ], [l.x, top, barZ]], 0.0035, IRON, 2);
  }
  return { group: g };
};

export const LIGHTING_WALL_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  brassSconce,
  swingArmLamp,
  pendantArmLamp,
  stringLightSwag,
  neonSign,
  candleSconce,
  lanternCluster,
};
