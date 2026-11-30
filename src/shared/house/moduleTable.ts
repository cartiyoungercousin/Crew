// Floor-to-floor height in metres: slab 0.2 + clear height 3.0. Level n sits at 3.2 * n.
export const FLOOR_HEIGHT = 3.2;
export const SLAB_THICKNESS = 0.2;
export const CLEAR_HEIGHT = 3.0;

export const WALL_MODULES = [
  { id: 'wall2', width: 2 },
  { id: 'wall1', width: 1 },
  { id: 'wall05', width: 0.5 },
  { id: 'wall025', width: 0.25 },
] as const;
export type WallModuleId = (typeof WALL_MODULES)[number]['id'];

export const DOOR_MODULES = {
  /** A single door: 1 m module, 0.9 m clear */
  d100: { width: 1, clear: 0.9, exteriorOnly: false },
  d200: { width: 2, clear: 1.9, exteriorOnly: false },
  a100: { width: 1, clear: 1, exteriorOnly: false },
  a200: { width: 2, clear: 2, exteriorOnly: false },
  // Garage roll-up door; exterior only.
  g300: { width: 3, clear: 3, exteriorOnly: true },
} as const;
export type DoorModuleId = keyof typeof DOOR_MODULES;
export const DOOR_MODULE_IDS = Object.keys(DOOR_MODULES) as DoorModuleId[];

export const WINDOW_MODULES = {
  w100: { width: 1, sill: 0.9, head: 2.2, floorToCeiling: false },
  w150: { width: 1.5, sill: 0.9, head: 2.2, floorToCeiling: false },
  w200: { width: 2, sill: 0.9, head: 2.2, floorToCeiling: false },
  w300: { width: 3, sill: 0.9, head: 2.2, floorToCeiling: false },
  f200: { width: 2, sill: 0, head: 2.6, floorToCeiling: true },
  f300: { width: 3, sill: 0, head: 2.6, floorToCeiling: true },
} as const;
export type WindowModuleId = keyof typeof WINDOW_MODULES;
export const WINDOW_MODULE_IDS = Object.keys(WINDOW_MODULES) as WindowModuleId[];

export const CONNECTOR_MODULES = {
  // 16 risers x 0.2, 15 treads x 0.283; a 1.0 m landing at both ends.
  stairStraight: { kind: 'stairs', w: 1.25, d: 4.25, landing: 1.0 },
  stairU: { kind: 'stairs', w: 2.75, d: 3.0, landing: 1.0 },
  elevator: { kind: 'elevator', w: 2.0, d: 2.0, landing: 1.2 },
} as const;
export type ConnectorModuleId = keyof typeof CONNECTOR_MODULES;
export const CONNECTOR_MODULE_IDS = Object.keys(CONNECTOR_MODULES) as ConnectorModuleId[];

export const STAIR_COST_M = 4.25 * 1.3;
export const WALK_SPEED_MPS = 1.4;
export const ELEVATOR_BASE_COST_M = 3 * WALK_SPEED_MPS;
export const ELEVATOR_LEVEL_COST_M = 1.5 * WALK_SPEED_MPS;

/** Facade styles are the tier ids (one facade set per tier) */
export const FACADE_STYLES = ['cottage', 'house', 'villa', 'tower', 'skyscraper'] as const;
export type FacadeStyleId = (typeof FACADE_STYLES)[number];

/** roof kinds. `terrace` is a walkable roof that is also an outdoor room. */
export const ROOF_KINDS = ['gable', 'hip', 'flat', 'terrace'] as const;
export type RoofKind = (typeof ROOF_KINDS)[number];

export const FLOOR_TEMPLATES = ['office', 'game', 'garden', 'residential', 'gym'] as const;
export type FloorTemplate = (typeof FLOOR_TEMPLATES)[number];

export function openingWidth(module: string): number | null {
  if (module in DOOR_MODULES) return DOOR_MODULES[module as DoorModuleId].width;
  if (module in WINDOW_MODULES) return WINDOW_MODULES[module as WindowModuleId].width;
  return null;
}
