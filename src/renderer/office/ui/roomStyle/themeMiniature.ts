// The picture on a theme card

import type { RoomTheme, WallLook } from '@shared/roomStyle/themes';

export type MiniShape =
  | { t: 'poly'; points: string; fill: string; stroke?: string; opacity?: number }
  | { t: 'ellipse'; cx: number; cy: number; rx: number; ry: number; fill: string; opacity?: number }
  | {
      t: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      stroke: string;
      width: number;
      opacity?: number;
    }
  | { t: 'dot'; cx: number; cy: number; r: number; fill: string; opacity?: number };

export const MINI_W = 120;
export const MINI_H = 80;

type Pt = readonly [number, number];
const BACK: Pt = [60, 28];
const LEFT: Pt = [12, 52];
const RIGHT: Pt = [108, 52];
const FRONT: Pt = [60, 75];
/** How tall the walls stand in the picture */
const WALL = 26;
const PANEL = 8;

const fmt = (p: Pt): string => `${round(p[0])},${round(p[1])}`;
const round = (n: number): number => Math.round(n * 100) / 100;
const poly = (
  pts: readonly Pt[],
  fill: string,
  extra: { stroke?: string; opacity?: number } = {},
): MiniShape => ({
  t: 'poly',
  points: pts.map(fmt).join(' '),
  fill,
  ...extra,
});

const onLeft = (u: number, v: number): Pt => [
  LEFT[0] + (BACK[0] - LEFT[0]) * u,
  LEFT[1] + (BACK[1] - LEFT[1]) * u - v,
];
/** A point on the right wall (u 0 at the back corner to 1 at the right corner) */
const onRight = (u: number, v: number): Pt => [
  BACK[0] + (RIGHT[0] - BACK[0]) * u,
  BACK[1] + (RIGHT[1] - BACK[1]) * u - v,
];
// A point on the floor: a along the back to the left corner, b along the back to the right corner.
const onFloor = (a: number, b: number): Pt => [
  BACK[0] + (LEFT[0] - BACK[0]) * a + (RIGHT[0] - BACK[0]) * b,
  BACK[1] + (LEFT[1] - BACK[1]) * a + (RIGHT[1] - BACK[1]) * b,
];

function wallPattern(look: WallLook, at: (u: number, v: number) => Pt, out: MiniShape[]): void {
  const ink = look.accent;
  const line = (a: Pt, b: Pt, opacity = 0.55, width = 0.7): void => {
    out.push({
      t: 'line',
      x1: round(a[0]),
      y1: round(a[1]),
      x2: round(b[0]),
      y2: round(b[1]),
      stroke: ink,
      width,
      opacity,
    });
  };
  switch (look.pattern) {
    case 'stripes':
      for (let i = 1; i < 12; i++) line(at(i / 12, PANEL), at(i / 12, WALL), 0.5, 1.1);
      break;
    case 'slats':
      for (let i = 1; i < 16; i++) line(at(i / 16, PANEL), at(i / 16, WALL), 0.65, 0.8);
      break;
    case 'brick':
      for (let v = PANEL + 3; v < WALL; v += 3.4) line(at(0.02, v), at(0.98, v), 0.5, 0.5);
      break;
    case 'timber':
      for (let v = PANEL + 3; v < WALL; v += 4) line(at(0.02, v), at(0.98, v), 0.55, 0.8);
      break;
    case 'books':
      for (let v = PANEL + 5; v < WALL; v += 6) line(at(0.02, v), at(0.98, v), 0.8, 1);
      for (let i = 1; i < 14; i++) line(at(i / 14, PANEL + 1), at(i / 14, PANEL + 4.5), 0.55, 1.1);
      break;
    case 'dots':
      for (let row = 0; row < 3; row++)
        for (let i = 0; i < 8; i++) {
          const p = at((i + 0.5 + (row % 2) * 0.5) / 8.5, PANEL + 4 + row * 6);
          out.push({ t: 'dot', cx: round(p[0]), cy: round(p[1]), r: 0.9, fill: ink, opacity: 0.9 });
        }
      break;
    case 'waves':
      for (let row = 0; row < 3; row++)
        for (let i = 0; i < 6; i++) {
          const p = at((i + 0.5 + (row % 2) * 0.5) / 6.5, PANEL + 4 + row * 6);
          out.push({
            t: 'ellipse',
            cx: round(p[0]),
            cy: round(p[1]),
            rx: 3.2,
            ry: 3.2,
            fill: ink,
            opacity: 0.35,
          });
        }
      break;
    case 'concrete':
    case 'tiles':
      for (let v = PANEL + 4; v < WALL; v += 6) line(at(0.02, v), at(0.98, v), 0.3, 0.5);
      break;
    case 'none':
      break;
  }
}

export function themeMiniature(theme: RoomTheme): MiniShape[] {
  const out: MiniShape[] = [];
  const stroke = 'rgba(60, 45, 35, 0.28)';
  // the floor and its slab
  out.push(poly([LEFT, FRONT, [FRONT[0], FRONT[1] + 4], [LEFT[0], LEFT[1] + 4]], theme.floor.edge));
  out.push(
    poly([FRONT, RIGHT, [RIGHT[0], RIGHT[1] + 4], [FRONT[0], FRONT[1] + 4]], theme.floor.edge, {
      opacity: 0.85,
    }),
  );
  out.push(poly([BACK, LEFT, FRONT, RIGHT], theme.floor.color));
  switch (theme.floor.pattern) {
    case 'planks':
    case 'boards':
    case 'parquet':
      for (let i = 1; i < 9; i++) {
        const a = onFloor(i / 9, 0);
        const b = onFloor(i / 9, 1);
        out.push({
          t: 'line',
          x1: round(a[0]),
          y1: round(a[1]),
          x2: round(b[0]),
          y2: round(b[1]),
          stroke: theme.floor.accent,
          width: 0.7,
          opacity: 0.7,
        });
      }
      break;
    case 'checker':
    case 'tiles':
    case 'marble':
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 6; j++) {
          if ((i + j) % 2 === 0 && theme.floor.pattern !== 'marble') continue;
          const q = [
            onFloor(i / 6, j / 6),
            onFloor((i + 1) / 6, j / 6),
            onFloor((i + 1) / 6, (j + 1) / 6),
            onFloor(i / 6, (j + 1) / 6),
          ];
          out.push(
            poly(q, theme.floor.accent, {
              opacity:
                theme.floor.pattern === 'marble'
                  ? 0.18
                  : theme.floor.pattern === 'checker'
                    ? 0.9
                    : 0.45,
            }),
          );
        }
      break;
    case 'carpet':
    case 'concrete':
      for (let i = 1; i < 7; i++) {
        const p = onFloor(i / 7, 0.5);
        out.push({
          t: 'dot',
          cx: round(p[0]),
          cy: round(p[1]),
          r: 0.7,
          fill: theme.floor.accent,
          opacity: 0.6,
        });
      }
      break;
  }
  // the rug
  const c = onFloor(0.5, 0.52);
  out.push({
    t: 'ellipse',
    cx: round(c[0]),
    cy: round(c[1]),
    rx: 17,
    ry: 7.4,
    fill: theme.rug.body,
  });
  out.push({
    t: 'ellipse',
    cx: round(c[0]),
    cy: round(c[1]),
    rx: 12,
    ry: 5.1,
    fill: theme.rug.stripe,
    opacity: 0.85,
  });
  out.push({
    t: 'ellipse',
    cx: round(c[0]),
    cy: round(c[1]),
    rx: 9.4,
    ry: 4,
    fill: theme.rug.body,
  });
  // the walls, the panelling and a line of trim along the top
  out.push(poly([LEFT, BACK, onLeft(1, WALL), onLeft(0, WALL)], theme.wallA.color));
  out.push(poly([BACK, RIGHT, onRight(1, WALL), onRight(0, WALL)], theme.wallB.color));
  wallPattern(theme.wallA, onLeft, out);
  wallPattern(theme.wallB, onRight, out);
  out.push(poly([LEFT, BACK, onLeft(1, PANEL), onLeft(0, PANEL)], theme.wainscot));
  out.push(
    poly([BACK, RIGHT, onRight(1, PANEL), onRight(0, PANEL)], theme.wainscot, { opacity: 0.94 }),
  );
  out.push({
    t: 'line',
    ...lineOf(onLeft(0, PANEL), onLeft(1, PANEL)),
    stroke: theme.trim,
    width: 1,
    opacity: 0.9,
  });
  out.push({
    t: 'line',
    ...lineOf(onRight(0, PANEL), onRight(1, PANEL)),
    stroke: theme.trim,
    width: 1,
    opacity: 0.9,
  });
  out.push({
    t: 'line',
    ...lineOf(onLeft(0, WALL), onLeft(1, WALL)),
    stroke: theme.trim,
    width: 1.6,
  });
  out.push({
    t: 'line',
    ...lineOf(onRight(0, WALL), onRight(1, WALL)),
    stroke: theme.trim,
    width: 1.6,
  });
  out.push({ t: 'line', ...lineOf(BACK, onLeft(1, WALL)), stroke: stroke, width: 0.8 });
  // a window on the left wall with its curtain, a door on the right
  const w0 = 0.3;
  const w1 = 0.7;
  out.push(
    poly([onLeft(w0, 11), onLeft(w1, 11), onLeft(w1, 22), onLeft(w0, 22)], '#CFE6F2', {
      stroke: theme.trim,
    }),
  );
  out.push(
    poly(
      [onLeft(w0, 11), onLeft(w0 + 0.1, 11), onLeft(w0 + 0.1, 22), onLeft(w0, 22)],
      theme.curtain,
    ),
  );
  out.push(
    poly(
      [onLeft(w1 - 0.1, 11), onLeft(w1, 11), onLeft(w1, 22), onLeft(w1 - 0.1, 22)],
      theme.curtain,
    ),
  );
  out.push({
    t: 'line',
    ...lineOf(onLeft((w0 + w1) / 2, 11), onLeft((w0 + w1) / 2, 22)),
    stroke: theme.trim,
    width: 0.6,
  });
  out.push(
    poly(
      [onRight(0.58, 0), onRight(0.84, 0), onRight(0.84, 19), onRight(0.58, 19)],
      theme.wainscot,
      { stroke: theme.trim },
    ),
  );
  return out;
}

function lineOf(a: Pt, b: Pt): { x1: number; y1: number; x2: number; y2: number } {
  return { x1: round(a[0]), y1: round(a[1]), x2: round(b[0]), y2: round(b[1]) };
}
