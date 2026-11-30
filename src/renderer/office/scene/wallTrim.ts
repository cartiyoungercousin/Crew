// The wall trim of the office room as plain data

import type { OfficeLayout } from './deskLayout';

// window opening: sill and head height on the x = 0 wall, and its width (along z).
export const WINDOW_Y0 = 0.95;
export const WINDOW_Y1 = 2.15;
export const WINDOW_WIDTH = 1.4;
export const WAINSCOT_HEIGHT = 0.9;
export const DOOR_HEIGHT = 1.92;

export const RAIL_Y = WAINSCOT_HEIGHT + 0.01;
export const RAIL_HEIGHT = 0.045;
export const RAIL_DEPTH = 0.085;
export const BASEBOARD_HEIGHT = 0.09;
export const BASEBOARD_DEPTH = 0.07;
export const CASING_WIDTH = 0.075;
export const CASING_DEPTH = 0.095;

export type TrimKind = 'rail' | 'baseboard' | 'casing-side' | 'casing-head';

export interface TrimSegment {
  kind: TrimKind;
  /** `z0` runs along x (the wall with the door); `x0` runs along z (the wall with the windows) */
  wall: 'z0' | 'x0';
  /** span along the wall */
  from: number;
  to: number;
  y0: number;
  y1: number;
  depth: number;
}

export function doorSpan(layout: Pick<OfficeLayout, 'door'>): { from: number; to: number } {
  return { from: layout.door.x - layout.door.w / 2, to: layout.door.x + layout.door.w / 2 };
}

export interface SideOpening {
  wall: 'z0' | 'x0';
  from: number;
  to: number;
}

export function wallRuns(
  from: number,
  to: number,
  openings: readonly { from: number; to: number }[],
  margin = CASING_WIDTH,
): { from: number; to: number }[] {
  const sorted = [...openings].sort((a, b) => a.from - b.from);
  const out: { from: number; to: number }[] = [];
  let at = from;
  for (const o of sorted) {
    const gap = o.from - margin;
    if (gap > at) out.push({ from: at, to: gap });
    at = Math.max(at, o.to + margin);
  }
  if (to > at) out.push({ from: at, to });
  return out;
}

// the openings of one wall: the front door on `z0`, then the side doors that cut this wall.
export function wallOpenings(
  layout: Pick<OfficeLayout, 'door'> & { sideDoors?: readonly SideOpening[] },
  wall: 'z0' | 'x0',
): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  if (wall === 'z0') out.push(doorSpan(layout));
  for (const d of layout.sideDoors ?? []) if (d.wall === wall) out.push({ from: d.from, to: d.to });
  return out;
}

export function wallTrim(
  layout: Pick<OfficeLayout, 'width' | 'depth' | 'door'> & { sideDoors?: readonly SideOpening[] },
): TrimSegment[] {
  const { width: W, depth: D } = layout;
  const out: TrimSegment[] = [];
  const rail = (wall: 'z0' | 'x0', from: number, to: number): void => {
    if (to - from < 0.02) return;
    out.push({
      kind: 'rail',
      wall,
      from,
      to,
      y0: RAIL_Y - RAIL_HEIGHT / 2,
      y1: RAIL_Y + RAIL_HEIGHT / 2,
      depth: RAIL_DEPTH,
    });
  };
  const baseboard = (wall: 'z0' | 'x0', from: number, to: number): void => {
    if (to - from < 0.02) return;
    out.push({
      kind: 'baseboard',
      wall,
      from,
      to,
      y0: 0,
      y1: BASEBOARD_HEIGHT,
      depth: BASEBOARD_DEPTH,
    });
  };

  const top = DOOR_HEIGHT + CASING_WIDTH;
  for (const wall of ['z0', 'x0'] as const) {
    const length = wall === 'z0' ? W : D;
    const openings = wallOpenings(layout, wall);
    for (const run of wallRuns(0.01, length - 0.01, openings)) rail(wall, run.from, run.to);
    for (const run of wallRuns(0, length, openings)) baseboard(wall, run.from, run.to);
    // The casing: a post on each side down to the floor and a head over the opening
    for (const o of openings) {
      out.push({
        kind: 'casing-side',
        wall,
        from: o.from - CASING_WIDTH,
        to: o.from,
        y0: 0,
        y1: top,
        depth: CASING_DEPTH,
      });
      out.push({
        kind: 'casing-side',
        wall,
        from: o.to,
        to: o.to + CASING_WIDTH,
        y0: 0,
        y1: top,
        depth: CASING_DEPTH,
      });
      out.push({
        kind: 'casing-head',
        wall,
        from: o.from - CASING_WIDTH,
        to: o.to + CASING_WIDTH,
        y0: DOOR_HEIGHT,
        y1: top,
        depth: CASING_DEPTH,
      });
    }
  }
  return out;
}
