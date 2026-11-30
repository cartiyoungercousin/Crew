// Built-in pieces: tech and desk toys (Cosmetics v2)

import type { ProcBuilder } from './kit';
import { DEVICE_BUILDERS } from './techDevices';
import { FEATURE_BUILDERS } from './techFeature';
import { TOY_BUILDERS } from './techToys';

export const TECH_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  ...TOY_BUILDERS,
  ...DEVICE_BUILDERS,
  ...FEATURE_BUILDERS,
};
