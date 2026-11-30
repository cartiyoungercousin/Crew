// What is fixed onto a Wrapped card rather than cut into it

import { CARD_RADIUS, enamel, engraved, raised, roundRect, type CardLight } from './cardMetal';
import { splitLine, type CardFaceSide } from './cardField';
import type { CardLook, PinShape } from './cardLooks';
import type { CardLayout } from '@shared/wrapped/formats';

type Ctx = CanvasRenderingContext2D;
export type Look = CardLook & { light: CardLight };

const TAU = Math.PI * 2;

function metalAcross(
  ctx: Ctx,
  p: Look,
  x: number,
  y: number,
  w: number,
  h: number,
  bright: string,
  dark: string,
  turns = 0,
): CanvasGradient {
  const { x: lx, y: ly } = p.light;
  const g = ctx.createLinearGradient(
    x + w * (0.5 + lx * 0.5),
    y + h * (0.5 + ly * 0.5),
    x + w * (0.5 - lx * 0.5),
    y + h * (0.5 - ly * 0.5),
  );
  g.addColorStop(0, bright);
  for (let i = 1; i <= turns; i++) {
    const at = i / (turns + 1);
    g.addColorStop(at - 0.07, dark);
    g.addColorStop(at, bright);
    g.addColorStop(at + 0.05, dark);
  }
  g.addColorStop(1, dark);
  return g;
}

// A line round the card, `inset` from its edge.
function around(
  ctx: Ctx,
  w: number,
  h: number,
  inset: number,
  color: string | CanvasGradient,
  thick: number,
  dx = 0,
  dy = 0,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = thick;
  const r = Math.max(4, CARD_RADIUS - inset * 0.55);
  roundRect(ctx, inset + dx, inset + dy, w - inset * 2, h - inset * 2, r);
  ctx.stroke();
}

// A line of enamel or bright metal let into the card: a dark cut under it and its far lip lit.
function letIn(
  ctx: Ctx,
  p: Look,
  w: number,
  h: number,
  inset: number,
  color: string,
  thick: number,
) {
  around(ctx, w, h, inset, p.lip, thick, -p.light.x * 1.6, -p.light.y * 1.6);
  around(ctx, w, h, inset, p.cut, thick + 1.6, p.light.x * 0.7, p.light.y * 0.7);
  around(ctx, w, h, inset, color, thick);
}

function stepped(ctx: Ctx, w: number, h: number, inset: number): void {
  const s = 13;
  const a = inset;
  ctx.beginPath();
  const corner = (cx: number, cy: number, fx: number, fy: number, first: boolean): void => {
    const pts: [number, number][] = [
      [cx, cy + fy * s * 2],
      [cx + fx * s, cy + fy * s * 2],
      [cx + fx * s, cy + fy * s],
      [cx + fx * s * 2, cy + fy * s],
      [cx + fx * s * 2, cy],
    ];
    if (fx * fy < 0) pts.reverse();
    pts.forEach(([x, y], i) => (first && i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  };
  corner(a, a, 1, 1, true);
  corner(w - a, a, -1, 1, false);
  corner(w - a, h - a, -1, -1, false);
  corner(a, h - a, 1, -1, false);
  ctx.closePath();
}

export function edge(
  ctx: Ctx,
  p: Look,
  w: number,
  h: number,
  layout: CardLayout,
  face: CardFaceSide,
  frame: string | null,
): void {
  const e = p.edge;
  const half = e.width / 2;
  const { x: lx, y: ly } = p.light;
  // the shade the raised edge throws onto the card
  around(ctx, w, h, e.width + 1.5, p.castSoft, 5, -lx * 1.5, -ly * 1.5);
  const line = frame ?? e.inlay;
  switch (e.kind) {
    case 'prism': {
      // a bevel of clear glass: white where the lamp is, and the colours it splits into sliding
      // along it
      around(ctx, w, h, half, metalAcross(ctx, p, 0, 0, w, h, e.bright, e.dark, 2), e.width);
      const colors = p.shimmer?.colors ?? [];
      const g = ctx.createLinearGradient(0, 0, w, h);
      const n = colors.length * 3;
      const slide = lx * 0.5 + ly * 0.2 + 2;
      for (let i = 0; i <= n; i++) {
        const c = colors[Math.floor(i + slide * colors.length) % colors.length]!;
        g.addColorStop(i / n, `rgba(${c.join(', ')}, ${i % 2 ? 0.42 : 0.04})`);
      }
      around(ctx, w, h, half, g, e.width);
      around(ctx, w, h, 1.2, 'rgba(255, 255, 255, 0.95)', 2.2);
      around(ctx, w, h, e.width * 0.55, 'rgba(255, 255, 255, 0.6)', 1.4);
      letIn(ctx, p, w, h, e.width + 1, 'rgba(255, 255, 255, 0.95)', 2);
      if (frame) letIn(ctx, p, w, h, e.width + 7, frame, 2);
      break;
    }
    case 'plain':
      around(ctx, w, h, half, metalAcross(ctx, p, 0, 0, w, h, e.bright, e.dark), e.width);
      around(ctx, w, h, e.width, p.cut, 1.4);
      if (line) letIn(ctx, p, w, h, e.width + 11, line, 3.6);
      else letIn(ctx, p, w, h, e.width + 12, p.cut, 1.4);
      break;
    case 'line':
      around(ctx, w, h, half, metalAcross(ctx, p, 0, 0, w, h, e.bright, e.dark), e.width);
      letIn(ctx, p, w, h, 19, line ?? p.cut, 5);
      break;
    case 'double':
      around(ctx, w, h, half, metalAcross(ctx, p, 0, 0, w, h, e.bright, e.dark, 1), e.width);
      around(ctx, w, h, e.width, p.cut, 1.4);
      letIn(ctx, p, w, h, e.width + 8, e.inlay ?? p.cut, 1.8);
      letIn(ctx, p, w, h, e.width + 14, line ?? p.cut, 3.2);
      break;
    case 'split': {
      // black round the copper half and copper round the black one
      const at = splitLine(w, h, layout, face);
      const ux = Math.cos(at.a);
      const uy = Math.sin(at.a);
      const far = w + h;
      const side = (s: 1 | -1, bright: string, dark: string, inner: string): void => {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(at.x - ux * far, at.y - uy * far);
        ctx.lineTo(at.x + ux * far, at.y + uy * far);
        ctx.lineTo(at.x + ux * far + uy * far * s, at.y + uy * far - ux * far * s);
        ctx.lineTo(at.x - ux * far + uy * far * s, at.y - uy * far - ux * far * s);
        ctx.closePath();
        ctx.clip();
        around(ctx, w, h, half, metalAcross(ctx, p, 0, 0, w, h, bright, dark, 1), e.width);
        letIn(ctx, p, w, h, e.width + 10, inner, 3);
        ctx.restore();
      };
      side(1, '#5b4a42', e.dark, '#16100d');
      side(-1, e.bright, '#8a4522', line ?? '#e58a55');
      break;
    }
    case 'deco': {
      around(ctx, w, h, half, metalAcross(ctx, p, 0, 0, w, h, e.bright, e.dark, 2), e.width);
      around(ctx, w, h, e.width, p.cut, 1.4);
      for (const [dx, dy, color, thick] of [
        [-lx * 1.8, -ly * 1.8, p.lip, 5],
        [lx * 0.8, ly * 0.8, p.cut, 6.4],
        [0, 0, e.inlay ?? p.cut, 4.6],
      ] as const) {
        ctx.save();
        ctx.translate(dx, dy);
        stepped(ctx, w, h, 20);
        ctx.strokeStyle = color;
        ctx.lineWidth = thick;
        ctx.stroke();
        ctx.restore();
      }
      if (frame) {
        stepped(ctx, w, h, 20);
        ctx.strokeStyle = frame;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      break;
    }
    case 'milgrain':
    case 'gilded': {
      const gold = metalAcross(ctx, p, 0, 0, w, h, e.bright, e.dark, 3);
      around(ctx, w, h, half, gold, e.width);
      if (e.kind === 'gilded') {
        // fine cuts all the way round, like the rim of a coin
        ctx.setLineDash([1.6, 5]);
        around(ctx, w, h, 4.5, 'rgba(60, 36, 4, 0.55)', 6);
        ctx.setLineDash([]);
        around(ctx, w, h, 8.4, 'rgba(60, 36, 4, 0.6)', 1.2);
      }
      // a row of tiny beads along the inner lip: each a dark seat, gold, and a point of light on
      // the lamp's side
      const inset = e.width - 3.4;
      ctx.lineCap = 'round';
      ctx.setLineDash([0, 7.4]);
      around(ctx, w, h, inset, 'rgba(50, 30, 4, 0.75)', 6.4);
      around(ctx, w, h, inset, e.dark, 5);
      around(ctx, w, h, inset, gold, 4.4, lx * 0.4, ly * 0.4);
      around(ctx, w, h, inset, 'rgba(255, 252, 232, 0.9)', 1.7, lx * 1.1, ly * 1.1);
      ctx.setLineDash([]);
      ctx.lineCap = 'butt';
      if (line) letIn(ctx, p, w, h, e.width + 3.4, line, 1.8);
      break;
    }
  }
}

function pinPath(ctx: Ctx, shape: PinShape, x: number, y: number, w: number, h: number): void {
  const poly = (pts: readonly (readonly [number, number])[]): void => {
    ctx.beginPath();
    pts.forEach(([px, py], i) =>
      i === 0 ? ctx.moveTo(x + px, y + py) : ctx.lineTo(x + px, y + py),
    );
    ctx.closePath();
  };
  switch (shape) {
    case 'flat':
      return roundRect(ctx, x, y, w, h, 7);
    case 'cut':
      return poly([
        [10, 0],
        [w - 10, 0],
        [w, 10],
        [w, h - 10],
        [w - 10, h],
        [10, h],
        [0, h - 10],
        [0, 10],
      ]);
    case 'deco':
      return poly([
        [8, 0],
        [w - 8, 0],
        [w - 8, 6],
        [w, 6],
        [w, h - 6],
        [w - 8, h - 6],
        [w - 8, h],
        [8, h],
        [8, h - 6],
        [0, h - 6],
        [0, 6],
        [8, 6],
      ]);
    case 'crest':
    case 'gem':
      return poly([
        [13, 0],
        [w - 13, 0],
        [w, h / 2],
        [w - 13, h],
        [13, h],
        [0, h / 2],
      ]);
    default:
      return roundRect(ctx, x, y, w, h, h / 2);
  }
}

function pinMark(ctx: Ctx, p: Look, cx: number, cy: number, color: string): void {
  const seat = (r: number): void => {
    ctx.fillStyle = p.cut;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fill();
  };
  switch (p.pinShape) {
    case 'drop': {
      for (const [c, k] of [
        [p.cut, 1.2],
        [color, 1],
      ] as const) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 10 * k);
        ctx.quadraticCurveTo(cx + 7.4 * k, cy - 0.5, cx + 6.2 * k, cy + 3);
        ctx.arc(cx, cy + 2.6, 6.4 * k, 0.05, Math.PI - 0.05);
        ctx.quadraticCurveTo(cx - 7.4 * k, cy - 0.5, cx, cy - 10 * k);
        ctx.fill();
      }
      break;
    }
    case 'bean': {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(0.55);
      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 11, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.6, 9.6, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0.6, -9);
      ctx.quadraticCurveTo(-3.6, -2.6, 0, 0);
      ctx.quadraticCurveTo(3.6, 2.6, -0.6, 9);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'twin':
      enamel(ctx, p.light, cx - 9.5, cy - 5, 10, 10, 5, color);
      enamel(ctx, p.light, cx + 1.5, cy - 5, 10, 10, 5, p.accent);
      break;
    case 'cut':
    case 'deco': {
      const r = p.pinShape === 'cut' ? 8.5 : 9;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = p.lip;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      break;
    }
    case 'pearl': {
      seat(9.4);
      const g = ctx.createRadialGradient(
        cx + p.light.x * 3.4,
        cy + p.light.y * 3.4,
        0.5,
        cx,
        cy,
        9,
      );
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, '#fff3ea');
      g.addColorStop(1, color);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 8.6, 0, TAU);
      ctx.fill();
      break;
    }
    case 'gem':
    case 'crest':
      seat(10);
      gem(ctx, p.light, cx, cy, 9, color);
      break;
    default:
      enamel(ctx, p.light, cx - 7, cy - 7, 14, 14, 7, color);
  }
}

export function rankPin(
  ctx: Ctx,
  p: Look,
  name: string,
  color: string,
  x: number,
  y: number,
  font: string,
): number {
  ctx.font = font;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.letterSpacing = '0px';
  const lead = p.pinShape === 'crest' || p.pinShape === 'gem' ? 46 : 38;
  const w = ctx.measureText(name).width + lead + (lead > 40 ? 24 : 17);
  const h = 38;
  for (const r of raised(p, p.light, 2.4)) {
    ctx.fillStyle = r.color;
    pinPath(ctx, p.pinShape, x + r.dx, y + r.dy, w, h);
    ctx.fill();
  }
  pinPath(ctx, p.pinShape, x, y, w, h);
  ctx.fillStyle = p.pin;
  ctx.fill();
  // the richer cards hold their pin in a rim of their own edge's metal
  if (p.edge.width >= 8) {
    pinPath(ctx, p.pinShape, x + 1.5, y + 1.5, w - 3, h - 3);
    ctx.strokeStyle = metalAcross(ctx, p, x, y, w, h, p.edge.bright, p.edge.dark, 1);
    ctx.lineWidth = p.edge.width >= 11 ? 2.8 : 1.8;
    ctx.stroke();
  }
  pinMark(ctx, p, x + lead - 17, y + h / 2, color);
  for (const r of engraved(p, p.light, 1)) {
    ctx.fillStyle = r.color;
    ctx.fillText(name, x + lead + r.dx, y + 26 + r.dy);
  }
  ctx.fillStyle = p.ink;
  ctx.fillText(name, x + lead, y + 26);
  return w;
}

export function gem(
  ctx: Ctx,
  light: CardLight,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  const n = Number.parseInt(color.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  const shade = (k: number): string => {
    // k from -1 (black) over 0 (the stone's own colour) to 1 (white)
    const c = rgb.map((v) => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)));
    return `rgb(${c.join(', ')})`;
  };
  const facet = (pts: readonly (readonly [number, number])[], k: number): void => {
    ctx.fillStyle = shade(k);
    ctx.beginPath();
    pts.forEach(([a, d], i) => {
      const px = cx + Math.cos(a) * d * r;
      const py = cy + Math.sin(a) * d * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
  };
  const lit = (a: number, tight: number): number => {
    const d = Math.cos(a) * light.x + Math.sin(a) * light.y;
    return Math.max(
      -0.62,
      Math.min(0.92, d * 0.55 + Math.max(0, Math.cos(a * 3 + light.x * 7)) * tight - 0.18),
    );
  };
  const count = 8;
  const step = TAU / count;
  for (let i = 0; i < count; i++) {
    const a = i * step;
    facet(
      [
        [a, 1],
        [a + step / 2, 1],
        [a + step / 2, 0.74],
      ],
      lit(a + step * 0.2, 0.5),
    );
    facet(
      [
        [a + step / 2, 1],
        [a + step, 1],
        [a + step / 2, 0.74],
      ],
      lit(a + step * 0.8, 0.35),
    );
    facet(
      [
        [a, 1],
        [a + step / 2, 0.74],
        [a, 0.5],
        [a - step / 2, 0.74],
      ],
      lit(a, 0.6),
    );
  }
  for (let i = 0; i < count; i++) {
    const a = i * step;
    facet(
      [
        [a, 0.5],
        [a + step / 2, 0.74],
        [a + step, 0.5],
      ],
      lit(a + step / 2, 0.7) * 0.9,
    );
    facet(
      [
        [0, 0],
        [a, 0.5],
        [a + step, 0.5],
      ],
      0.16 + lit(a + step / 2 + Math.PI, 0.5) * 0.5,
    );
  }
}

export function setStone(ctx: Ctx, p: Look, cx: number, cy: number, r: number): void {
  const { x: lx, y: ly } = p.light;
  const disc = (dx: number, dy: number, radius: number, fill: string | CanvasGradient): void => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, radius, 0, TAU);
    ctx.fill();
  };
  disc(-lx * 4, -ly * 4, r + 8, p.cast);
  const out = r + 7;
  disc(
    0,
    0,
    out,
    metalAcross(ctx, p, cx - out, cy - out, out * 2, out * 2, p.edge.bright, p.edge.dark),
  );
  disc(
    0,
    0,
    r + 3.4,
    metalAcross(ctx, p, cx + r, cy + r, -r * 2, -r * 2, p.edge.bright, p.edge.dark),
  );
  disc(0, 0, r + 1, '#1a0403');
  gem(ctx, p.light, cx, cy, r, '#b81f2b');
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.26;
    const px = cx + Math.cos(a) * (r + 1.2);
    const py = cy + Math.sin(a) * (r + 1.2);
    ctx.fillStyle = p.edge.dark;
    ctx.beginPath();
    ctx.arc(px, py, 3.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = p.edge.bright;
    ctx.beginPath();
    ctx.arc(px + lx * 0.7, py + ly * 0.7, 2, 0, TAU);
    ctx.fill();
  }
}
