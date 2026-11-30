// Cosmetics v2 catalog: reused. See shopTypes.ts `defineItems`.

import { defineItems, type OfficeItem } from '../shopTypes';

export const REUSED_ITEMS: readonly OfficeItem[] = [
  ...defineItems('extras', []),
];
