// Built-in pieces: lighting (Cosmetics v2)

import type { ProcBuilder } from './kit';
import { LIGHTING_FLOOR_BUILDERS } from './lightingFloor';
import { LIGHTING_TABLE_BUILDERS } from './lightingTable';
import { LIGHTING_WALL_BUILDERS } from './lightingWall';

export const LIGHTING_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  ...LIGHTING_FLOOR_BUILDERS,
  ...LIGHTING_TABLE_BUILDERS,
  ...LIGHTING_WALL_BUILDERS,
};
