import type { ProcBuilder } from './kit';
import { PETS_BUILDERS } from './petsSeasonalPets';
import { SEASON_BUILDERS } from './petsSeasonalSeason';

export const PETSSEASONAL_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  ...PETS_BUILDERS,
  ...SEASON_BUILDERS,
};
