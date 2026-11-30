import type { OfficeItem } from '../shopTypes';
import { DESK_ITEMS } from './desk';
import { FURNITURE_ITEMS } from './furniture';
import { LIGHTING_ITEMS } from './lighting';
import { PETSSEASONAL_ITEMS } from './petsSeasonal';
import { PLANTS_ITEMS } from './plants';
import { REUSED_ITEMS } from './reused';
import { TECH_ITEMS } from './tech';
import { WALLART_ITEMS } from './wallArt';

export const V2_ITEMS: readonly OfficeItem[] = [
  ...PLANTS_ITEMS,
  ...LIGHTING_ITEMS,
  ...WALLART_ITEMS,
  ...FURNITURE_ITEMS,
  ...TECH_ITEMS,
  ...DESK_ITEMS,
  ...PETSSEASONAL_ITEMS,
  ...REUSED_ITEMS,
];
