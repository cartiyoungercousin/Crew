// The decal atlas of the prank toys (Crew House)

import { STENCIL_IDS, type StencilId } from '@shared/home/botsStencils';

export const ATLAS_COLS = 4;
export const CELL = 256;

export const CELLS = {
  star: 0,
  heart: 1,
  smiley: 2,
  paw: 3,
  lightning: 4,
  logo: 5,
  scorch: 6,
  splash: 7,
  hole: 8,
} as const;

export type CellName = keyof typeof CELLS;

// A stencil's cell: its place in the closed list (the first six cells are the stencils, in that
// order).
export function cellOfStencil(id: StencilId): number {
  return STENCIL_IDS.indexOf(id);
}

export const RAW_CELLS: ReadonlySet<number> = new Set([CELLS.scorch, CELLS.splash, CELLS.hole]);

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function star(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 108 : 46;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r + 6;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 14;
  ctx.stroke();
  ctx.fill();
}

function heart(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(0, 92);
  ctx.bezierCurveTo(-130, 10, -96, -86, -42, -80);
  ctx.bezierCurveTo(-18, -78, -4, -62, 0, -44);
  ctx.bezierCurveTo(4, -62, 18, -78, 42, -80);
  ctx.bezierCurveTo(96, -86, 130, 10, 0, 92);
  ctx.closePath();
  ctx.fill();
  // a little shine cut out of it
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.ellipse(-52, -38, 13, 24, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

function smiley(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.arc(0, 0, 108, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  for (const x of [-38, 38]) {
    ctx.beginPath();
    ctx.ellipse(x, -26, 15, 24, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = 17;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 8, 58, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
}

function paw(ctx: CanvasRenderingContext2D): void {
  // the big pad
  ctx.beginPath();
  ctx.ellipse(0, 52, 62, 50, 0, 0, Math.PI * 2);
  ctx.fill();
  // four toes
  for (const [x, y, r, rot] of [
    [-84, -6, 24, -0.5],
    [-32, -62, 26, -0.18],
    [32, -62, 26, 0.18],
    [84, -6, 24, 0.5],
  ] as const) {
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.82, r * 1.12, rot, 0, Math.PI * 2);
    ctx.fill();
  }
}

function lightning(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(26, -118);
  ctx.lineTo(-62, 10);
  ctx.lineTo(-8, 10);
  ctx.lineTo(-30, 118);
  ctx.lineTo(70, -28);
  ctx.lineTo(10, -28);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.fill();
}

// The Crew logo (build/icon.svg): the straight-on mug with its three steam curves, as a one-colour
// stencil
function logo(ctx: CanvasRenderingContext2D): void {
  ctx.translate(24, 9);
  ctx.lineCap = 'round';
  // the body: a flat top, a little narrower at the foot, a round bottom
  ctx.beginPath();
  ctx.moveTo(-58, -26);
  ctx.lineTo(-52, 58);
  ctx.bezierCurveTo(-52, 74, 34, 74, 34, 58);
  ctx.lineTo(40, -26);
  ctx.closePath();
  ctx.fill();
  // the handle on the left, so the mug also draws a C
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(-54, -4);
  ctx.bezierCurveTo(-96, -10, -96, 44, -50, 40);
  ctx.stroke();
  // steam: three gentle waves, one weight, round ends (the middle one a little taller, like the
  // icon's)
  ctx.lineWidth = 9;
  for (const [x, top] of [
    [-30, -72],
    [-8, -90],
    [14, -72],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x, -40);
    ctx.bezierCurveTo(x - 11, -52, x + 11, -60, x, top);
    ctx.stroke();
  }
  // cut out: the band round the middle
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillRect(-62, 10, 106, 11);
  ctx.globalCompositeOperation = 'source-over';
}

function scorch(ctx: CanvasRenderingContext2D): void {
  const rand = seeded(7);
  // a soft sooty smudge with a darker core
  let g = ctx.createRadialGradient(0, 0, 4, 0, 0, 118);
  g.addColorStop(0, 'rgba(60,40,34,0.78)');
  g.addColorStop(0.45, 'rgba(78,56,46,0.5)');
  g.addColorStop(1, 'rgba(90,68,58,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 118, 0, Math.PI * 2);
  ctx.fill();
  // a few ragged lobes so it is not a circle
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2;
    const d = 44 + rand() * 40;
    const r = 24 + rand() * 24;
    g = ctx.createRadialGradient(
      Math.cos(a) * d,
      Math.sin(a) * d,
      0,
      Math.cos(a) * d,
      Math.sin(a) * d,
      r,
    );
    g.addColorStop(0, 'rgba(70,50,42,0.42)');
    g.addColorStop(1, 'rgba(70,50,42,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // confetti stuck to it
  const colors = ['#F28B82', '#F6D06F', '#7CC9A2', '#74B9E8', '#8E9BEA', '#EE8FB8', '#F6A25B'];
  for (let i = 0; i < 46; i++) {
    const a = rand() * Math.PI * 2;
    const d = 16 + rand() * 100;
    ctx.save();
    ctx.translate(Math.cos(a) * d, Math.sin(a) * d);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)] as string;
    ctx.fillRect(-7, -3.5, 14, 7);
    ctx.restore();
  }
}

function splash(ctx: CanvasRenderingContext2D): void {
  const rand = seeded(21);
  const g = ctx.createRadialGradient(0, 0, 6, 0, 0, 92);
  g.addColorStop(0, 'rgba(120,190,236,0.78)');
  g.addColorStop(0.7, 'rgba(120,190,236,0.55)');
  g.addColorStop(1, 'rgba(120,190,236,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 92, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(138,200,240,0.7)';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.2;
    const d = 70 + rand() * 40;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, 5 + rand() * 9, 0, Math.PI * 2);
    ctx.fill();
  }
}

function hole(ctx: CanvasRenderingContext2D): void {
  // a lip of lighter turned earth, then the dark pit with a shadow ring
  ctx.fillStyle = '#9C7B58';
  ctx.beginPath();
  ctx.ellipse(0, 0, 112, 100, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#7B5C40';
  ctx.beginPath();
  ctx.ellipse(0, 0, 94, 84, 0, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(0, 8, 8, 0, 0, 80);
  g.addColorStop(0, '#2C1F18');
  g.addColorStop(0.7, '#3E2C21');
  g.addColorStop(1, '#5A4130');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, 80, 70, 0, 0, Math.PI * 2);
  ctx.fill();
}

const DRAWERS: Readonly<Record<CellName, (ctx: CanvasRenderingContext2D) => void>> = {
  star,
  heart,
  smiley,
  paw,
  lightning,
  logo,
  scorch,
  splash,
  hole,
};

export function drawAtlas(canvas: HTMLCanvasElement): void {
  canvas.width = ATLAS_COLS * CELL;
  canvas.height = ATLAS_COLS * CELL;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const [name, cell] of Object.entries(CELLS) as [CellName, number][]) {
    const col = cell % ATLAS_COLS;
    const row = Math.floor(cell / ATLAS_COLS);
    ctx.save();
    ctx.beginPath();
    ctx.rect(col * CELL, row * CELL, CELL, CELL);
    ctx.clip();
    ctx.translate(col * CELL + CELL / 2, row * CELL + CELL / 2);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    DRAWERS[name](ctx);
    ctx.restore();
  }
}
