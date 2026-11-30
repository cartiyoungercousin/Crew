// The plan of a theme's shell for one room

import type { RoomTheme } from '@shared/roomStyle/themes';
import type { OfficeLayout } from '../deskLayout';
import { wallReservations } from '../decorSlots';
import { wallOpenings, wallRuns } from '../wallTrim';
import { Parts, extentsOf, type Glow, type Tagged } from './parts';
import { WALL_T, buildShell, type ShellFacts } from './shellAssemblies';
import { shellStyleOf, paletteOf, type ShellStyle } from './shellStyles';
import { WALL_H, surfacesFor } from './surfaceStyles';

export interface ShellPlan {
  style: ShellStyle;
  parts: Tagged[];
  glows: Glow[];
  palette: Record<string, string>;
  ownPanelling: boolean;
}

export function shellFactsOf(layout: OfficeLayout): ShellFacts {
  const res = wallReservations(layout);
  const counter = layout.furniture.find((f) => f.kind === 'coffeeCounter' && f.position.z < 0.5);
  return {
    width: layout.width,
    depth: layout.depth,
    baseWidth: layout.baseWidth,
    baseDepth: layout.baseDepth,
    windows: layout.windows,
    door: layout.door,
    sideDoors: layout.sideDoors,
    reserved: { z0: res.z0, x0: res.x0 },
    counter: counter ? counter.position.x : null,
    against: layout.furniture
      .filter((f) => f.footprint && f.footprint.minZ < 0.7 && f.footprint.maxX > 0)
      .map((f) => ({ from: f.footprint!.minX - 0.1, to: f.footprint!.maxX + 0.1 })),
  };
}

// the shell of a theme in a room.
export function planShell(theme: RoomTheme, facts: ShellFacts): ShellPlan {
  const style = shellStyleOf(theme.id);
  const P = new Parts();
  buildShell(P, facts, style);
  const surfaces = surfacesFor(theme);
  const own = surfaces.panelling !== null;
  if (surfaces.panelling && surfaces.panelling !== 'none') {
    // the panelling: a run along each wall between the doors, as the kit's tiles ran
    P.zone = 'panel';
    P.tier = 0;
    for (const wall of ['z0', 'x0'] as const) {
      const len = wall === 'z0' ? facts.width : facts.depth;
      for (const run of wallRuns(0.05, len, wallOpenings(facts, wall), 0))
        P.panel(wall, run.from, run.to);
    }
  }
  return {
    style,
    parts: P.list,
    glows: P.glows,
    palette: paletteOf(theme, style),
    ownPanelling: own,
  };
}

export interface OutlinePoint {
  x: number;
  y: number;
  z: number;
}

export function roomOutline(
  room: { width: number; depth: number },
  plan: Pick<ShellPlan, 'parts'> | null,
): OutlinePoint[] {
  const { width: W, depth: D } = room;
  const out: OutlinePoint[] = [];
  // the two walls (room.ts buildWalls)
  for (const y of [0, WALL_H])
    out.push({ x: -WALL_T, y, z: -WALL_T }, { x: -WALL_T, y, z: D }, { x: W, y, z: -WALL_T });
  if (!plan) return out;
  const EPS = 1e-3;
  for (const { part } of plan.parts) {
    const e = extentsOf(part);
    if (!e) continue;
    const inside =
      e.x0 >= -EPS &&
      e.z0 >= -EPS &&
      e.x1 <= W + EPS &&
      e.z1 <= D + EPS &&
      e.y1 <= WALL_H + EPS &&
      e.y0 >= -EPS;
    if (inside) continue;
    for (const x of [e.x0, e.x1])
      for (const y of [e.y0, e.y1]) for (const z of [e.z0, e.z1]) out.push({ x, y, z });
  }
  return out;
}
