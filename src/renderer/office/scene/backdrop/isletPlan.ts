import {
  ISLET_LANE_GAP,
  fitIsletOptions,
  inflateRect,
  ribbonPolys,
  settlePlacement,
  type IsletFitInput,
  type IsletPlacement,
} from './islet';
import { fitLanes, silhouette, type FitRoom, type FitView, type PlacedLane } from './laneFit';
import { STAGES, type LaneDef, type LaneWorld, type StageId } from './theme';
import type { VignetteDef } from './vignettes/types';
import type { Poly, Rect } from './zoneGeometry';
import { LayoutGate } from './zones';

export interface IsletPlan {
  /** Where the islet goes, with what the final lanes make of it (blocked, crossed, held) */
  placement: IsletPlacement;
  lanes: Record<StageId, PlacedLane>;
}

export interface IsletPlanInput {
  view: FitView;
  room: FitRoom;
  laneDefs: Record<StageId, LaneDef>;
  // Every vignette of the catalog: the scenes whose zones the islet would be in the way of.
  catalog: readonly VignetteDef[];
  // Px per design px of the islet at its nominal size.
  scale: number;
  avoid?: readonly Rect[];
  keepClear?: readonly Rect[];
}

export const MIN_LANE_RUN = 110;

// What a place is worth with the lanes fitted around it
export function planScore(p: IsletPlacement): number {
  return p.score - p.crossed * 1.5 - p.blocked * 0.8 + (p.held ? 0.3 : 0);
}

export function planIslet(input: IsletPlanInput): IsletPlan {
  const { view, room, laneDefs, catalog } = input;
  const sil = silhouette(view, room);
  const fit: IsletFitInput = {
    width: view.width,
    height: view.height,
    top: view.top,
    silhouette: sil,
    scale: input.scale,
    zonesByStage: {},
    ...(input.avoid ? { avoid: input.avoid } : {}),
    ...(input.keepClear ? { keepClear: input.keepClear } : {}),
  };
  const rect: Rect = { x0: 0, y0: view.top, x1: view.width, y1: view.height };
  const plain = fitLanes(view, room, laneDefs);
  const best: { plan: IsletPlan | null; score: number } = { plan: null, score: -Infinity };
  const judge = (option: IsletPlacement, lanes: Record<StageId, PlacedLane>) => {
    const worlds = {} as Record<StageId, LaneWorld>;
    for (const stage of STAGES) worlds[stage] = lanes[stage].world;
    const gate = new LayoutGate({ lanes: worlds, project: view.project, rect });
    const zonesByStage: Record<string, Poly[][]> = {};
    for (const def of catalog)
      (zonesByStage[def.stage] ??= []).push([...gate.footprint(def).ground]);
    const placement = settlePlacement(
      option,
      zonesByStage,
      ribbonPolys(worlds, laneDefs, view.project),
      sil,
    );
    const score = planScore(placement);
    if (score > best.score) {
      best.plan = { placement, lanes };
      best.score = score;
    }
  };
  for (const option of fitIsletOptions(fit)) {
    judge(option, plain);
    // (an islet beside the room, off the window, is in nobody's way)
    if (option.visible >= 1) {
      const around = fitLanes(view, room, laneDefs, undefined, [
        inflateRect(option.home, ISLET_LANE_GAP),
      ]);
      // (a lane pushed to a sliver of a run is a lane nobody sees: not worth the islet's clear sky)
      const shortest = Math.min(...STAGES.map((s) => around[s].chord));
      const before = Math.min(...STAGES.map((s) => plain[s].chord));
      if (shortest >= Math.min(MIN_LANE_RUN, before)) judge(option, around);
    }
  }
  return best.plan!;
}
