import type { ProcBuilder } from './kit';
import { DESK_BUILDERS } from './desk';
import { FURNITURE_BUILDERS } from './furniture';
import { LIGHTING_BUILDERS } from './lighting';
import { PETSSEASONAL_BUILDERS } from './petsSeasonal';
import { PLANTS_BUILDERS } from './plants';
import { TECH_BUILDERS } from './tech';
import { WALLART_BUILDERS } from './wallArt';

export const PROCEDURAL_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  ...PLANTS_BUILDERS,
  ...LIGHTING_BUILDERS,
  ...WALLART_BUILDERS,
  ...FURNITURE_BUILDERS,
  ...TECH_BUILDERS,
  ...DESK_BUILDERS,
  ...PETSSEASONAL_BUILDERS,
};

export type { ItemMotion, ProcBuilder, ProcBuilt, ProcCtx } from './kit';
