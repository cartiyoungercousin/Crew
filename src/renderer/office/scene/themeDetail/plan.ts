// The plan of a theme's shell for one room

import type { RoomTheme } from '@shared/roomStyle/themes';
import type { OfficeLayout } from '../deskLayout';
import { wallReservations } from '../decorSlots';
import { wallOpenings, wallRuns } from '../wallTrim';
import { Parts, type Glow, type Tagged } from './parts';
import { buildShell, type ShellFacts } from './shellAssemblies';
import { shellStyleOf, paletteOf, type ShellStyle } from './shellStyles';
import { surfacesFor } from './surfaceStyles';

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
