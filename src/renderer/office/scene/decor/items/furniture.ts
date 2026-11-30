// Built-in pieces: furniture (Cosmetics v2)

import type { ProcBuilder } from './kit';
import { FURNITURE_RUG_BUILDERS } from './furnitureRugs';
import { FURNITURE_SEATING_BUILDERS } from './furnitureSeating';
import { FURNITURE_STORAGE_BUILDERS } from './furnitureStorage';
import { FURNITURE_TABLE_BUILDERS } from './furnitureTables';

export const FURNITURE_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  ...FURNITURE_RUG_BUILDERS,
  ...FURNITURE_SEATING_BUILDERS,
  ...FURNITURE_STORAGE_BUILDERS,
  ...FURNITURE_TABLE_BUILDERS,
};
