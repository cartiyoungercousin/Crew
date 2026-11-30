export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StackItem {
  id: string;
  /** Where the bubble would sit at its FULL size (so the answer does not flip-flop as it shrinks) */
  rect: Rect;
  since: number;
  selected: boolean;
}

const overlaps = (a: Rect, b: Rect, gap: number): boolean =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Something a card should not cover if it can help it: another agent's head label */
export interface Obstacle {
  id: string;
  rect: Rect;
}

export function chooseExpanded(
  items: readonly StackItem[],
  obstacles: readonly Obstacle[] = [],
  gap = 4,
  max = Number.POSITIVE_INFINITY,
): Set<string> {
  const order = [...items].sort(
    (a, b) =>
      Number(b.selected) - Number(a.selected) ||
      a.since - b.since ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const kept: StackItem[] = [];
  for (const item of order) {
    if (kept.length >= max) break;
    const clearOfCards = kept.every((k) => !overlaps(k.rect, item.rect, gap));
    const clearOfLabels =
      kept.length === 0 ||
      obstacles.every((o) => o.id === item.id || !overlaps(o.rect, item.rect, 0));
    if (clearOfCards && clearOfLabels) kept.push(item);
  }
  return new Set(kept.map((k) => k.id));
}
