export interface Vec2 {
  x: number;
  y: number;
}

export type Poly = readonly Vec2[];

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const MIN_OVERLAP_PX = 4;

export function hull(points: readonly Vec2[]): Vec2[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Vec2, a: Vec2, b: Vec2) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0)
      lower.pop();
    lower.push(q);
  }
  const upper: Vec2[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0)
      upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export function clipToRect(poly: Poly, r: Rect): Vec2[] {
  const edges: [(p: Vec2) => number][] = [
    [(p) => p.x - r.x0],
    [(p) => r.x1 - p.x],
    [(p) => p.y - r.y0],
    [(p) => r.y1 - p.y],
  ];
  let out: Vec2[] = [...poly];
  for (const [inside] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i]!;
      const b = input[(i + 1) % input.length]!;
      const da = inside(a);
      const db = inside(b);
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    if (out.length === 0) return out;
  }
  return out;
}

export function polyArea(poly: Poly): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

export function containsPoint(poly: Poly, p: Vec2, slack = 0): boolean {
  if (poly.length < 3) return false;
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const c = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / len;
    if (Math.abs(c) <= slack) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

export function overlapDepth(a: Poly, b: Poly): number {
  if (a.length < 3 || b.length < 3) return 0;
  let depth = Infinity;
  let gap = 0;
  let separated = false;
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      let nx = -(q.y - p.y);
      let ny = q.x - p.x;
      const len = Math.hypot(nx, ny);
      if (len < 1e-9) continue;
      nx /= len;
      ny /= len;
      let aMin = Infinity;
      let aMax = -Infinity;
      for (const v of a) {
        const d = v.x * nx + v.y * ny;
        if (d < aMin) aMin = d;
        if (d > aMax) aMax = d;
      }
      let bMin = Infinity;
      let bMax = -Infinity;
      for (const v of b) {
        const d = v.x * nx + v.y * ny;
        if (d < bMin) bMin = d;
        if (d > bMax) bMax = d;
      }
      const o = Math.min(aMax, bMax) - Math.max(aMin, bMin);
      if (o <= 0) {
        separated = true;
        if (o < gap) gap = o;
      } else if (o < depth) depth = o;
    }
  }
  if (separated) return gap;
  return depth === Infinity ? 0 : depth;
}

// Do any two polygons (one from each list) overlap by at least `min` px?
export function polysOverlap(
  a: readonly Poly[],
  b: readonly Poly[],
  min = MIN_OVERLAP_PX,
): boolean {
  for (const p of a) for (const q of b) if (overlapDepth(p, q) >= min) return true;
  return false;
}
