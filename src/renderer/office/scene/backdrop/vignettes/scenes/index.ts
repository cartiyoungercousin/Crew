// the scenes written in code (the JSON files hold the first set). One list, in file order.

import type { VignetteDef } from '../types';
import { PATH_SCENES } from './path';
import { POND_SCENES } from './water';
import { RAIL_SCENES } from './rail';
import { ROAD_SCENES } from './road';
import { RUNWAY_SCENES } from './runway';
import { SEASONAL_SCENES } from './seasonal';
import { SKY_SCENES } from './sky';

export const CODE_SCENES: readonly VignetteDef[] = [
  ...SKY_SCENES,
  ...SEASONAL_SCENES,
  ...ROAD_SCENES,
  ...PATH_SCENES,
  ...POND_SCENES,
  ...RAIL_SCENES,
  ...RUNWAY_SCENES,
];
