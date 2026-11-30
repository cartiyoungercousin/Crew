// The arithmetic of the flow canvas

import type { PlacedNode, RunLayout } from '@shared/runLayout';

export interface View {
  scale: number;
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_SCALE = 0.2;
export const MAX_SCALE = 1.8;

export const clampScale = (scale: number): number =>
  Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));

export const READABLE_SCALE = 0.55;

export function fitView(
  layout: Pick<RunLayout, 'width' | 'height' | 'orientation'>,
  viewport: Size,
  mode: 'start' | 'all' = 'start',
): View {
  if (viewport.w <= 0 || viewport.h <= 0) return { scale: 1, x: 0, y: 0 };
  const wide = viewport.w / layout.width;
  const tall = viewport.h / layout.height;
  const across = layout.orientation === 'down' ? wide : tall;
  const scale =
    mode === 'all'
      ? clampScale(Math.min(wide, tall))
      : clampScale(Math.min(1, Math.max(READABLE_SCALE, across)));
  const w = layout.width * scale;
  const h = layout.height * scale;
  const centreY = mode === 'all' || layout.orientation === 'right';
  return {
    scale,
    x: w < viewport.w ? Math.round((viewport.w - w) / 2) : 0,
    y: centreY && h < viewport.h ? Math.round((viewport.h - h) / 2) : 0,
  };
}

export function zoomAt(view: View, factor: number, px: number, py: number): View {
  const scale = clampScale(view.scale * factor);
  const k = scale / view.scale;
  return { scale, x: px - (px - view.x) * k, y: py - (py - view.y) * k };
}

export function panBy(view: View, dx: number, dy: number): View {
  return { ...view, x: view.x + dx, y: view.y + dy };
}

export function clampView(view: View, content: Size, viewport: Size, keep = 120): View {
  const w = content.w * view.scale;
  const h = content.h * view.scale;
  return {
    scale: view.scale,
    x: Math.max(keep - w, Math.min(viewport.w - keep, view.x)),
    y: Math.max(keep - h, Math.min(viewport.h - keep, view.y)),
  };
}

// The part of the picture (world pixels) the window shows, grown by `margin` screen pixels all
// round
export function worldRect(view: View, viewport: Size, margin = 0): Rect {
  const x = (-view.x - margin) / view.scale;
  const y = (-view.y - margin) / view.scale;
  return {
    x,
    y,
    w: (viewport.w + 2 * margin) / view.scale,
    h: (viewport.h + 2 * margin) / view.scale,
  };
}

export const intersects = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function visibleParts(layout: RunLayout, area: Rect) {
  return {
    nodes: layout.nodes.filter((n) => intersects(n, area)),
    edges: layout.edges.filter((e) =>
      intersects({ x: e.x0, y: e.y0, w: e.x1 - e.x0 + 1, h: e.y1 - e.y0 + 1 }, area),
    ),
    bands: layout.bands.filter((b) => intersects(b, area)),
  };
}

export function revealView(view: View, viewport: Size, target: Rect, pad = 40): View {
  const left = target.x * view.scale + view.x;
  const top = target.y * view.scale + view.y;
  const right = left + target.w * view.scale;
  const bottom = top + target.h * view.scale;
  let dx = 0;
  let dy = 0;
  if (left < pad) dx = pad - left;
  else if (right > viewport.w - pad) dx = viewport.w - pad - right;
  if (top < pad) dy = pad - top;
  else if (bottom > viewport.h - pad) dy = viewport.h - pad - bottom;
  // A target wider or taller than the window shows its start.
  if (target.w * view.scale > viewport.w - 2 * pad) dx = pad - left;
  if (target.h * view.scale > viewport.h - 2 * pad) dy = pad - top;
  return dx === 0 && dy === 0 ? view : { ...view, x: view.x + dx, y: view.y + dy };
}

export function centerView(view: View, viewport: Size, target: Rect): View {
  return {
    scale: view.scale,
    x: viewport.w / 2 - (target.x + target.w / 2) * view.scale,
    y: viewport.h / 2 - (target.y + target.h / 2) * view.scale,
  };
}

export type Direction = 'up' | 'down' | 'left' | 'right';

const centerOf = (n: PlacedNode): [number, number] => [n.x + n.w / 2, n.y + n.h / 2];

export function neighbor(
  nodes: readonly PlacedNode[],
  from: PlacedNode,
  direction: Direction,
): PlacedNode | null {
  const [cx, cy] = centerOf(from);
  let best: PlacedNode | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const n of nodes) {
    if (n === from) continue;
    const [x, y] = centerOf(n);
    const dx = x - cx;
    const dy = y - cy;
    const along =
      direction === 'down' ? dy : direction === 'up' ? -dy : direction === 'right' ? dx : -dx;
    if (along <= 1) continue; // not that way
    const across = direction === 'down' || direction === 'up' ? Math.abs(dx) : Math.abs(dy);
    const score = along + across * 2.4;
    if (score < bestScore) {
      best = n;
      bestScore = score;
    }
  }
  return best;
}
