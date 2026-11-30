export interface LabelBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  // Higher = more important = moves less.
  priority: number;
}

export interface Nudge {
  dx: number;
  dy: number;
  // displaced far enough that a leader line back to the character should be drawn.
  leader: boolean;
}

export interface DeclutterOptions {
  /** Space kept between two labels */
  gap: number;
  passes: number;
  leaderDistance: number;
}

export const DEFAULT_DECLUTTER: DeclutterOptions = { gap: 4, passes: 4, leaderDistance: 8 };

export function labelPriority(visual: string, selected: boolean): number {
  if (visual === 'needs_approval') return 70;
  if (visual === 'error') return 60;
  if (selected) return 50;
  switch (visual) {
    case 'reading':
    case 'editing':
    case 'running':
    case 'web':
    case 'subagent':
      return 40;
    case 'thinking':
      return 30;
    case 'done':
    case 'blocked':
      return 20;
    default:
      return 10;
  }
}

const overlaps = (a: LabelBox, b: LabelBox, dyA: number, dyB: number, gap: number): boolean =>
  a.x < b.x + b.w + gap &&
  b.x < a.x + a.w + gap &&
  a.y + dyA < b.y + dyB + b.h + gap &&
  b.y + dyB < a.y + dyA + a.h + gap;

export function declutter(
  boxes: readonly LabelBox[],
  options: Partial<DeclutterOptions> = {},
): Map<string, Nudge> {
  const o = { ...DEFAULT_DECLUTTER, ...options };
  const dy = new Map<string, number>();
  for (const b of boxes) dy.set(b.id, 0);

  // Most important first, then top to bottom, then id: the order decides who stays put.
  const order = [...boxes].sort(
    (a, b) => b.priority - a.priority || a.y - b.y || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  for (let pass = 0; pass < o.passes; pass++) {
    let moved = false;
    for (let i = 0; i < order.length; i++) {
      const a = order[i] as LabelBox;
      for (let j = i + 1; j < order.length; j++) {
        const b = order[j] as LabelBox; // b has the same or lower priority than a
        const ya = dy.get(a.id) ?? 0;
        const yb = dy.get(b.id) ?? 0;
        if (!overlaps(a, b, ya, yb, o.gap)) continue;
        // Push b away from a, vertically, to just clear the gap. Up if b sits higher, else down.
        const aCentre = a.y + ya + a.h / 2;
        const bCentre = b.y + yb + b.h / 2;
        if (bCentre < aCentre) {
          // b above a: its bottom must end `gap` above a's top.
          dy.set(b.id, yb - (b.y + yb + b.h + o.gap - (a.y + ya)));
        } else {
          dy.set(b.id, yb + (a.y + ya + a.h + o.gap - (b.y + yb)));
        }
        moved = true;
      }
    }
    if (!moved) break;
  }

  const out = new Map<string, Nudge>();
  for (const b of boxes) {
    const d = dy.get(b.id) ?? 0;
    out.set(b.id, { dx: 0, dy: d, leader: Math.abs(d) > o.leaderDistance });
  }
  return out;
}

export function hideOverlapping(
  quiet: readonly LabelBox[],
  fixed: readonly LabelBox[],
  gap = 2,
): Set<string> {
  const hidden = new Set<string>();
  const kept: LabelBox[] = [...fixed];
  const order = [...quiet].sort(
    (a, b) => b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  for (const q of order) {
    if (kept.some((k) => overlaps(q, k, 0, 0, gap))) hidden.add(q.id);
    else kept.push(q);
  }
  return hidden;
}
