import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { AGENT_ACCENTS, SCREEN, STATE, SURFACE, UI } from '../../shared/theme/sceneTokens';

const FONT = '"Figtree Variable", Figtree, "Segoe UI", system-ui, sans-serif';
const MONO = '"JetBrains Mono", Consolas, monospace';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return [c, ctx];
}

function texture(c: HTMLCanvasElement): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(s + '...').width > maxWidth) s = s.slice(0, -1);
  return s + '...';
}

export function drawNameplate(
  c: HTMLCanvasElement,
  name: string,
  role: string,
  color: string,
): void {
  const ctx = c.getContext('2d')!;
  const { width: w, height: h } = c;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = SURFACE.paper;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 22, h);
  ctx.fillStyle = UI.text;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 54px ${FONT}`;
  ctx.fillText(fit(ctx, name, w - 64), 44, 64);
  ctx.fillStyle = UI.textSecondary;
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(fit(ctx, role, w - 64), 44, 108);
}

export function makeNameplateTexture(): { texture: CanvasTexture; canvas: HTMLCanvasElement } {
  const [c] = canvas(512, 128);
  drawNameplate(c, '', '', UI.textMuted);
  return { texture: texture(c), canvas: c };
}

export function makeFloorTexture(): CanvasTexture {
  const [c, ctx] = canvas(512, 512);
  const tones = ['#e6c49c', '#dfba8f', '#e9c9a2', '#dcb68a'];
  const plank = 64;
  for (let row = 0; row < 8; row++) {
    const offset = (row % 2) * 128;
    for (let x = -256; x < 512 + 256; x += 256) {
      ctx.fillStyle =
        tones[(row * 3 + Math.floor((x + offset) / 256) + 8) % tones.length] ?? '#dfba8f';
      ctx.fillRect(x + offset, row * plank, 256, plank);
      ctx.fillStyle = 'rgba(122,84,52,0.22)';
      ctx.fillRect(x + offset, row * plank, 256, 2);
      ctx.fillRect(x + offset, row * plank, 2, plank);
    }
  }
  const t = texture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

export function makeScreenTexture(kind: 'code' | 'terminal'): CanvasTexture {
  const [c, ctx] = canvas(256, 512);
  const scheme = SCREEN[kind];
  ctx.fillStyle = scheme.bg;
  ctx.fillRect(0, 0, 256, 512);
  const palette =
    kind === 'code'
      ? [scheme.fg, '#9ED0FF', '#FFD9A0', '#D2B7FF', '#A6E8B8']
      : [scheme.fg, scheme.fg, '#E4FFF0', '#FFE3A8', scheme.fg];
  let seed = kind === 'code' ? 7 : 13;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let y = 12; y < 512; y += 18) {
    const indent = kind === 'code' ? Math.floor(rand() * 4) * 18 : 0;
    let x = 14 + indent;
    while (x < 220) {
      const w = 14 + Math.floor(rand() * 44);
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)] ?? scheme.fg;
      roundRect(ctx, x, y, Math.min(w, 232 - x), 8, 3);
      ctx.fill();
      x += w + 8;
      if (rand() < 0.22) break;
    }
  }
  const t = texture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(1, 0.34);
  return t;
}

/** The idle screen: a calm sky-blue desktop with two soft windows (a bouncing logo is drawn on top) */
export function makeIdleScreenTexture(): CanvasTexture {
  const [c, ctx] = canvas(256, 160);
  const g = ctx.createLinearGradient(0, 0, 256, 160);
  g.addColorStop(0, SCREEN.idle.bg);
  g.addColorStop(1, SCREEN.code.bg);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  roundRect(ctx, 18, 16, 90, 62, 8);
  ctx.fill();
  roundRect(ctx, 120, 16, 118, 30, 8);
  ctx.fill();
  roundRect(ctx, 120, 54, 118, 24, 8);
  ctx.fill();
  ctx.fillStyle = 'rgba(58,42,32,0.22)';
  ctx.fillRect(0, 140, 256, 20);
  return texture(c);
}

/** The little logo that drifts around an idle screen (a moon on a rounded tile) */
export function makeLogoTexture(): CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#FFE08A';
  roundRect(ctx, 6, 6, 52, 52, 16);
  ctx.fill();
  ctx.fillStyle = '#35507A';
  ctx.beginPath();
  ctx.arc(30, 32, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFE08A';
  ctx.beginPath();
  ctx.arc(37, 28, 12, 0, Math.PI * 2);
  ctx.fill();
  return texture(c);
}

export function makeGlowTexture(): CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return texture(c);
}

export function makeBlobShadowTexture(): CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
  g.addColorStop(0, 'rgba(70,50,38,0.58)');
  g.addColorStop(0.28, 'rgba(70,50,38,0.46)');
  g.addColorStop(0.55, 'rgba(80,60,46,0.2)');
  g.addColorStop(0.8, 'rgba(90,70,54,0.06)');
  g.addColorStop(1, 'rgba(90,70,54,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return texture(c);
}

export function makeWhiteboardTexture(): CanvasTexture {
  const [c, ctx] = canvas(512, 256);
  ctx.fillStyle = SURFACE.paper;
  ctx.fillRect(0, 0, 512, 256);
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  const box = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.strokeStyle = color;
    roundRect(ctx, x, y, w, h, 12);
    ctx.stroke();
  };
  box(40, 40, 120, 60, STATE.working.color);
  box(210, 40, 120, 60, STATE.thinking.color);
  box(380, 40, 100, 60, STATE.waiting.color);
  box(120, 160, 140, 60, STATE.done.color);
  ctx.strokeStyle = UI.textMuted;
  for (const [x1, y1, x2, y2] of [
    [160, 70, 210, 70],
    [330, 70, 380, 70],
    [270, 100, 200, 160],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x1!, y1!);
    ctx.lineTo(x2!, y2!);
    ctx.stroke();
  }
  ctx.strokeStyle = STATE.working.color;
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(310, 150 + i * 20);
    ctx.lineTo(310 + 120 - (i % 2) * 40, 150 + i * 20);
    ctx.stroke();
  }
  return texture(c);
}

const CORK_W = 256;
const CORK_H = 192;
const CORK_NOTE_COLORS = [
  SURFACE.sticky,
  SURFACE.paper,
  '#FFD0DC',
  '#CFE9F7',
  '#D8F0D2',
  '#F5DDBE',
];

function drawCorkTag(ctx: CanvasRenderingContext2D, text: string): void {
  ctx.save();
  ctx.font = '700 14px sans-serif';
  const w = Math.min(CORK_W - 16, ctx.measureText(text).width + 40);
  const x = CORK_W - w - 8;
  const y = CORK_H - 34;
  ctx.fillStyle = 'rgba(90,70,54,0.25)';
  ctx.fillRect(x + 2, y + 3, w, 24);
  ctx.fillStyle = SURFACE.paper;
  ctx.fillRect(x, y, w, 24);
  ctx.strokeStyle = STATE.done.color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 7, y + 12);
  ctx.lineTo(x + 12, y + 17);
  ctx.lineTo(x + 20, y + 7);
  ctx.stroke();
  ctx.fillStyle = UI.text;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + 28, y + 12.5, w - 34);
  ctx.restore();
}

function drawCork(
  ctx: CanvasRenderingContext2D,
  notes: readonly string[] | null,
  tag: string | null = null,
): void {
  drawCorkNotes(ctx, notes);
  if (tag) drawCorkTag(ctx, tag);
}

function drawCorkNotes(ctx: CanvasRenderingContext2D, notes: readonly string[] | null): void {
  ctx.clearRect(0, 0, CORK_W, CORK_H);
  ctx.fillStyle = '#D4A574';
  ctx.fillRect(0, 0, CORK_W, CORK_H);
  let seed = 11;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 380; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(160,110,70,0.35)' : 'rgba(240,205,160,0.4)';
    ctx.beginPath();
    ctx.arc(rand() * CORK_W, rand() * CORK_H, 1 + rand() * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const card = (
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    rot: number,
    text: string | null,
  ) => {
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(90,70,54,0.2)';
    ctx.fillRect(-w / 2 + 3, -h / 2 + 4, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    if (text === null) {
      ctx.fillStyle = 'rgba(90,70,54,0.35)';
      for (let l = 0; l < 3; l++)
        ctx.fillRect(-w / 2 + 8, -h / 2 + 16 + l * 14, w - 16 - (l % 2) * 14, 4);
    } else {
      // The note's own words, as many as fit: this board shows the real pinned notes.
      ctx.fillStyle = UI.text;
      ctx.font = '600 11px sans-serif';
      ctx.textBaseline = 'top';
      const words = text.split(/\s+/);
      let line = '';
      let row = 0;
      const maxW = w - 14;
      for (const word of words) {
        const next = line === '' ? word : line + ' ' + word;
        if (ctx.measureText(next).width > maxW && line !== '') {
          ctx.fillText(line, -w / 2 + 7, -h / 2 + 15 + row * 13);
          row++;
          line = word;
          if (row >= 4) break;
        } else line = next;
      }
      if (row < 4 && line !== '') ctx.fillText(line, -w / 2 + 7, -h / 2 + 15 + row * 13);
    }
    ctx.fillStyle = '#E5484D';
    ctx.beginPath();
    ctx.arc(0, -h / 2 + 7, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  if (notes === null) {
    card(18, 20, 62, 62, SURFACE.sticky, -0.06, null);
    card(98, 14, 70, 78, SURFACE.paper, 0.05, null);
    card(184, 26, 56, 56, '#FFD0DC', -0.04, null);
    card(30, 104, 74, 64, '#CFE9F7', 0.04, null);
    card(132, 112, 60, 60, '#D8F0D2', -0.07, null);
    return;
  }
  // Up to six notes in two rows of three, a little crooked; the rest are counted.
  const slots: [number, number, number, number, number][] = [
    [12, 12, 72, 80, -0.05],
    [92, 8, 76, 84, 0.04],
    [176, 14, 68, 78, -0.03],
    [14, 104, 72, 78, 0.04],
    [96, 106, 76, 76, -0.04],
    [180, 106, 66, 76, 0.05],
  ];
  const shown = notes.slice(0, slots.length);
  shown.forEach((text, i) => {
    const [x, y, w, h, rot] = slots[i]!;
    card(x, y, w, h, CORK_NOTE_COLORS[i % CORK_NOTE_COLORS.length]!, rot, text);
  });
  if (notes.length > slots.length) {
    ctx.fillStyle = UI.text;
    ctx.font = '700 12px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('+' + String(notes.length - slots.length), CORK_W - 6, CORK_H - 16);
    ctx.textAlign = 'left';
  }
}

export function makeCorkTexture(notes: readonly string[] | null = null): CanvasTexture {
  const [c, ctx] = canvas(CORK_W, CORK_H);
  drawCork(ctx, notes);
  return texture(c);
}

export function updateCorkTexture(
  map: CanvasTexture,
  notes: readonly string[] | null,
  tag: string | null = null,
): void {
  const c = map.image as HTMLCanvasElement;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  drawCork(ctx, notes, tag);
  map.needsUpdate = true;
}

// A round wall clock face; the hands are separate meshes that turn with the real time.
export function makeClockTexture(): CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = SURFACE.paper;
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = UI.text;
  ctx.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const long = i % 3 === 0;
    ctx.lineWidth = long ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(64 + Math.sin(a) * (long ? 46 : 51), 64 - Math.cos(a) * (long ? 46 : 51));
    ctx.lineTo(64 + Math.sin(a) * 56, 64 - Math.cos(a) * 56);
    ctx.stroke();
  }
  return texture(c);
}

export function makeArtTexture(variant: number): CanvasTexture {
  const [c, ctx] = canvas(128, 160);
  const palette = [AGENT_ACCENTS[3], AGENT_ACCENTS[4], AGENT_ACCENTS[1], AGENT_ACCENTS[7]];
  ctx.fillStyle = SURFACE.paper;
  ctx.fillRect(0, 0, 128, 160);
  if (variant % 2 === 0) {
    // Hills and a sun
    ctx.fillStyle = '#FFE7A3';
    ctx.beginPath();
    ctx.arc(88, 48, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette[0] ?? '#7CC9A2';
    ctx.beginPath();
    ctx.ellipse(40, 150, 90, 56, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette[1] ?? '#74B9E8';
    ctx.beginPath();
    ctx.ellipse(112, 160, 80, 44, 0, Math.PI, Math.PI * 2);
    ctx.fill();
  } else {
    // Round blobs, a little abstract.
    const blobs: [number, number, number, number][] = [
      [40, 50, 28, 2],
      [88, 80, 34, 3],
      [50, 118, 24, 1],
    ];
    for (const [x, y, r, i] of blobs) {
      ctx.fillStyle = palette[i] ?? '#EE8FB8';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return texture(c);
}

export function makeGlobeTexture(): CanvasTexture {
  const [c, ctx] = canvas(256, 128);
  ctx.fillStyle = '#74B9E8';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = SURFACE.leafLight;
  const blobs: [number, number, number, number][] = [
    [50, 45, 30, 22],
    [70, 90, 14, 20],
    [130, 40, 22, 16],
    [140, 80, 20, 26],
    [195, 45, 34, 20],
    [215, 98, 16, 10],
  ];
  for (const [x, y, rx, ry] of blobs) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = SURFACE.paper;
  ctx.fillRect(0, 0, 256, 8);
  ctx.fillRect(0, 120, 256, 8);
  return texture(c);
}

export type SignIcon = 'check' | 'shield' | 'tray' | null;

export function makeSignTexture(
  text: string,
  bg: string,
  fg: string,
  icon: SignIcon = null,
): CanvasTexture {
  const [c, ctx] = canvas(256, 96);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = fg;
  ctx.strokeStyle = fg;
  ctx.textBaseline = 'middle';
  let textX = 128;
  ctx.textAlign = 'center';
  if (icon) {
    textX = 160;
    const cx = 46;
    const cy = 48;
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (icon === 'check') {
      ctx.beginPath();
      ctx.moveTo(cx - 20, cy + 2);
      ctx.lineTo(cx - 6, cy + 16);
      ctx.lineTo(cx + 22, cy - 16);
      ctx.stroke();
    } else if (icon === 'shield') {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 24);
      ctx.lineTo(cx + 20, cy - 16);
      ctx.lineTo(cx + 18, cy + 6);
      ctx.quadraticCurveTo(cx + 12, cy + 20, cx, cy + 26);
      ctx.quadraticCurveTo(cx - 12, cy + 20, cx - 18, cy + 6);
      ctx.lineTo(cx - 20, cy - 16);
      ctx.closePath();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 24, cy - 6);
      ctx.lineTo(cx - 12, cy - 22);
      ctx.lineTo(cx + 12, cy - 22);
      ctx.lineTo(cx + 24, cy - 6);
      ctx.lineTo(cx + 24, cy + 18);
      ctx.lineTo(cx - 24, cy + 18);
      ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.font = `700 ${icon ? 38 : 50}px ${FONT}`;
  ctx.fillText(text, textX, 50);
  return texture(c);
}

export function makeMarkTexture(
  color: string,
  ink: string,
  shape: 'diamond' | 'octagon' | 'circle' = 'circle',
  glyph = '!',
): CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = color;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 9;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (shape === 'diamond') {
    ctx.moveTo(64, 10);
    ctx.lineTo(118, 64);
    ctx.lineTo(64, 118);
    ctx.lineTo(10, 64);
    ctx.closePath();
  } else if (shape === 'octagon') {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = 64 + Math.cos(a) * 56;
      const y = 64 + Math.sin(a) * 56;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  } else {
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  if (glyph === 'x') {
    // Two strokes (not a text glyph, so it never depends on the font).
    ctx.strokeStyle = ink;
    ctx.lineWidth = 15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(44, 44);
    ctx.lineTo(84, 84);
    ctx.moveTo(84, 44);
    ctx.lineTo(44, 84);
    ctx.stroke();
    return texture(c);
  }
  ctx.fillStyle = ink;
  ctx.font = `700 ${glyph === '!' ? 80 : 74}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, 64, glyph === '!' ? 70 : 68);
  return texture(c);
}

export function makePuffTexture(): CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  const lobes: [number, number, number][] = [
    [22, 38, 15],
    [42, 38, 15],
    [32, 24, 16],
  ];
  const drawLobes = (grow: number, color: string) => {
    ctx.fillStyle = color;
    for (const [x, y, r] of lobes) {
      ctx.beginPath();
      ctx.arc(x, y, r + grow, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  drawLobes(2, '#D9C3A3'); // rim
  drawLobes(0, '#F3E4CC');
  return texture(c);
}

export function makeSparkleTexture(): CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  const outer = 30;
  const inner = 8;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? outer : inner;
    const x = 32 + Math.cos(a) * r;
    const y = 32 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  return texture(c);
}

export function makeCheckBadgeTexture(): CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = STATE.done.color;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 9;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = i % 2 === 0 ? 58 : 46;
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(38, 66);
  ctx.lineTo(56, 84);
  ctx.lineTo(90, 46);
  ctx.stroke();
  return texture(c);
}

export { MONO as MONO_FONT };
