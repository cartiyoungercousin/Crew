// The paint of the Treehouse Office (a room theme)

import type { WallLook } from '@shared/roomStyle/themes';
import { rgba, shade } from './paintKit';

type Rand = () => number;

export function paintTimber(
  ctx: CanvasRenderingContext2D,
  c: HTMLCanvasElement,
  look: WallLook,
  rand: Rand,
  m: number,
): void {
  const board = 0.21 * m;
  const seam = Math.max(1.4, 0.016 * m);
  ctx.fillStyle = look.accent;
  ctx.fillRect(0, 0, c.width, c.height);
  for (let row = 0, y = c.height - board; y > -board; row++, y -= board) {
    let x = -rand() * 1.6 * m;
    while (x < c.width) {
      const len = (1.1 + rand() * 1.7) * m;
      const k = (rand() - 0.5) * 0.15 + (row % 2 === 0 ? -0.012 : 0.012);
      const top = y + seam * 0.5;
      const h = board - seam;
      const g = ctx.createLinearGradient(0, top, 0, top + h);
      g.addColorStop(0, shade(look.color, k + 0.07));
      g.addColorStop(0.45, shade(look.color, k));
      g.addColorStop(1, shade(look.color, k - 0.06));
      ctx.fillStyle = g;
      ctx.fillRect(x + 1, top, len - 2, h);
      // a lit lip along the top edge, and the shadow the board above throws on this one
      ctx.fillStyle = 'rgba(255,238,200,0.22)';
      ctx.fillRect(x + 1, top, len - 2, Math.max(1, 0.012 * m));
      ctx.fillStyle = 'rgba(60,35,15,0.18)';
      ctx.fillRect(x + 1, top + h - Math.max(1.5, 0.018 * m), len - 2, Math.max(1.5, 0.018 * m));
      // long wavy grain
      const streaks = 6 + Math.floor(rand() * 5);
      for (let i = 0; i < streaks; i++) {
        const gy = top + (0.12 + rand() * 0.76) * h;
        const amp = (0.004 + rand() * 0.012) * m;
        const wave = 0.8 + rand() * 2.2;
        const phase = rand() * 6.28;
        const from = x + rand() * len * 0.3;
        const to = from + (0.3 + rand() * 0.6) * len;
        ctx.strokeStyle = `rgba(105,66,32,${0.07 + rand() * 0.13})`;
        ctx.lineWidth = 0.6 + rand() * 0.9;
        ctx.beginPath();
        for (let px = from; px <= to; px += 6) {
          const py = gy + Math.sin((px / m) * wave * 6.28 + phase) * amp;
          if (px === from) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      // a knot now and then: a dark eye with two rings, and the grain bending round it
      if (rand() < 0.22) {
        const kx = x + (0.15 + rand() * 0.7) * len;
        const ky = top + (0.3 + rand() * 0.4) * h;
        const rx = (0.02 + rand() * 0.022) * m;
        for (const [scale, alpha] of [
          [2.1, 0.07],
          [1.5, 0.12],
          [1, 0.34],
        ] as const) {
          ctx.fillStyle = `rgba(88,52,24,${alpha})`;
          ctx.beginPath();
          ctx.ellipse(kx, ky, rx * scale, rx * scale * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // a nail at each end
      ctx.fillStyle = 'rgba(70,45,25,0.55)';
      for (const nx of [x + 0.05 * m, x + len - 0.05 * m]) {
        ctx.beginPath();
        ctx.arc(nx, top + h * 0.5, Math.max(0.9, 0.0075 * m), 0, Math.PI * 2);
        ctx.fill();
      }
      x += len;
    }
  }
}

function leaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  len: number,
  fill: string,
  vein: string | null,
): void {
  const wid = len * 0.34;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.22, -wid, len * 0.72, -wid * 0.85, len, 0);
  ctx.bezierCurveTo(len * 0.72, wid * 0.85, len * 0.22, wid, 0, 0);
  ctx.fillStyle = fill;
  ctx.fill();
  if (vein) {
    ctx.strokeStyle = vein;
    ctx.lineWidth = Math.max(0.6, len * 0.035);
    ctx.beginPath();
    ctx.moveTo(len * 0.06, 0);
    ctx.lineTo(len * 0.86, 0);
    ctx.stroke();
  }
  ctx.restore();
}

const LEAF_LAYERS = [
  // back to front: darker and larger at the back, lighter and finer in front
  {
    fills: ['#2F5A38', '#366640', '#3D6B3A'],
    vein: '#264A2D',
    size: [0.2, 0.27],
    per: 15,
    reach: 1.15,
  },
  {
    fills: ['#4A8548', '#548F4C', '#5B9650'],
    vein: '#386B38',
    size: [0.16, 0.23],
    per: 17,
    reach: 1.0,
  },
  {
    fills: ['#78AE59', '#86B85E', '#92C163', '#B6CD6E'],
    vein: '#4F8A47',
    size: [0.12, 0.18],
    per: 16,
    reach: 0.9,
  },
] as const;

export function paintCanopy(
  ctx: CanvasRenderingContext2D,
  c: HTMLCanvasElement,
  rand: Rand,
  m: number,
): void {
  const lengthM = c.width / m;
  const ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
  const depthAt = (xm: number): number =>
    0.46 +
    0.13 * Math.sin(xm * 1.25 + ph[0]!) +
    0.07 * Math.sin(xm * 3.1 + ph[1]!) +
    0.04 * Math.sin(xm * 7.3 + ph[2]!);

  // sunlit patches that fall through the leaves onto the boards (static; the room's own light
  // animates the floor)
  const patches = Math.round(lengthM * 0.55);
  for (let i = 0; i < patches; i++) {
    const px = rand() * c.width;
    const py = (0.55 + rand() * 1.1) * m;
    const r = (0.2 + rand() * 0.32) * m;
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, `rgba(255,238,170,${0.12 + rand() * 0.1})`);
    g.addColorStop(1, 'rgba(255,238,170,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // the shade the canopy throws down the wall
  const shadeBand = ctx.createLinearGradient(0, 0, 0, 1.15 * m);
  shadeBand.addColorStop(0, 'rgba(30,52,30,0.42)');
  shadeBand.addColorStop(0.55, 'rgba(36,58,32,0.14)');
  shadeBand.addColorStop(1, 'rgba(36,58,32,0)');
  ctx.fillStyle = shadeBand;
  ctx.fillRect(0, 0, c.width, 1.15 * m);

  for (const layer of LEAF_LAYERS) {
    const n = Math.round(lengthM * layer.per);
    for (let i = 0; i < n; i++) {
      const xm = ((i + rand() * 0.9) / n) * lengthM;
      const d = depthAt(xm) * layer.reach;
      const x = xm * m;
      const y = (-0.07 + rand() * (d + 0.05)) * m;
      const size = (layer.size[0] + rand() * (layer.size[1] - layer.size[0])) * m;
      const angle = Math.PI / 2 + (rand() - 0.5) * 1.7;
      const fill = layer.fills[Math.floor(rand() * layer.fills.length)] ?? layer.fills[0];
      // its faint shadow, down and to the right
      ctx.save();
      ctx.globalAlpha = 0.28;
      leaf(ctx, x + 0.012 * m, y + 0.03 * m, angle, size, '#1D3320', null);
      ctx.restore();
      leaf(ctx, x, y, angle, size, shade(fill, (rand() - 0.5) * 0.06), layer.vein);
    }
  }

  // trailing vines
  const vines = Math.round(lengthM / 1.5);
  for (let i = 0; i < vines; i++) {
    const xm = ((i + 0.15 + rand() * 0.7) / vines) * lengthM;
    const x0 = xm * m;
    const y0 = depthAt(xm) * 0.7 * m;
    const drop = (0.4 + rand() * 0.65) * m;
    const sway = (rand() - 0.5) * 0.16 * m;
    ctx.strokeStyle = '#3F6E3E';
    ctx.lineWidth = Math.max(1, 0.012 * m);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x0 + sway, y0 + drop * 0.55, x0 + sway * 0.6, y0 + drop);
    ctx.stroke();
    const pairs = Math.floor(drop / (0.07 * m));
    for (let j = 1; j <= pairs; j++) {
      const t = j / (pairs + 1);
      const lx = x0 + sway * (2 * t * (1 - t) * 0.55 + t * t * 0.6) + 0;
      const ly = y0 + drop * t;
      const side = j % 2 === 0 ? 1 : -1;
      leaf(
        ctx,
        lx,
        ly,
        Math.PI / 2 + side * (0.7 + rand() * 0.5),
        (0.05 + rand() * 0.025) * m,
        rand() < 0.2 ? '#A6C86A' : '#5D9A4E',
        null,
      );
    }
    // a tiny cream blossom at the tip
    ctx.fillStyle = '#FFF1BC';
    ctx.beginPath();
    ctx.arc(x0 + sway * 0.6, y0 + drop + 0.01 * m, 0.014 * m, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F2C45A';
    ctx.beginPath();
    ctx.arc(x0 + sway * 0.6, y0 + drop + 0.01 * m, 0.006 * m, 0, Math.PI * 2);
    ctx.fill();
  }

  // blossoms among the leaves
  const blossoms = Math.round(lengthM * 2.2);
  for (let i = 0; i < blossoms; i++) {
    const xm = rand() * lengthM;
    const bx = xm * m;
    const by = rand() * depthAt(xm) * 0.95 * m;
    ctx.fillStyle = rgba('#FFF4C6', 0.95);
    ctx.beginPath();
    ctx.arc(bx, by, (0.009 + rand() * 0.006) * m, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F0C25A';
    ctx.beginPath();
    ctx.arc(bx, by, 0.004 * m, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function paintBoardsFloor(
  ctx: CanvasRenderingContext2D,
  size: number,
  color: string,
  accent: string,
  rand: Rand,
  px: number,
): void {
  const rows = 14;
  const board = size / rows;
  const seam = Math.max(1.4, size / 300);
  ctx.fillStyle = shade(accent, -0.28);
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < rows; row++) {
    const y = row * board;
    // joints: cut the row into boards 0.8 to 1.7 m long that add up to exactly one repeat
    const cuts = [0];
    let at = 0;
    while (at < size - 0.55 * px) {
      at += (0.8 + rand() * 0.9) * px;
      if (at < size - 0.45 * px) cuts.push(at);
    }
    cuts.push(size);
    for (let i = 0; i < cuts.length - 1; i++) {
      const x0 = cuts[i]!;
      const len = cuts[i + 1]! - x0;
      const k = (rand() - 0.5) * 0.17;
      const base = rand() < 0.45 ? accent : color;
      {
        const bx = x0;
        ctx.fillStyle = shade(base, k);
        ctx.fillRect(bx + 1, y + seam * 0.5, len - 2, board - seam);
        ctx.fillStyle = 'rgba(255,238,200,0.2)';
        ctx.fillRect(bx + 1, y + seam * 0.5, len - 2, Math.max(1, size / 420));
        ctx.fillStyle = 'rgba(60,35,12,0.16)';
        ctx.fillRect(
          bx + 1,
          y + board - seam * 0.5 - Math.max(1, size / 380),
          len - 2,
          Math.max(1, size / 380),
        );
        for (let g = 0; g < 4; g++) {
          ctx.strokeStyle = `rgba(110,68,30,${0.07 + rand() * 0.1})`;
          ctx.lineWidth = Math.max(0.7, size / 520);
          const gy = y + board * (0.2 + rand() * 0.6);
          ctx.beginPath();
          ctx.moveTo(bx + len * rand() * 0.3, gy);
          ctx.lineTo(bx + len * (0.55 + rand() * 0.45), gy + (rand() - 0.5) * 2);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(70,44,22,0.5)';
        for (const nx of [bx + 0.05 * px, bx + len - 0.05 * px]) {
          ctx.beginPath();
          ctx.arc(nx, y + board * 0.5, Math.max(0.8, size / 640), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (rand() < 0.14) {
        const kx = x0 + (0.2 + rand() * 0.6) * len;
        const ky = y + board * 0.5;
        const rx = board * (0.28 + rand() * 0.14);
        for (const [scale, alpha] of [
          [1.9, 0.07],
          [1.35, 0.12],
          [1, 0.3],
        ] as const) {
          ctx.fillStyle = `rgba(88,52,24,${alpha})`;
          ctx.beginPath();
          ctx.ellipse(kx, ky, rx * scale, rx * scale * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}
