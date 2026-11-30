// What the first-person player sees of the house (Crew House C6): which levels are drawn and how
// much of each.

import type { Rect } from '@shared/home/geometry';

export type LevelDetail = 'full' | 'ceiling' | 'shell' | 'hidden';

export function levelDetails(
  levels: readonly number[],
  current: number,
  outside: boolean,
  nearWell = false,
): Map<number, LevelDetail> {
  const out = new Map<number, LevelDetail>();
  for (const level of levels) {
    if (outside) {
      // on a roof terrace (outside
      const top = Math.max(1, current);
      if (level < 0) out.set(level, 'hidden');
      // the floor slab of level 2 is the ceiling of the rooms on level 1, which are seen through
      // their windows
      else out.set(level, level <= top ? 'full' : level === top + 1 ? 'ceiling' : 'shell');
    } else {
      const d = level - current;
      let detail: LevelDetail = 'hidden';
      if (d === 0) detail = 'full';
      else if (Math.abs(d) === 1) detail = nearWell ? 'full' : d > 0 ? 'ceiling' : 'shell';
      else if (d === 2 && nearWell) detail = 'ceiling';
      out.set(level, detail);
    }
  }
  return out;
}

export function nearWell(x: number, z: number, wells: readonly Rect[], reach = 6): boolean {
  return wells.some(
    (r) => x >= r.minX - reach && x <= r.maxX + reach && z >= r.minZ - reach && z <= r.maxZ + reach,
  );
}

export function isOutside(
  x: number,
  z: number,
  level: number,
  indoor: ReadonlyMap<number, readonly Rect[]>,
  margin = 0.15,
): boolean {
  const rects = indoor.get(level);
  if (!rects) return true;
  return !rects.some(
    (r) =>
      x >= r.minX - margin && x <= r.maxX + margin && z >= r.minZ - margin && z <= r.maxZ + margin,
  );
}
