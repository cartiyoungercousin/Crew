import { cells } from './cardFieldRare';
import { TAU, clamp01, fbm, hash, noise, smooth, type Make } from './cardPattern';

const fans: Make = () => ({
  calm: 0.42,
  shape: (x, y, o) => {
    const R = 62;
    // rows of overlapping circles, the lower ones on top: the fan this point belongs to
    const rowH = R * 0.5;
    let found = false;
    for (let j = 3; j >= -1 && !found; j--) {
      const row = Math.floor(y / rowH) + j;
      const cy = row * rowH + rowH;
      const shift = row & 1 ? R : 0;
      const col = Math.round((x - shift) / (R * 2));
      const cx = col * R * 2 + shift;
      const r = Math.hypot(x - cx, y - cy);
      if (r > R || y > cy) continue;
      found = true;
      const rim = R - r;
      const inner = Math.abs(r - R * 0.72);
      const core = Math.abs(r - R * 0.42);
      const a = Math.atan2(y - cy, x - cx);
      const rib = Math.abs((((a / Math.PI) * -9 + 9) % 1) - 0.5) * ((r * Math.PI) / 9);
      const lines = Math.max(
        smooth(3, 1.8, rim),
        smooth(1.5, 0.8, inner) * 0.9,
        smooth(1.3, 0.7, core) * 0.8,
        r > R * 0.42 && r < R * 0.72 ? smooth(1.2, 0.6, rib) * 0.75 : 0,
      );
      o.i = lines;
      o.f = lines;
      // enamel stands a little hollow between its gold
      o.h = lines * 2.4 + (r / R) * 3.2;
      o.t = r < R * 0.42 ? 0.12 : r < R * 0.72 ? -0.12 : 0.02;
    }
  },
});

const verdigris: Make = () => ({
  calm: 0.36,
  shape: (x, y, o) => {
    const c = cells(x / 64 + 0.2, y / 64, 0.8, 61);
    const gap = (c.next - c.near) * 64;
    const worn = fbm(x / 150 + 6, y / 150 + 2);
    const grain = fbm(x / 17, y / 17);
    // copper shows along the ridges, more in some places than in others
    const ridge = smooth(15 * worn + 1, 2 * worn, gap + (grain - 0.5) * 12);
    o.i = ridge * 0.92;
    o.f = ridge * 0.8;
    o.h = c.near * c.near * 40 - ridge * 0.6 + grain * 2.4;
    const runs = noise(x / 13, y / 210);
    o.t = (grain - 0.5) * 0.3 + (runs - 0.5) * 0.14 + (c.id - 0.5) * 0.12;
  },
});

const weave: Make = () => ({
  calm: 0.24,
  even: true,
  shape: (x, y, o) => {
    const S = 34;
    const u = (x + y) / (S * Math.SQRT2);
    const v = (x - y) / (S * Math.SQRT2) + 400;
    const step = Math.floor(u);
    // each bar is four long and one wide; they turn by a quarter from one to the next
    const cu = u - step;
    const vv = v + step;
    const m = ((vv % 4) + 4) % 4;
    const along = m < 2;
    const cv = v - Math.floor(v);
    const inset = Math.min(cu, 1 - cu, cv, 1 - cv) * S;
    const long = along ? cu : cv;
    const bar = smooth(2.2, 3.4, along ? Math.min(cu, 1 - cu) * S : Math.min(cv, 1 - cv) * S);
    const fine = Math.abs(((long * 3) % 1) - 0.5) * (S / 3);
    o.i = bar * smooth(1.4, 2.4, fine) * (along ? 0.96 : 0.0);
    o.h = bar * 2.2 + (along ? 0.6 : 0);
    o.a = along ? 0.1 : -0.16;
    if (!along) o.t = 0.05 + smooth(2.4, 1.2, fine) * 0.12;
    if (inset < 1.2) o.h -= 1;
  },
});

const ember: Make = () => ({
  calm: 0.34,
  shape: (x, y, o) => {
    const f = fbm(x / 330 + 11, y / 330 + 4) * 13 + noise(x / 60, y / 60) * 0.5;
    const n = Math.floor(f);
    const c = f - n;
    const crack = smooth(0.8, 0.94, c) * smooth(1, 0.97, c);
    const heat = smooth(0.34, 0.72, fbm(x / 190 + 30, y / 190 + 12));
    o.h = n * 3.2 + smooth(0.8, 1, c) * 3.2 + noise(x / 5, y / 5) * 1.1;
    o.t = (hash(n, 5) - 0.5) * 0.1 + (noise(x / 3, y / 3) - 0.5) * 0.12;
    // the glow spreads from the crack over the plate beside it
    const halo = smooth(0.35, 0.94, c) * 0.34 + smooth(0.12, 0, c) * 0.26;
    o.i = clamp01(crack * (0.35 + heat) + halo * heat * 0.7);
    o.f = crack * (0.25 + heat * 0.75);
  },
});

// Porcelain, beside Flat white: glazed tiles painted in cobalt, eight strokes to a flower, laid
// edge to edge.
const tiles: Make = () => ({
  calm: 0.26,
  even: true,
  shape: (x, y, o) => {
    const T = 134;
    const cx = Math.floor(x / T);
    const cy = Math.floor(y / T);
    let u = Math.abs(x / T - cx - 0.5) * 2;
    let v = Math.abs(y / T - cy - 0.5) * 2;
    const wall = Math.min(1 - u, 1 - v) * T * 0.5;
    if (v > u) [u, v] = [v, u]; // folded along the diagonal: a tile is one eighth, turned
    const r = Math.hypot(u, v);
    const a = Math.atan2(v, u); // 0 on the axis, PI / 4 on the diagonal
    const px = 2 / T;
    const ink = (d: number, wide = 1.7): number => smooth(wide * px, wide * px * 0.45, Math.abs(d));
    const petal = 0.2 + 0.36 * Math.pow(Math.cos(a * 4) * 0.5 + 0.5, 0.7);
    const leaf = 0.26 + 0.34 * Math.pow(Math.sin(a * 2), 3);
    const corner = Math.hypot(1 - u, 1 - v);
    let paint = Math.max(
      ink(r - petal, 2),
      r < petal - 0.05 ? smooth(0.05, 0.2, r) * 0.5 : 0,
      ink(r - leaf - 0.1, 1.5),
      ink(r - 0.09, 3),
      ink(corner - 0.34, 2.4),
      corner < 0.3 ? 0.62 : 0,
      ink(corner - 0.44, 1.2),
      ink(Math.max(u, v) - 0.93, 1.3) * 0.8,
      r > 0.62 && r < 0.86 && a < 0.2 ? smooth(0.16, 0.06, Math.abs(r - 0.74) + a * 0.5) : 0,
    );
    if (corner < 0.14) paint = 0;
    // brushwork: the colour pools at one side of a stroke
    paint *= 0.78 + 0.34 * noise(x / 9, y / 9);
    o.i = clamp01(paint) * 0.92;
    o.h = smooth(0, 5, wall) * 2.4 + fbm(x / 60, y / 60) * 1.6;
    o.a = (hash(cx, cy) - 0.5) * 0.09;
    o.b = (hash(cy + 50, cx) - 0.5) * 0.09;
    if (wall < 1.5) {
      o.i = 0;
      o.t = -0.22;
    }
  },
});

const mokume: Make = () => ({
  calm: 0.46,
  shape: (x, y, o) => {
    let z = fbm(x / 260 + 20, y / 150) * 11 + noise(x / 70, y / 52) * 0.8;
    // where it was drilled the layers show as rings
    const cx = Math.floor(x / 190);
    const cy = Math.floor(y / 170);
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const px = (cx + i + 0.5 + (hash(cx + i + 7, cy + j) - 0.5) * 0.7) * 190;
        const py = (cy + j + 0.5 + (hash(cy + j, cx + i + 70) - 0.5) * 0.7) * 170;
        const d = Math.hypot((x - px) * 0.72, y - py);
        z += Math.exp(-(d * d) / 1500) * 4.4 * (hash(cx + i, cy + j + 9) > 0.35 ? 1 : -1);
      }
    const n = Math.floor(z * 1.5);
    const c = z * 1.5 - n;
    o.c = ((n % 4) + 4) % 4;
    const edge = Math.min(c, 1 - c);
    o.h = (o.c === 3 ? 0 : 1.6) * smooth(0, 0.12, edge) + noise(x / 2, y / 50) * 0.3;
    o.t = smooth(0.09, 0.02, edge) * -0.3 + (noise(x / 3, y / 40) - 0.5) * 0.08;
    o.f = o.c === 3 ? 0 : 0.4;
  },
});

// Amber, beside Cortado: resin with the light inside it, bubbles, and a coffee leaf that fell in.
const amber: Make = (W, H, layout, side) => {
  const at =
    side === 'back'
      ? { x: W * (layout === 'wide' ? 0.74 : 0.5), y: H * (layout === 'wide' ? 0.5 : 0.74) }
      : layout === 'wide'
        ? { x: W * 0.62, y: H * 0.42 }
        : { x: W * 0.62, y: H * 0.4 };
  const R = Math.min(W, H) * 0.5;
  return {
    calm: 0.5,
    shape: (x, y, o) => {
      const flow = fbm(x / 210 + fbm(x / 160, y / 160) * 1.6, y / 90);
      o.t = (flow - 0.5) * 0.34;
      o.h = flow * 12;
      o.s = 0.9;
      // the leaf: a midrib, ribs that arch towards the tip, a waved edge
      const ca = Math.cos(-0.62);
      const sa = Math.sin(-0.62);
      const dx = (x - at.x) / R;
      const dy = (y - at.y) / R;
      const u = dx * ca - dy * sa;
      const v = dx * sa + dy * ca;
      const t = (u + 1) / 2;
      if (t > 0 && t < 1) {
        const half =
          0.36 *
          Math.pow(Math.sin(Math.PI * Math.pow(t, 0.85)), 0.8) *
          (1 + 0.05 * Math.sin(t * 58));
        const a = Math.abs(v);
        const inside = smooth(half, half - 0.02, a);
        if (inside > 0) {
          const rib = Math.abs(((((t * 9 - a * 2.1) % 1) + 1) % 1) - 0.5);
          const veins = Math.max(
            smooth(0.014, 0.006, a),
            smooth(0.46, 0.5, rib) * 0.8,
            smooth(half - 0.018, half - 0.006, a),
          );
          o.i = inside * (0.4 + veins * 0.42);
          o.h += inside * (3 - veins * 2.4);
          o.s *= 1 - inside * 0.5;
        }
      }
      // bubbles, each with its own point of light
      const c = cells(x / 88, y / 88, 0.9, 140);
      const size = 0.035 + 0.1 * c.id * c.id;
      if (c.id > 0.42 && c.near < size) {
        const m = c.near / size;
        o.t += m > 0.72 ? -0.24 : 0.16 * (1 - m);
        o.h += Math.sqrt(1 - m * m) * size * 60;
      }
    },
  };
};

// Walnut, beside Pour-over
const blocks: Make = () => ({
  calm: 0.5,
  shape: (x, y, o) => {
    // a field of cubes: hexagons, each split into three diamonds
    const S = 46;
    const w = S * Math.sqrt(3);
    const row = Math.floor(y / (S * 1.5));
    let best = 1e9;
    let hx = 0;
    let hy = 0;
    for (let j = 0; j <= 1; j++) {
      const cy = (row + j) * S * 1.5;
      const shift = (row + j) & 1 ? w / 2 : 0;
      const cx = Math.round((x - shift) / w) * w + shift;
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < best) {
        best = d;
        hx = cx;
        hy = cy;
      }
    }
    const dx = x - hx;
    const dy = y - hy;
    const a = (Math.atan2(dy, dx) / TAU + 1 + 1 / 12) % 1; // 0 at the lower right edge's start
    const face = Math.floor(((a + 1 / 6) % 1) * 3) % 3;
    const id = hash(Math.round(hx / 7), Math.round(hy / 7) + face * 40);
    o.c = face;
    // the grain runs its own way in every face
    const g = [0.52, Math.PI / 2, -0.52][face]!;
    const gu = x * Math.cos(g) + y * Math.sin(g);
    const gv = -x * Math.sin(g) + y * Math.cos(g);
    const grain = noise(gu / 70 + id * 90, gv / 2.6 + noise(gu / 90, gv / 30 + id * 30) * 5);
    o.t = (grain - 0.5) * 0.3 + (id - 0.5) * 0.14;
    o.h = grain * 0.7;
    // distances to the hexagon's sides and to the three spokes
    let edge = 1e9;
    for (let i = 0; i < 6; i++) {
      const n = (i * Math.PI) / 3;
      edge = Math.min(edge, S * 0.866 - (dx * Math.cos(n) + dy * Math.sin(n)));
    }
    for (let i = 0; i < 3; i++) {
      const n = Math.PI / 6 + (i * TAU) / 3;
      const along = dx * Math.cos(n) + dy * Math.sin(n);
      if (along > -1) edge = Math.min(edge, Math.abs(-dx * Math.sin(n) + dy * Math.cos(n)));
    }
    if (edge < 1.5) {
      o.i = smooth(1.5, 0.7, edge) * 0.85;
      o.f = o.i;
      o.h += o.i * 1.2;
    }
  },
});

export const SPECIAL: readonly Make[] = [
  fans,
  ember,
  weave,
  amber,
  tiles,
  mokume,
  blocks,
  verdigris,
];
