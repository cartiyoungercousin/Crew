// how busy the background is, in ONE place.

import type { Rarity } from './vignettes/types';

export interface RarityClock {
  every: readonly [number, number];
  first: readonly [number, number];
}

export interface BackdropTuning {
  clocks: Readonly<Record<Rarity, RarityClock>>;
  maxActive: number;
  rarePerDay: number;
  quietMaxSeconds: number;
  quietPullTo: number;
  recent: number;
  retrySeconds: number;
  // Small ambient life that is always there (life.ts, islet.ts). Counts are sprites in one batch
  // each.
  life: {
    butterflies: number;
    bats: number;
    /** Dragonflies over the islet's pool on summer days */
    dragonflies: number;
    glints: number;
    mist: number;
  };
}

export const TUNING: BackdropTuning = {
  clocks: {
    // was 30-90 s, first after 6-18 s
    common: { every: [14, 40], first: [3, 8] },
    // was 3-8 min, first after 45-110 s
    uncommon: { every: [70, 170], first: [15, 40] },
    // was 45-120 min, first after 10-30 min
    rare: { every: [1200, 3000], first: [240, 600] },
  },
  maxActive: 3,
  rarePerDay: 6,
  quietMaxSeconds: 10,
  quietPullTo: 2,
  recent: 4,
  retrySeconds: 3,
  life: { butterflies: 4, bats: 4, dragonflies: 2, glints: 8, mist: 9 },
};

const NEVER: RarityClock = { every: [1e9, 1e9], first: [1e9, 1e9] };

export const TUNING_QUIET: BackdropTuning = {
  ...TUNING,
  clocks: { common: NEVER, uncommon: NEVER, rare: NEVER },
  quietMaxSeconds: 0,
};

export const TUNING_BEFORE: BackdropTuning = {
  ...TUNING,
  clocks: {
    common: { every: [30, 90], first: [6, 18] },
    uncommon: { every: [180, 480], first: [45, 110] },
    rare: { every: [2700, 7200], first: [600, 1800] },
  },
  maxActive: 2,
  rarePerDay: 3,
  quietMaxSeconds: 0,
  recent: 3,
  retrySeconds: 4,
};
