import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
} from 'three';
import { ART, ISLET_ATLAS, ISLET_RECTS, type IsletTileName } from './islet';
import type { Atlas, Tile } from './sprites';

const INK = 'rgba(90,70,54,0.42)';
type Ctx = CanvasRenderingContext2D;

function ellipsePath(ctx: Ctx, cx: number, cy: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
}

function drawBody(ctx: Ctx): void {
  const g = ART.grass;
  const cloud = (cx: number, cy: number, s: number) => {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (const [dx, dy, r] of [[-22, 3, 11], [-8, -3, 14], [10, -4, 15], [26, 2, 11], [2, 5, 13]] as const) {
      ctx.beginPath();
      ctx.arc(cx + dx * s, cy + dy * s, r * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (const [dx, dy, r] of [[-8, -5, 9], [10, -6, 10]] as const) {
      ctx.beginPath();
      ctx.arc(cx + dx * s, cy + dy * s, r * s, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  cloud(ART.pool.cx, ART.pool.cy + 2, 1.15);
  const rock = new Path2D();
  rock.moveTo(g.cx - g.rx, g.cy + 2);
  rock.bezierCurveTo(g.cx - g.rx + 8, 128, 76, 192, g.cx, 216);
  rock.bezierCurveTo(188, 192, g.cx + g.rx - 8, 128, g.cx + g.rx, g.cy + 2);
  rock.lineTo(g.cx + g.rx, g.cy + 8);
  rock.lineTo(g.cx - g.rx, g.cy + 8);
  rock.closePath();
  ctx.fillStyle = '#C9906A';
  ctx.fill(rock);
  ctx.save();
  ctx.clip(rock);
  const bands: [number, string][] = [
    [104, '#BD835F'],
    [132, '#AD7655'],
    [160, '#9C6A4C'],
    [188, '#8C5F44'],
  ];
  for (const [y, colour] of bands) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, y + 5);
    for (let x = 0; x <= 280; x += 14) ctx.lineTo(x, y + Math.sin(x * 0.09 + y) * 4 + (x % 28 === 0 ? 3 : -2));
    ctx.lineTo(280, 230);
    ctx.lineTo(0, 230);
    ctx.closePath();
    ctx.fill();
  }
  // a few chips and cracks
  ctx.fillStyle = 'rgba(80,52,38,0.28)';
  for (const [x, y, w] of [
    [70, 118, 9],
    [168, 126, 11],
    [112, 150, 8],
    [150, 176, 10],
    [92, 98, 6],
    [196, 104, 7],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + 2);
    ctx.lineTo(x + w * 0.5, y + 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK;
  ctx.stroke(rock);
  // roots hanging at the tip
  ctx.fillStyle = '#8C5F44';
  for (const [x, len] of [
    [124, 14],
    [140, 10],
    [132, 20],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x - 3, 208);
    ctx.lineTo(x + 3, 208);
    ctx.lineTo(x, 208 + len);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#92BC84';
  ellipsePath(ctx, g.cx, g.cy + 6, g.rx, g.ry);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = '#BFD9A2';
  ellipsePath(ctx, g.cx, g.cy, g.rx, g.ry);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(214,236,190,0.7)';
  ellipsePath(ctx, g.cx - 14, g.cy - 6, g.rx * 0.74, g.ry * 0.6);
  ctx.fill();
  // tufts and flowers
  ctx.strokeStyle = '#8DB77F';
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  for (const [x, y] of [
    [34, 84], [60, 96], [112, 104], [150, 100], [182, 80], [206, 104], [220, 82], [88, 62], [160, 62], [40, 62],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x - 3, y);
    ctx.lineTo(x - 4, y - 5);
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 6);
    ctx.moveTo(x + 3, y);
    ctx.lineTo(x + 4, y - 5);
    ctx.stroke();
  }
  const flowers: [number, number, string][] = [
    [56, 88, '#F5B5C8'], [126, 100, '#F6E3A0'], [196, 98, '#FFFDF6'], [70, 70, '#F6E3A0'], [212, 70, '#F5B5C8'],
    [174, 106, '#C19BE0'], [28, 76, '#FFFDF6'], [236, 84, '#F6E3A0'],
  ];
  for (const [x, y, c] of flowers) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const p = ART.pond;
  ctx.fillStyle = '#E6F2DC';
  ellipsePath(ctx, p.cx, p.cy + 1.5, p.rx + 4, p.ry + 2.5);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#8DCDE8';
  ellipsePath(ctx, p.cx, p.cy, p.rx, p.ry);
  ctx.fill();
  ctx.fillStyle = 'rgba(115,188,221,0.7)';
  ellipsePath(ctx, p.cx + 2, p.cy + 3, p.rx - 8, p.ry - 5);
  ctx.fill();
  // reeds at the bank
  ctx.strokeStyle = '#6FA06B';
  ctx.lineWidth = 1.5;
  for (const [x, y, hgt] of [
    [p.cx - p.rx - 2, p.cy + 4, 15], [p.cx - p.rx + 3, p.cy + 8, 12], [p.cx - p.rx + 8, p.cy + 11, 14],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 1, y - hgt);
    ctx.stroke();
    ctx.fillStyle = '#8B5E3C';
    ctx.beginPath();
    ctx.ellipse(x - 1, y - hgt, 1.6, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // a lily pad or two
  ctx.fillStyle = '#7FB67C';
  for (const [x, y] of [[p.cx + 16, p.cy + 4], [p.cx - 8, p.cy - 3]] as const) {
    ctx.beginPath();
    ctx.ellipse(x, y, 5.5, 2.4, 0, 0.3, Math.PI * 2 - 0.1);
    ctx.fill();
  }
  ctx.fillStyle = '#F5B5C8';
  ctx.beginPath();
  ctx.arc(p.cx + 16, p.cy + 3, 1.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#C98A6A';
  ctx.fillRect(146, 18, 12, 18);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(146, 18, 12, 18);
  ctx.fillStyle = '#F3E3C8';
  ctx.beginPath();
  ctx.roundRect(118, 38, 40, 26, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#D98A6A';
  ctx.beginPath();
  ctx.moveTo(110, 42);
  ctx.lineTo(138, 14);
  ctx.lineTo(166, 42);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#BF7357';
  ctx.beginPath();
  ctx.moveTo(138, 14);
  ctx.lineTo(166, 42);
  ctx.lineTo(154, 42);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#A9794F';
  ctx.beginPath();
  ctx.roundRect(134, 48, 9, 16, [4, 4, 0, 0]);
  ctx.fill();
  ctx.fillStyle = '#FFE29A';
  ctx.fillRect(ART.window.x - 4, ART.window.y, 9, 9);
  ctx.strokeStyle = '#A9794F';
  ctx.lineWidth = 1;
  ctx.strokeRect(ART.window.x - 4, ART.window.y, 9, 9);
  ctx.beginPath();
  ctx.moveTo(ART.window.x + 0.5, ART.window.y);
  ctx.lineTo(ART.window.x + 0.5, ART.window.y + 9);
  ctx.stroke();
  // the flag pole
  ctx.strokeStyle = '#5A4636';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(138, 14);
  ctx.lineTo(138, 3);
  ctx.stroke();
  // bushes round it
  ctx.fillStyle = '#7FB67C';
  for (const [x, y, r] of [[108, 62, 8], [170, 66, 9], [186, 74, 6]] as const) {
    ctx.beginPath();
    ctx.arc(x, y, r, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

type Season = 'spring' | 'summer' | 'autumn' | 'winter';
const CANOPY: Record<Season, [string, string]> = {
  spring: ['#F0A8BE', '#F9D4DF'],
  summer: ['#7FB67C', '#A3D096'],
  autumn: ['#DE8A4C', '#EFB66E'],
  winter: ['#EAF1F5', '#FFFFFF'],
};

function drawTree(ctx: Ctx, w: number, h: number, kind: 'a' | 'b', season: Season): void {
  const trunkH = kind === 'a' ? 24 : 18;
  const trunkW = kind === 'a' ? 7 : 5.5;
  const cx = w / 2;
  ctx.fillStyle = '#9A6B48';
  ctx.beginPath();
  ctx.roundRect(cx - trunkW / 2, h - trunkH - 2, trunkW, trunkH, 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  const s = kind === 'a' ? 1 : 0.76;
  const [base, light] = CANOPY[season];
  if (season === 'winter') {
    // bare branches with snow on them
    ctx.strokeStyle = '#7C5A40';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    const top = h - trunkH - 2;
    for (const [dx, dy] of [[-16, -22], [-7, -30], [0, -34], [8, -29], [17, -21]] as const) {
      ctx.beginPath();
      ctx.moveTo(cx, top + 4);
      ctx.lineTo(cx + dx * s, top + dy * s);
      ctx.stroke();
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.ellipse(cx + dx * s, top + dy * s - 1, 4.4 * s, 2.6 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }
  const blobs: [number, number, number][] = [
    [cx, h - trunkH - 20 * s, 22 * s],
    [cx - 14 * s, h - trunkH - 8 * s, 15 * s],
    [cx + 14 * s, h - trunkH - 8 * s, 15 * s],
    [cx - 2 * s, h - trunkH - 36 * s, 14 * s],
  ];
  ctx.fillStyle = INK;
  for (const [x, y, r] of blobs) {
    ctx.beginPath();
    ctx.arc(x, y, r + 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = base;
  for (const [x, y, r] of blobs) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = light;
  for (const [x, y, r] of blobs) {
    ctx.beginPath();
    ctx.arc(x - r * 0.28, y - r * 0.3, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  if (season === 'spring') {
    ctx.fillStyle = '#FFFDF6';
    for (const [x, y] of [[-10, -22], [8, -30], [-2, -12], [14, -14], [-16, -10]] as const) {
      ctx.beginPath();
      ctx.arc(cx + x * s, h - trunkH + y * s, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawFlag(ctx: Ctx, frame: number): void {
  ctx.fillStyle = '#F28B82';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  const wave = [1, 3, -1][frame]!;
  ctx.beginPath();
  ctx.moveTo(0.5, 1);
  ctx.quadraticCurveTo(8, 1 + wave, 15, 4 + wave * 0.5);
  ctx.quadraticCurveTo(8, 7 - wave * 0.5, 0.5, 9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFFDF6';
  ctx.fillRect(1.5, 4, 7, 1.6);
}

function drawMist(ctx: Ctx, w: number, h: number): void {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, h / w);
  ctx.translate(-w / 2, -w / 2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
  ctx.restore();
}

function drawGlint(ctx: Ctx, w: number): void {
  const c = w / 2;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  const pts = [c, 0, c + 2.2, c - 2.2, w, c, c + 2.2, c + 2.2, c, w, c - 2.2, c + 2.2, 0, c, c - 2.2, c - 2.2];
  ctx.moveTo(pts[0]!, pts[1]!);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i]!, pts[i + 1]!);
  ctx.closePath();
  ctx.fill();
}

export const SNOW_TOP = 36;
function drawSnow(ctx: Ctx): void {
  const g = ART.grass;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.ellipse(g.cx, g.cy - SNOW_TOP, g.rx - 1, g.ry - 1, 0, 0, Math.PI * 2);
  ctx.fill();
  // drifts of snow hang over the rim
  for (let a = 0.15; a < Math.PI; a += 0.28) {
    ctx.beginPath();
    ctx.ellipse(g.cx + Math.cos(a) * (g.rx - 4), g.cy - SNOW_TOP + Math.sin(a) * (g.ry - 2) + 3, 8, 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // the pond and the cottage stay uncovered (the cottage has its own snow on the roof)
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.ellipse(ART.pond.cx, ART.pond.cy - SNOW_TOP + 1.5, ART.pond.rx + 4, ART.pond.ry + 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(116, 36 - SNOW_TOP, 44, 30);
  ctx.globalCompositeOperation = 'source-over';
}

function drawSnowRoof(ctx: Ctx): void {
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.lineTo(26, 0);
  ctx.lineTo(52, 26);
  ctx.quadraticCurveTo(44, 22, 38, 27);
  ctx.quadraticCurveTo(30, 21, 24, 27);
  ctx.quadraticCurveTo(15, 21, 8, 26);
  ctx.closePath();
  ctx.fill();
}

function drawButterfly(ctx: Ctx, frame: number): void {
  ctx.fillStyle = '#fff';
  const spread = frame === 0 ? 1 : 0.45;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(10 + s * 4.6 * spread, 4.4, 4.6 * spread + 0.6, 3.9, s * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(10 + s * 3.6 * spread, 9.4, 3.1 * spread + 0.5, 2.7, s * -0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillRect(9.2, 2, 1.6, 10.5);
}

function drawBat(ctx: Ctx, frame: number): void {
  ctx.fillStyle = '#fff';
  const up = frame === 0;
  for (const s of [-1, 1]) {
    const x = (v: number) => 12 + s * v;
    ctx.beginPath();
    ctx.moveTo(x(1), 7);
    ctx.lineTo(x(up ? 6 : 6), up ? 2 : 6);
    ctx.lineTo(x(up ? 11 : 11.5), up ? 0.5 : 9);
    ctx.lineTo(x(up ? 9 : 9.5), up ? 4.5 : 10);
    ctx.lineTo(x(up ? 7 : 7), up ? 4 : 12);
    ctx.lineTo(x(up ? 4.5 : 5), up ? 7 : 9.5);
    ctx.lineTo(x(1), 9.5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(12, 8, 2, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(10.4, 5.5);
  ctx.lineTo(10.8, 3.2);
  ctx.lineTo(12, 5);
  ctx.lineTo(13.2, 3.2);
  ctx.lineTo(13.6, 5.5);
  ctx.closePath();
  ctx.fill();
}

function drawDragonfly(ctx: Ctx, frame: number): void {
  ctx.fillStyle = '#fff';
  ctx.fillRect(3, 6.4, 23, 1.4);
  ctx.beginPath();
  ctx.ellipse(21, 7.1, 3, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  const a = frame === 0 ? 0.25 : -0.1;
  for (const s of [-1, 1]) {
    for (const [x, len] of [[14, 8], [18, 7]] as const) {
      ctx.beginPath();
      ctx.ellipse(x, 7 + s * 3.6, len / 2, 1.5, s * (0.9 - a), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function buildIsletAtlas(): Atlas {
  const { w: W, h: H } = ISLET_ATLAS;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const tiles = new Map<string, Tile>();
  const at = (name: IsletTileName, draw: (c: Ctx, w: number, h: number) => void, mask: boolean) => {
    const r = ISLET_RECTS[name];
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.scale(2, 2);
    draw(ctx, r.w / 2, r.h / 2);
    ctx.restore();
    tiles.set(name, {
      name,
      u0: r.x / W,
      u1: (r.x + r.w) / W,
      vTop: 1 - r.y / H,
      vBottom: 1 - (r.y + r.h) / H,
      w: r.w / 2,
      h: r.h / 2,
      mask,
      anchor: 'center',
    });
  };
  at('body', (c) => drawBody(c), false);
  for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
    at(`tree-a-${season}`, (c, w, h) => drawTree(c, w, h, 'a', season), false);
    at(`tree-b-${season}`, (c, w, h) => drawTree(c, w, h, 'b', season), false);
  }
  for (const f of [0, 1, 2]) at(`flag-${f}` as IsletTileName, (c) => drawFlag(c, f), false);
  at('mist', (c, w, h) => drawMist(c, w, h), true);
  at('glint', (c, w) => drawGlint(c, w), true);
  at('snow', (c) => drawSnow(c), true);
  at('snow-roof', (c) => drawSnowRoof(c), true);
  for (const f of [0, 1]) {
    at(`butterfly-${f}` as IsletTileName, (c) => drawButterfly(c, f), true);
    at(`bat-${f}` as IsletTileName, (c) => drawBat(c, f), true);
    at(`dragonfly-${f}` as IsletTileName, (c) => drawDragonfly(c, f), true);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 1;
  return { texture, tiles, size: W, scale: 2 };
}
