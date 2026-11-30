// Door leaves that fit their doorway (Crew House).

import { Vector3 } from 'three';
import type { ModulePart } from '../world/ModuleLibrary';

export interface Opening {
  left: number;
  right: number;
  head: number;
  sill: number;
}

export function nominalOpening(width: number): Opening {
  const half = width / 2 - 0.05;
  return { left: -half, right: half, head: 2.1, sill: 0.01 };
}

// The leaf goes this far into the jambs and the head: a closed door has no line of light round it.
export const OVERLAP = 0.003;
export const UNDER = 0.004;

/** Call `see` with every triangle of the parts, in the module's frame */
function eachTriangle(
  parts: readonly ModulePart[],
  see: (a: Vector3, b: Vector3, c: Vector3) => void,
): void {
  const v = [new Vector3(), new Vector3(), new Vector3()] as const;
  for (const part of parts) {
    const pos = part.geometry.getAttribute('position');
    if (!pos) continue;
    const index = part.geometry.getIndex();
    const n = index ? index.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      v.forEach((p, k) =>
        p.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(part.matrix),
      );
      see(v[0], v[1], v[2]);
    }
  }
}

const spread = (a: number, b: number, c: number): number => Math.max(a, b, c) - Math.min(a, b, c);

export function measureOpening(parts: readonly ModulePart[], width: number): Opening {
  const nominal = nominalOpening(width);
  const out = { left: -Infinity, right: Infinity, head: Infinity, sill: -Infinity };
  const FLAT = 0.002;
  eachTriangle(parts, (a, b, c) => {
    if (Math.min(a.z, b.z, c.z) > 0.02 || Math.max(a.z, b.z, c.z) < -0.02) return;
    const y0 = Math.min(a.y, b.y, c.y);
    const y1 = Math.max(a.y, b.y, c.y);
    if (spread(a.x, b.x, c.x) < FLAT && y0 < 1.2 && y1 > 0.8) {
      // a jamb's face
      if (a.x < 0) out.left = Math.max(out.left, a.x);
      else out.right = Math.min(out.right, a.x);
    }
    if (y1 - y0 < FLAT && Math.min(a.x, b.x, c.x) < 0.2 && Math.max(a.x, b.x, c.x) > -0.2) {
      if (a.y > 1.5) out.head = Math.min(out.head, a.y);
      else if (a.y < 0.4) out.sill = Math.max(out.sill, a.y);
    }
  });
  // (anything far off the nominal opening is not a jamb: keep the nominal side)
  const near = (v: number, want: number): number => (Math.abs(v - want) < 0.15 ? v : want);
  return {
    left: near(out.left, nominal.left),
    right: near(out.right, nominal.right),
    head: near(out.head, nominal.head),
    sill: near(out.sill, nominal.sill),
  };
}

export interface LeafBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** A leaf's own size in its module's frame */
export function leafBox(parts: readonly ModulePart[]): LeafBox | null {
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  eachTriangle(parts, (...t) => {
    for (const p of t) {
      box.x0 = Math.min(box.x0, p.x);
      box.x1 = Math.max(box.x1, p.x);
      box.y0 = Math.min(box.y0, p.y);
      box.y1 = Math.max(box.y1, p.y);
    }
  });
  return box.x1 - box.x0 > 0.2 && box.y1 - box.y0 > 0.5 ? box : null;
}

export function leafSpan(o: Opening, which: 'single' | 'left' | 'right'): LeafBox {
  const mid = (o.left + o.right) / 2;
  return {
    x0: which === 'right' ? mid : o.left - OVERLAP,
    x1: which === 'left' ? mid : o.right + OVERLAP,
    y0: o.sill + UNDER,
    y1: o.head + OVERLAP,
  };
}
