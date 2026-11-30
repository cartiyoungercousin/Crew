// A walkability grid over the office floor

// A point on the floor plane.
export interface Vec2 {
  x: number;
  z: number;
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CellCoord {
  col: number;
  row: number;
}

export interface NavGridOptions {
  // Floor extent along x (the floor spans 0..width).
  width: number;
  depth: number;
  /** Edge length of one cell in world units. Default 0.25. */
  cellSize?: number;
  agentRadius?: number;
  clearance?: number;
  /** Furniture footprints that block walking */
  obstacles?: readonly Rect[];
}

export const DEFAULT_CELL_SIZE = 0.25;
export const DEFAULT_AGENT_RADIUS = 0.2;

export function distanceToRect(x: number, z: number, r: Rect): number {
  const dx = Math.max(r.minX - x, 0, x - r.maxX);
  const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
  return Math.hypot(dx, dz);
}

export function rectsOverlap(a: Rect, b: Rect, eps = 1e-9): boolean {
  return (
    a.minX < b.maxX - eps && a.maxX > b.minX + eps && a.minZ < b.maxZ - eps && a.maxZ > b.minZ + eps
  );
}

export class NavGrid {
  readonly width: number;
  readonly depth: number;
  readonly cellSize: number;
  readonly agentRadius: number;
  readonly clearance: number;
  readonly cols: number;
  readonly rows: number;
  readonly blocked: Uint8Array;
  private obstacleList: Rect[] = [];

  constructor(opts: NavGridOptions) {
    this.width = opts.width;
    this.depth = opts.depth;
    this.cellSize = opts.cellSize ?? DEFAULT_CELL_SIZE;
    this.agentRadius = opts.agentRadius ?? DEFAULT_AGENT_RADIUS;
    this.clearance =
      opts.clearance ?? Math.max(this.agentRadius, this.cellSize * Math.SQRT1_2 + 1e-6);
    this.cols = Math.max(1, Math.ceil(this.width / this.cellSize - 1e-9));
    this.rows = Math.max(1, Math.ceil(this.depth / this.cellSize - 1e-9));
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.setObstacles(opts.obstacles ?? []);
  }

  get obstacles(): readonly Rect[] {
    return this.obstacleList;
  }

  setObstacles(obstacles: readonly Rect[]): void {
    this.obstacleList = obstacles.map((o) => ({ ...o }));
    const { cols, rows, cellSize: cs, clearance } = this;
    this.blocked.fill(0);
    // Keep the walking centre away from the four walls.
    for (let row = 0; row < rows; row++) {
      const z = (row + 0.5) * cs;
      for (let col = 0; col < cols; col++) {
        const x = (col + 0.5) * cs;
        if (
          x < clearance ||
          x > this.width - clearance ||
          z < clearance ||
          z > this.depth - clearance
        ) {
          this.blocked[row * cols + col] = 1;
        }
      }
    }
    for (const o of this.obstacleList) {
      const c0 = Math.max(0, Math.floor((o.minX - clearance) / cs));
      const c1 = Math.min(cols - 1, Math.floor((o.maxX + clearance) / cs));
      const r0 = Math.max(0, Math.floor((o.minZ - clearance) / cs));
      const r1 = Math.min(rows - 1, Math.floor((o.maxZ + clearance) / cs));
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          if (distanceToRect((col + 0.5) * cs, (row + 0.5) * cs, o) < clearance) {
            this.blocked[row * cols + col] = 1;
          }
        }
      }
    }
  }

  worldToCell(p: Vec2): CellCoord {
    return { col: Math.floor(p.x / this.cellSize), row: Math.floor(p.z / this.cellSize) };
  }

  cellToWorld(cell: CellCoord): Vec2 {
    return { x: (cell.col + 0.5) * this.cellSize, z: (cell.row + 0.5) * this.cellSize };
  }

  indexToWorld(index: number): Vec2 {
    const row = Math.floor(index / this.cols);
    return { x: (index - row * this.cols + 0.5) * this.cellSize, z: (row + 0.5) * this.cellSize };
  }

  cellIndex(col: number, row: number): number {
    return row * this.cols + col;
  }

  inBounds(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.cols && row < this.rows;
  }

  isWalkableCell(col: number, row: number): boolean {
    return (
      col >= 0 &&
      row >= 0 &&
      col < this.cols &&
      row < this.rows &&
      this.blocked[row * this.cols + col] === 0
    );
  }

  /** True when the cell under this world point is walkable */
  isWalkable(p: Vec2): boolean {
    return this.isWalkableCell(Math.floor(p.x / this.cellSize), Math.floor(p.z / this.cellSize));
  }

  /** The walkable cell nearest to a world point (the point's own cell if walkable), or null if none */
  nearestWalkableCell(p: Vec2): CellCoord | null {
    const cs = this.cellSize;
    const c0 = Math.min(this.cols - 1, Math.max(0, Math.floor(p.x / cs)));
    const r0 = Math.min(this.rows - 1, Math.max(0, Math.floor(p.z / cs)));
    if (this.isWalkable(p)) return { col: c0, row: r0 };
    const maxRing = Math.max(this.cols, this.rows);
    let best: CellCoord | null = null;
    let bestD2 = Infinity;
    for (let k = 0; k <= maxRing; k++) {
      // Every cell in ring k or beyond is at least (k - 1) * cs away, so stop once we beat that.
      if (best && Math.sqrt(bestD2) <= (k - 1) * cs) break;
      for (let row = r0 - k; row <= r0 + k; row++) {
        const edgeRow = row === r0 - k || row === r0 + k;
        const step = edgeRow || k === 0 ? 1 : 2 * k;
        for (let col = c0 - k; col <= c0 + k; col += step) {
          if (!this.isWalkableCell(col, row)) continue;
          const dx = (col + 0.5) * cs - p.x;
          const dz = (row + 0.5) * cs - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = { col, row };
          }
        }
      }
    }
    return best;
  }

  nearestWalkable(p: Vec2): Vec2 | null {
    if (this.isWalkable(p)) return { x: p.x, z: p.z };
    const cell = this.nearestWalkableCell(p);
    return cell ? this.cellToWorld(cell) : null;
  }

  hasLineOfSight(a: Vec2, b: Vec2, avoid?: Float32Array): boolean {
    const open = (col: number, row: number): boolean =>
      this.isWalkableCell(col, row) && (!avoid || avoid[row * this.cols + col] === 0);
    const cs = this.cellSize;
    const gx0 = a.x / cs;
    const gz0 = a.z / cs;
    const gx1 = b.x / cs;
    const gz1 = b.z / cs;
    let cx = Math.floor(gx0);
    let cz = Math.floor(gz0);
    const ex = Math.floor(gx1);
    const ez = Math.floor(gz1);
    if (!open(cx, cz)) return false;
    if (cx === ex && cz === ez) return true;
    const dx = gx1 - gx0;
    const dz = gz1 - gz0;
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    let tMaxX = dx > 0 ? (cx + 1 - gx0) / dx : dx < 0 ? (gx0 - cx) / -dx : Infinity;
    let tMaxZ = dz > 0 ? (cz + 1 - gz0) / dz : dz < 0 ? (gz0 - cz) / -dz : Infinity;
    const limit = Math.abs(ex - cx) + Math.abs(ez - cz) + 2;
    for (let i = 0; i < limit && (cx !== ex || cz !== ez); i++) {
      const diff = tMaxX - tMaxZ;
      if (Math.abs(diff) < 1e-9) {
        // Passing exactly through a cell corner: both side cells must be open too.
        if (!open(cx + stepX, cz) || !open(cx, cz + stepZ)) {
          return false;
        }
        cx += stepX;
        cz += stepZ;
        tMaxX += tDeltaX;
        tMaxZ += tDeltaZ;
      } else if (diff < 0) {
        cx += stepX;
        tMaxX += tDeltaX;
      } else {
        cz += stepZ;
        tMaxZ += tDeltaZ;
      }
      if (!open(cx, cz)) return false;
    }
    return cx === ex && cz === ez;
  }
}
