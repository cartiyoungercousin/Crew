// Windowing for a long chat in a small tile

export interface WindowInput {
  count: number;
  heightOf: (index: number) => number;
  scrollTop: number;
  viewport: number;
  overscan?: number;
}

export interface WindowOutput {
  /** First row drawn, and one past the last */
  start: number;
  end: number;
  // Height of the spacer above the first drawn row, and below the last.
  before: number;
  after: number;
  // Height of everything (the scrollable length).
  total: number;
}

export function virtualWindow({
  count,
  heightOf,
  scrollTop,
  viewport,
  overscan = 240,
}: WindowInput): WindowOutput {
  if (count <= 0) return { start: 0, end: 0, before: 0, after: 0, total: 0 };
  const top = Math.max(0, scrollTop - overscan);
  const bottom = scrollTop + viewport + overscan;
  let y = 0;
  let start = -1;
  let end = count;
  let before = 0;
  let endY = -1;
  for (let i = 0; i < count; i++) {
    const h = heightOf(i);
    if (start < 0 && y + h > top) {
      start = i;
      before = y;
    }
    if (start >= 0 && end === count && y >= bottom) {
      end = i;
      endY = y;
    }
    y += h;
  }
  const total = y;
  if (start < 0) {
    // scrolled past the end (the list shrank since): show the last row
    start = count - 1;
    before = total - heightOf(count - 1);
  }
  if (endY < 0) endY = total;
  return { start, end, before, after: Math.max(0, total - endY), total };
}

/** Lists shorter than this are drawn whole: windowing earns its keep only on a long history */
export const VIRTUALIZE_OVER = 60;
