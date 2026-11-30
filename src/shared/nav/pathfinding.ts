import type { NavGrid, Vec2 } from './navGrid';

export interface PathResult {
  found: boolean;
  reachedTarget: boolean;
  waypoints: Vec2[];
  length: number;
}

export interface FindPathOptions {
  smooth?: boolean;
  cost?: Float32Array;
  snapRadius?: number;
}

const SQRT2 = Math.SQRT2;
// dx, dz, step cost, and whether the move is diagonal.
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];
const STEP = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2];

export class Pathfinder {
  private readonly cols: number;
  private readonly rows: number;
  private readonly g: Float64Array;
  private readonly f: Float64Array;
  private readonly parent: Int32Array;
  private readonly seen: Uint32Array;
  private readonly closed: Uint32Array;
  private readonly heap: Int32Array;
  private readonly heapPos: Int32Array;
  private heapSize = 0;
  private generation = 0;

  constructor(readonly grid: NavGrid) {
    const n = grid.cols * grid.rows;
    this.cols = grid.cols;
    this.rows = grid.rows;
    this.g = new Float64Array(n);
    this.f = new Float64Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heap = new Int32Array(n);
    this.heapPos = new Int32Array(n);
  }

  find(from: Vec2, to: Vec2, opts: FindPathOptions = {}): PathResult {
    const grid = this.grid;
    const startCell = grid.nearestWalkableCell(from);
    const goalCell = grid.nearestWalkableCell(to);
    if (!startCell || !goalCell) {
      return {
        found: false,
        reachedTarget: false,
        waypoints: [{ x: from.x, z: from.z }],
        length: 0,
      };
    }
    const cols = this.cols;
    const start = startCell.row * cols + startCell.col;
    const goal = goalCell.row * cols + goalCell.col;
    const cost = opts.cost;

    const reached = this.search(start, goal, to, cost);
    const endIndex = reached ? goal : this.bestClosed;
    const cells = this.reconstruct(start, endIndex);

    // World points: exact start, centres of the cells in between, and the end
    const points: Vec2[] = [{ x: from.x, z: from.z }];
    // A start that sits inside a blocked cell first steps to the centre of its nearest open cell
    const startOpen = grid.isWalkable(from);
    for (let i = startOpen ? 1 : 0; i < cells.length - 1; i++) {
      points.push(grid.indexToWorld(cells[i]));
    }
    const endCentre = grid.indexToWorld(endIndex);
    let reachedTarget = false;
    if (reached) {
      if (grid.isWalkable(to)) {
        // the target is walkable: finish exactly on it (it lies inside the goal cell).
        points.push({ x: to.x, z: to.z });
        reachedTarget = true;
      } else {
        points.push(endCentre);
        const snap = opts.snapRadius ?? 0.9;
        if (snap > 0 && Math.hypot(to.x - endCentre.x, to.z - endCentre.z) <= snap) {
          points.push({ x: to.x, z: to.z });
          reachedTarget = true;
        }
      }
    } else if (cells.length > 1 || !startOpen) {
      points.push(endCentre);
    }

    let waypoints = points;
    if (opts.smooth !== false) {
      const saved: number[] = [];
      if (cost) {
        for (const c of cells) {
          if (cost[c] > 0 && cost[c] !== Infinity) {
            saved.push(c, cost[c]);
            cost[c] = 0;
          }
        }
      }
      waypoints = this.smooth(points, cost);
      for (let i = 0; i < saved.length; i += 2) cost![saved[i]] = saved[i + 1];
    }
    return { found: true, reachedTarget, waypoints, length: polylineLength(waypoints) };
  }

  private bestClosed = 0;

  private search(
    start: number,
    goal: number,
    target: Vec2,
    cost: Float32Array | undefined,
  ): boolean {
    const { grid, cols, rows, g, f, parent, seen, closed } = this;
    const blocked = grid.blocked;
    const gen = ++this.generation;
    const goalCol = goal % cols;
    const goalRow = (goal - goalCol) / cols;
    this.heapSize = 0;

    g[start] = 0;
    parent[start] = -1;
    seen[start] = gen;
    f[start] = octile(start % cols, Math.floor(start / cols), goalCol, goalRow);
    this.push(start);

    this.bestClosed = start;
    let bestDist = Infinity;
    const cs = grid.cellSize;

    while (this.heapSize > 0) {
      const cur = this.pop();
      if (cur === goal) return true;
      closed[cur] = gen;
      const col = cur % cols;
      const row = (cur - col) / cols;

      // Track the closest explored cell to the true target for the unreachable fallback.
      const ex = (col + 0.5) * cs - target.x;
      const ez = (row + 0.5) * cs - target.z;
      const d2 = ex * ex + ez * ez;
      if (
        d2 < bestDist - 1e-12 ||
        (Math.abs(d2 - bestDist) <= 1e-12 && g[cur] < g[this.bestClosed])
      ) {
        bestDist = d2;
        this.bestClosed = cur;
      }

      const gCur = g[cur];
      for (let k = 0; k < 8; k++) {
        const nc = col + DX[k];
        const nr = row + DZ[k];
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const ni = nr * cols + nc;
        if (blocked[ni] === 1 || closed[ni] === gen) continue;
        let extra = 0;
        if (cost) {
          extra = cost[ni];
          if (extra === Infinity) continue;
        }
        if (k >= 4) {
          // Diagonal: both orthogonal neighbours must be open, or we would clip a corner
          const a = row * cols + nc;
          const b = nr * cols + col;
          if (blocked[a] === 1 || blocked[b] === 1) continue;
          if (cost && (cost[a] === Infinity || cost[b] === Infinity)) continue;
        }
        const ng = gCur + STEP[k] + extra;
        if (seen[ni] !== gen) {
          seen[ni] = gen;
          g[ni] = ng;
          parent[ni] = cur;
          f[ni] = ng + octile(nc, nr, goalCol, goalRow);
          this.push(ni);
        } else if (ng < g[ni]) {
          g[ni] = ng;
          parent[ni] = cur;
          f[ni] = ng + octile(nc, nr, goalCol, goalRow);
          this.siftUp(this.heapPos[ni]);
        }
      }
    }
    return false;
  }

  private reconstruct(start: number, end: number): number[] {
    const out: number[] = [];
    for (let i = end; i !== -1; i = this.parent[i]) {
      out.push(i);
      if (i === start) break;
    }
    out.reverse();
    return out;
  }

  private smooth(points: Vec2[], avoid?: Float32Array): Vec2[] {
    if (points.length <= 2) return points;
    const grid = this.grid;
    const out: Vec2[] = [points[0]];
    let anchor = 0;
    const last = points.length - 1;
    while (anchor < last) {
      let j = last;
      while (j > anchor + 1 && !grid.hasLineOfSight(points[anchor], points[j], avoid)) j--;
      out.push(points[j]);
      anchor = j;
    }
    return out;
  }

  private push(node: number): void {
    const i = this.heapSize++;
    this.heap[i] = node;
    this.heapPos[node] = i;
    this.siftUp(i);
  }

  private pop(): number {
    const heap = this.heap;
    const top = heap[0];
    const last = heap[--this.heapSize];
    if (this.heapSize > 0) {
      heap[0] = last;
      this.heapPos[last] = 0;
      this.siftDown(0);
    }
    return top;
  }

  private siftUp(i: number): void {
    const { heap, heapPos, f } = this;
    const node = heap[i];
    const key = f[node];
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pn = heap[p];
      if (f[pn] <= key) break;
      heap[i] = pn;
      heapPos[pn] = i;
      i = p;
    }
    heap[i] = node;
    heapPos[node] = i;
  }

  private siftDown(i: number): void {
    const { heap, heapPos, f } = this;
    const size = this.heapSize;
    const node = heap[i];
    const key = f[node];
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && f[heap[c + 1]] < f[heap[c]]) c++;
      if (f[heap[c]] >= key) break;
      heap[i] = heap[c];
      heapPos[heap[i]] = i;
      i = c;
    }
    heap[i] = node;
    heapPos[node] = i;
  }
}

function octile(c0: number, r0: number, c1: number, r1: number): number {
  const dx = Math.abs(c0 - c1);
  const dz = Math.abs(r0 - r1);
  return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
}

export function polylineLength(points: readonly Vec2[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }
  return len;
}

const finders = new WeakMap<NavGrid, Pathfinder>();

export function findPath(grid: NavGrid, from: Vec2, to: Vec2, opts?: FindPathOptions): PathResult {
  let pf = finders.get(grid);
  if (!pf) {
    pf = new Pathfinder(grid);
    finders.set(grid, pf);
  }
  return pf.find(from, to, opts);
}
