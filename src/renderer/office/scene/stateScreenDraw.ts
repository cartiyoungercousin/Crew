// The pictures on the back of a monitor

import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { SCREEN, STATE } from '../../shared/theme/sceneTokens';
import { roundRect } from './textures';
import type { CueScreen } from './stateCues';

// The card's canvas size; the display it covers is 1.75 : 1.
export const CARD_W = 224;
export const CARD_H = 128;

export const CODE_BODY = { x: 30, y: 30, w: CARD_W - 38, h: CARD_H - 38 } as const;
export const STRIP_H = 182;
export const TRACK = { x: 14, y: 88, w: CARD_W - 28, h: 16 } as const;
export const DOTS = { xs: [80, 112, 144], y: 64, r: 11 } as const;

function surface(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return [c, ctx];
}

function shared(c: HTMLCanvasElement, wrap = false): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.userData.crewKeep = true;
  if (wrap) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

function bezel(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = 'rgba(46,34,27,0.45)';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, CARD_W - 5, CARD_H - 5);
}

function fill(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
}

function bar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, h, Math.min(h / 2, 4));
  ctx.fill();
}

function star(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.28;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function polygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  sides: number,
  turn = 0,
): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + turn;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

const PAINT: Record<Exclude<CueScreen, 'none'>, (ctx: CanvasRenderingContext2D) => void> = {
  // editing: the code screen (the lines scroll over it, see codeStrip)
  code(ctx) {
    fill(ctx, SCREEN.code.bg);
    ctx.fillStyle = '#2B4268';
    ctx.fillRect(0, 0, CARD_W, 22);
    for (const [i, color] of ['#F28B82', '#E8C547', '#7CC9A2'].entries()) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(12 + i * 10, 11, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = STATE.working.color;
    ctx.fillRect(0, 22, CARD_W, 4);
    ctx.fillStyle = '#2E4670';
    ctx.fillRect(0, 26, 27, CARD_H - 26);
    for (let y = 36; y < CARD_H - 8; y += 14) bar(ctx, 8, y, 11, 5, 'rgba(223,243,255,0.35)');
    bezel(ctx);
  },
  // thinking: soft violet and three dots (one of them lights up in turn)
  thinking(ctx) {
    const g = ctx.createRadialGradient(112, 64, 4, 112, 64, 130);
    g.addColorStop(0, '#6E5CC4');
    g.addColorStop(1, '#41387F');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.fillStyle = 'rgba(190,166,245,0.78)';
    for (const x of DOTS.xs) {
      ctx.beginPath();
      ctx.arc(x, DOTS.y, DOTS.r, 0, Math.PI * 2);
      ctx.fill();
    }
    bezel(ctx);
  },
  // reading: a page of text on pale paper
  reading(ctx) {
    fill(ctx, '#F3ECDD');
    bar(ctx, 18, 16, 96, 11, '#5A7FA8');
    const widths = [184, 190, 160, 186, 134, 176, 120];
    for (const [i, w] of widths.entries()) {
      const y = 38 + i * 12.5;
      if (i === 2) bar(ctx, 14, y - 3, w + 8, 12, 'rgba(255,224,138,0.85)');
      bar(ctx, 18, y, w, 6, '#B3A794');
    }
    bezel(ctx);
  },
  // running a command: a terminal and a progress track (a block sweeps along it, see sweepBlock)
  terminal(ctx) {
    fill(ctx, SCREEN.terminal.bg);
    ctx.strokeStyle = SCREEN.terminal.fg;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(14, 14);
    ctx.lineTo(22, 21);
    ctx.lineTo(14, 28);
    ctx.stroke();
    bar(ctx, 30, 17, 86, 8, SCREEN.terminal.fg);
    bar(ctx, 14, 40, 150, 6, 'rgba(200,247,216,0.55)');
    bar(ctx, 14, 52, 112, 6, 'rgba(200,247,216,0.55)');
    bar(ctx, 14, 64, 136, 6, 'rgba(200,247,216,0.55)');
    ctx.fillStyle = '#1E3A31';
    roundRect(ctx, TRACK.x, TRACK.y, TRACK.w, TRACK.h, TRACK.h / 2);
    ctx.fill();
    ctx.strokeStyle = '#6DC49A';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    bezel(ctx);
  },
  // searching the web: a browser window over a globe
  web(ctx) {
    fill(ctx, '#DDEFFA');
    ctx.fillStyle = '#F4F9FC';
    ctx.fillRect(0, 0, CARD_W, 24);
    for (const [i, color] of ['#E7B7A8', '#EDD9A0', '#B5DCC4'].entries()) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(12 + i * 10, 12, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    bar(ctx, 46, 6, 140, 12, '#FFFFFF');
    const g = ctx.createLinearGradient(0, 24, 0, CARD_H);
    g.addColorStop(0, '#74B9E8');
    g.addColorStop(1, '#BFE3FF');
    ctx.fillStyle = g;
    ctx.fillRect(0, 24, CARD_W, CARD_H - 24);
    ctx.fillStyle = STATE.working.color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(112, 78, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#7CC9A2';
    for (const [x, y, rx, ry] of [
      [100, 66, 13, 9],
      [124, 90, 11, 8],
      [126, 64, 7, 6],
    ] as const) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(112, 78, 14, 34, 0, 0, Math.PI * 2);
    ctx.moveTo(78, 78);
    ctx.lineTo(146, 78);
    ctx.stroke();
    bezel(ctx);
  },
  // needs the user: a soft amber prompt with a "!" and two buttons (the card breathes slowly, see
  // cardGain)
  prompt(ctx) {
    fill(ctx, STATE.waiting.tint);
    ctx.strokeStyle = STATE.waiting.color;
    ctx.lineWidth = 7;
    ctx.strokeRect(4, 4, CARD_W - 8, CARD_H - 8);
    ctx.fillStyle = STATE.waiting.color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    polygon(ctx, 52, 64, 38, 4, Math.PI / 4 + Math.PI / 2);
    ctx.fill();
    ctx.stroke();
    bar(ctx, 48, 42, 8, 26, '#4A3B32');
    ctx.fillStyle = '#4A3B32';
    ctx.beginPath();
    ctx.arc(52, 79, 4.6, 0, Math.PI * 2);
    ctx.fill();
    bar(ctx, 102, 36, 96, 9, '#7A675A');
    bar(ctx, 102, 52, 72, 9, '#A8978A');
    bar(ctx, 102, 80, 50, 20, STATE.done.color);
    ctx.fillStyle = '#FFF9F0';
    roundRect(ctx, 158, 80, 50, 20, 4);
    ctx.fill();
    ctx.strokeStyle = '#C9B093';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  },
  // finished: a big green check and a few gold stars
  check(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, CARD_H);
    g.addColorStop(0, '#2F7F5C');
    g.addColorStop(1, '#245C45');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(112, 64, 47, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = STATE.done.color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(112, 64, 37, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(94, 66);
    ctx.lineTo(107, 79);
    ctx.lineTo(132, 49);
    ctx.stroke();
    star(ctx, 38, 34, 10, '#FFE08A');
    star(ctx, 188, 42, 8, '#FFE08A');
    star(ctx, 174, 102, 6, '#FFE08A');
    bezel(ctx);
  },
  // failed: a red card with the same octagon "x" as the mark over the head
  error(ctx) {
    fill(ctx, '#5C2A31');
    bar(ctx, 18, 14, 104, 7, 'rgba(246,183,185,0.45)');
    bar(ctx, 18, 26, 76, 7, 'rgba(246,183,185,0.35)');
    ctx.fillStyle = STATE.error.color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    polygon(ctx, 112, 72, 40, 8, Math.PI / 8);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(96, 56);
    ctx.lineTo(128, 88);
    ctx.moveTo(128, 56);
    ctx.lineTo(96, 88);
    ctx.stroke();
    bezel(ctx);
  },
  blocked(ctx) {
    fill(ctx, '#4B4540');
    bar(ctx, 18, 14, 104, 7, 'rgba(255,255,255,0.16)');
    bar(ctx, 18, 26, 76, 7, 'rgba(255,255,255,0.12)');
    ctx.strokeStyle = '#E0B25C';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(112, 72, 31, 0, Math.PI * 2);
    ctx.moveTo(90, 50);
    ctx.lineTo(134, 94);
    ctx.stroke();
    bezel(ctx);
  },
  // waiting on its helpers: a centre node joined to three small ones
  helpers(ctx) {
    fill(ctx, '#2A4A52');
    const centre = { x: 112, y: 68 };
    const accents = ['#F6B26B', '#7CC9A2', '#C19BE0'];
    const spots = accents.map((_, i) => {
      const a = -Math.PI / 2 + (i / 3) * Math.PI * 2;
      return { x: centre.x + Math.cos(a) * 44, y: centre.y + Math.sin(a) * 44 };
    });
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (const s of spots) {
      ctx.beginPath();
      ctx.moveTo(centre.x, centre.y);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }
    for (const [i, s] of spots.entries()) {
      ctx.fillStyle = accents[i] ?? '#FFF9F0';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#FFF9F0';
    ctx.strokeStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    bezel(ctx);
  },
  // idle: a dim, sleepy screen (a small moon drifts over it, see sleepMoon)
  sleep(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, CARD_H);
    g.addColorStop(0, '#2C3753');
    g.addColorStop(1, '#1B2437');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.strokeStyle = 'rgba(190,205,235,0.3)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [x, y, s] of [
      [168, 28, 11],
      [190, 50, 8],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + s, y);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x + s, y + s);
      ctx.stroke();
    }
    bezel(ctx);
  },
};

// one card's texture (shared by every desk).
export function makeCardTexture(screen: Exclude<CueScreen, 'none'>): CanvasTexture {
  const [c, ctx] = surface(CARD_W, CARD_H);
  PAINT[screen](ctx);
  return shared(c);
}

export function makeCodeStrip(): CanvasTexture {
  const [c, ctx] = surface(CODE_BODY.w, STRIP_H);
  const palette = [SCREEN.code.fg, '#9ED0FF', '#FFD9A0', '#D2B7FF', '#A6E8B8'];
  let seed = 11;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let y = 4; y < STRIP_H - 6; y += 14) {
    const indent = Math.floor(rand() * 4) * 16;
    let x = 4 + indent;
    while (x < CODE_BODY.w - 24) {
      const w = 16 + Math.floor(rand() * 44);
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)] ?? SCREEN.code.fg;
      roundRect(ctx, x, y, Math.min(w, CODE_BODY.w - 8 - x), 7, 3);
      ctx.fill();
      x += w + 8;
      if (rand() < 0.2) break;
    }
  }
  return shared(c, true);
}

export function makeSweepBlock(): CanvasTexture {
  const [c, ctx] = surface(256, 16);
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, 'rgba(200,247,216,0)');
  g.addColorStop(0.1, 'rgba(200,247,216,0)');
  g.addColorStop(0.2, 'rgba(200,247,216,1)');
  g.addColorStop(0.36, 'rgba(200,247,216,1)');
  g.addColorStop(0.46, 'rgba(200,247,216,0)');
  g.addColorStop(1, 'rgba(200,247,216,0)');
  ctx.fillStyle = g;
  roundRect(ctx, 0, 1, 256, 14, 7);
  ctx.fill();
  return shared(c, true);
}

export function makeBrightDot(): CanvasTexture {
  const [c, ctx] = surface(48, 48);
  const g = ctx.createRadialGradient(24, 24, 2, 24, 24, 23);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.55, '#E6DBFF');
  g.addColorStop(1, 'rgba(230,219,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 48, 48);
  return shared(c);
}

export function makeSleepMoon(): CanvasTexture {
  const [c, ctx] = surface(48, 48);
  ctx.fillStyle = '#FFE08A';
  ctx.beginPath();
  ctx.arc(24, 24, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(31, 19, 13, 0, Math.PI * 2);
  ctx.fill();
  return shared(c);
}
