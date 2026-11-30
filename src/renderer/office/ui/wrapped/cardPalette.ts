// The colours of the card in its two looks

import type { CardTheme } from './wrappedState';

export interface CardPalette {
  /** The metal, top left to bottom right */
  bgFrom: string;
  bgTo: string;
  corner: string;
  ink: string;
  ink2: string;
  accent: string;
  accentSoft: string;
  output: string;
  cached: string;
  onAccent: string;
  well: string;
  pin: string;
  // how strongly the mug shows behind the text (0 to 1).
  mug: number;

  grain: number;
  sheen: number;
  sheenLight: string;
  sheenDark: string;
  rimBright: number;
  rimDark: number;
  lit: string;
  cast: string;
  castSoft: string;
  cut: string;
  lip: string;
  pocketWall: string;
  pocketFloor: string;
  // the coin round the portrait.
  coinBright: string;
  coinDark: string;
  polish: readonly [string, string, string];
  polishAccent: readonly [string, string, string];
}

export const PALETTES: Readonly<Record<CardTheme, CardPalette>> = {
  light: {
    bgFrom: '#f3e8d8',
    bgTo: '#e0d0b9',
    corner: '#b7a48c',
    ink: '#4a3b32', // --c-text
    ink2: '#67554a', // --c-text-2
    accent: '#f08a5d',
    accentSoft: '#f3ab88',
    output: '#e8c547', // --accent-butter
    cached: '#b39a7d',
    onAccent: '#4a3b32',
    well: '#efe2cf',
    pin: '#f6ecdf',
    mug: 0.3,
    grain: 0.42,
    sheen: 0.62,
    sheenLight: '255, 253, 248',
    sheenDark: '110, 82, 58',
    rimBright: 1,
    rimDark: 0.5,
    lit: 'rgba(255, 255, 255, 0.95)',
    cast: 'rgba(92, 66, 46, 0.34)',
    castSoft: 'rgba(92, 66, 46, 0.16)',
    cut: 'rgba(92, 66, 46, 0.42)',
    lip: 'rgba(255, 255, 255, 0.85)',
    pocketWall: '#b9a48a',
    pocketFloor: '#e4d6c2',
    coinBright: '#fffaf0',
    coinDark: '#b89c7c',
    polish: ['#6d5546', '#3d2e26', '#5a463a'],
    polishAccent: ['#f7a079', '#dd6f42', '#ee8a5f'],
  },
  dark: {
    bgFrom: '#43352d',
    bgTo: '#1a1310',
    corner: '#0b0705',
    ink: '#fbf1e1', // --env-wall
    ink2: '#cdb9a3',
    accent: '#f59a72',
    accentSoft: '#b9694a',
    output: '#e8c547', // --accent-butter
    cached: '#8d755d',
    onAccent: '#3f3029', // --c-primary-text
    well: '#4a382d',
    pin: '#46352a',
    mug: 0.24,
    grain: 0.3,
    sheen: 0.34,
    sheenLight: '255, 222, 194',
    sheenDark: '6, 3, 2',
    rimBright: 0.8,
    rimDark: 0.75,
    lit: 'rgba(255, 238, 214, 0.55)',
    cast: 'rgba(5, 2, 1, 0.62)',
    castSoft: 'rgba(5, 2, 1, 0.3)',
    cut: 'rgba(5, 2, 1, 0.72)',
    lip: 'rgba(255, 226, 192, 0.24)',
    pocketWall: '#0d0806',
    pocketFloor: '#211812',
    coinBright: '#e9c9a0',
    coinDark: '#5b4230',
    polish: ['#fffaf1', '#e6d3b9', '#f8ead6'],
    polishAccent: ['#ffb591', '#ee8154', '#fba27b'],
  },
};

export const CARD_FONT =
  '"Figtree Variable", Figtree, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
