// Where a speech / approval / thought bubble goes on screen

export type BubbleEdge = 'top' | 'bottom' | 'left' | 'right';

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  w: number;
  h: number;
}

export interface PlaceOptions {
  margin: number;
  top?: number;
  /** Length of the tail (the gap between the bubble and the anchor) */
  tail: number;
  cornerRadius: number;
  tailWidth: number;
  flipClearance: number;
  side: number;
}

export const TOOLBAR_SAFE_TOP = 56;

export const DEFAULT_PLACE_OPTIONS: PlaceOptions = {
  margin: 8,
  top: TOOLBAR_SAFE_TOP,
  tail: 10,
  cornerRadius: 14,
  tailWidth: 14,
  flipClearance: 36,
  side: 0,
};

export interface Placement {
  /** Top-left of the bubble, in the same pixels as the viewport */
  x: number;
  y: number;
  tailX: number;
  tipDx: number;
  flipped: boolean;
  edge: BubbleEdge | null;
}

const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));

export function placeBubble(
  anchor: Point,
  size: Size,
  viewport: Size,
  options: Partial<PlaceOptions> = {},
): Placement {
  const o = { ...DEFAULT_PLACE_OPTIONS, ...options };
  const { margin, tail } = o;
  const topInset = o.top ?? margin;
  const tailInset = o.cornerRadius + o.tailWidth / 2;
  const minX = margin;
  const maxX = viewport.w - margin - size.w;
  const minY = o.top ?? margin;
  const maxY = viewport.h - margin - size.h;

  // Anchor off screen: pin to the edge it left through (the larger overshoot wins at a corner).
  const overLeft = -anchor.x;
  const overRight = anchor.x - viewport.w;
  const overTop = -anchor.y;
  const overBottom = anchor.y - viewport.h;
  const worst = Math.max(overLeft, overRight, overTop, overBottom);
  if (worst > 0) {
    let edge: BubbleEdge;
    if (worst === overLeft) edge = 'left';
    else if (worst === overRight) edge = 'right';
    else if (worst === overTop) edge = 'top';
    else edge = 'bottom';

    if (edge === 'left' || edge === 'right') {
      const y = clamp(anchor.y - size.h / 2, minY, maxY);
      const x = edge === 'left' ? margin + tail : viewport.w - margin - tail - size.w;
      return {
        x: clamp(x, 0, Math.max(0, viewport.w - size.w)),
        y,
        tailX: clamp(anchor.y - y, tailInset, size.h - tailInset),
        tipDx: 0,
        flipped: false,
        edge,
      };
    }
    const x = clamp(anchor.x - size.w / 2, minX, maxX);
    const y = edge === 'top' ? topInset + tail : viewport.h - margin - tail - size.h;
    return {
      x,
      y: clamp(y, 0, Math.max(0, viewport.h - size.h)),
      tailX: clamp(anchor.x - x, tailInset, size.w - tailInset),
      tipDx: 0,
      flipped: edge === 'top',
      edge,
    };
  }

  // normal case: above the anchor, flipping below if the top would be cut off.
  let side = o.side;
  if (side !== 0 && anchor.x - size.w / 2 + side > maxX && anchor.x - size.w / 2 - side >= minX)
    side = -side;
  const x = clamp(anchor.x - size.w / 2 + side, minX, maxX);
  let y = anchor.y - tail - size.h;
  let flipped = false;
  if (y < minY) {
    flipped = true;
    y = anchor.y + tail + o.flipClearance;
  }
  y = clamp(y, minY, maxY);
  const tailX = clamp(anchor.x - x, tailInset, size.w - tailInset);
  return {
    x,
    y,
    tailX,
    tipDx: anchor.x - (x + tailX),
    flipped,
    edge: null,
  };
}

export function clampAnchor(
  anchor: Point,
  size: Size,
  viewport: Size,
  margin = DEFAULT_PLACE_OPTIONS.margin,
  top = TOOLBAR_SAFE_TOP,
): Point {
  return {
    x: clamp(anchor.x, margin + size.w / 2, viewport.w - margin - size.w / 2),
    y: clamp(anchor.y, top + size.h, viewport.h - margin),
  };
}
