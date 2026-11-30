import { distanceToRect, type NavGrid, type Rect, type Vec2 } from './navGrid';

// A character can use an item from any walkable cell this close to its footprint.
export const USE_RADIUS = 0.9;

// Cells reachable from `start` (1 = reachable), or null when `start` has no walkable cell.
export function floodFrom(grid: NavGrid, start: Vec2): Uint8Array | null {
  return floodFromMany(grid, [start]);
}

export function floodFromMany(grid: NavGrid, starts: readonly Vec2[]): Uint8Array | null {
  const { cols, rows } = grid;
  const seen = new Uint8Array(cols * rows);
  const queue = new Int32Array(cols * rows);
  let head = 0;
  let tail = 0;
  let any = false;
  for (const start of starts) {
    const cell = grid.nearestWalkableCell(start);
    if (!cell) continue;
    const first = cell.row * cols + cell.col;
    if (seen[first]) {
      any = true;
      continue;
    }
    any = true;
    seen[first] = 1;
    queue[tail++] = first;
  }
  if (!any) return null;
  while (head < tail) {
    const idx = queue[head++] as number;
    const row = Math.floor(idx / cols);
    const col = idx - row * cols;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const c = col + dc;
        const r = row + dr;
        if (!grid.isWalkableCell(c, r)) continue;
        const n = r * cols + c;
        if (seen[n]) continue;
        // No corner cutting: a diagonal step needs both orthogonal neighbours open.
        if (
          dr !== 0 &&
          dc !== 0 &&
          (!grid.isWalkableCell(col + dc, row) || !grid.isWalkableCell(col, row + dr))
        ) {
          continue;
        }
        seen[n] = 1;
        queue[tail++] = n;
      }
    }
  }
  return seen;
}

export function pointReached(grid: NavGrid, seen: Uint8Array, p: Vec2, radius: number): boolean {
  const cell = grid.nearestWalkableCell(p);
  if (!cell) return false;
  const w = grid.cellToWorld(cell);
  if (Math.hypot(w.x - p.x, w.z - p.z) > radius) return false;
  return seen[cell.row * grid.cols + cell.col] === 1;
}

export function nearReached(grid: NavGrid, seen: Uint8Array, rect: Rect): boolean {
  const cs = grid.cellSize;
  const c0 = Math.max(0, Math.floor((rect.minX - USE_RADIUS) / cs));
  const c1 = Math.min(grid.cols - 1, Math.floor((rect.maxX + USE_RADIUS) / cs));
  const r0 = Math.max(0, Math.floor((rect.minZ - USE_RADIUS) / cs));
  const r1 = Math.min(grid.rows - 1, Math.floor((rect.maxZ + USE_RADIUS) / cs));
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      if (seen[row * grid.cols + col] !== 1) continue;
      if (distanceToRect((col + 0.5) * cs, (row + 0.5) * cs, rect) <= USE_RADIUS) return true;
    }
  }
  return false;
}

