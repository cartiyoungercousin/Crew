import { ANYTIME, DAYTIME, emit, scene } from '../builders';
import type { Beat, VignetteDef } from '../types';

const drift = (
  at: number,
  dur: number,
  n: number,
  sprite: string,
  from: { sx: number; sy: number; spreadX?: number; spreadY?: number },
  angle: [number, number],
  speed: [number, number],
  tints: string[],
  extra: Partial<Parameters<typeof emit>[1]> = {},
): Beat =>
  emit(at, {
    sprite,
    n,
    dur,
    from,
    angle,
    speed,
    life: [8, 12],
    size: [0.8, 1.4],
    tints,
    alpha: 0.85,
    ...extra,
  });

const BUBBLES: Beat[] = [0, 5, 11].map((at, i) =>
  drift(
    at,
    7,
    9 - i,
    'bubble',
    { sx: 0.1 + i * 0.07, sy: 1.02, spreadX: 260 },
    [-100, -78],
    [24, 46],
    ['#FFFFFF', '#CFEAF7', '#F7D6E8', '#DDF5DD'],
    { life: [9, 13], size: [1, 2.1], sway: [14, 3.4], wind: 4, alpha: 0.8, gravity: -2 },
  ),
);

const WHIRL: Beat[] = [0, 2.5].map((at) =>
  emit(at, {
    sprite: 'leaf-a',
    n: 16,
    dur: 4,
    from: { sx: 0.7, sy: 0.96, spreadX: 70 },
    angle: [-112, -68],
    speed: [90, 170],
    life: [6, 9],
    gravity: 38,
    wind: -6,
    sway: [34, 2.2],
    spin: [-200, 200],
    size: [1.1, 1.8],
    tints: ['#E0906A', '#E8B04A', '#C96F4B', '#D9A877'],
    alpha: 0.92,
  }),
);

const FROST: Beat[] = Array.from({ length: 6 }, (_, i) =>
  emit(i * 3.2, {
    sprite: 'star4',
    n: 6,
    dur: 3,
    from: {
      sx: 0.1 + ((i * 0.37) % 0.8),
      sy: 0.18 + ((i * 0.23) % 0.5),
      spreadX: 380,
      spreadY: 220,
    },
    angle: [0, 0],
    speed: [0, 0],
    life: [1.8, 3],
    size: [0.5, 1.1],
    grow: 0.3,
    tints: ['#FFFFFF', '#DDEBFF', '#F3F8FF'],
    alpha: 0.95,
    rot: [0, 45],
  }),
);

// Morning sun: warm specks hanging in the light, rising a very little.
const MOTES: Beat[] = [0, 6, 12].map((at, i) =>
  drift(
    at,
    9,
    10,
    'dot',
    { sx: 0.55 + i * 0.12, sy: 0.3 + i * 0.1, spreadX: 300, spreadY: 260 },
    [-110, -70],
    [4, 11],
    ['#FFF1C4', '#FFE6A3', '#FFFFFF'],
    { life: [8, 12], size: [0.3, 0.7], sway: [9, 5.2], alpha: 0.7 },
  ),
);

export const SEASONAL_SCENES: VignetteDef[] = [
  scene('bubble-drift', 'common', 'sky', 22, [], BUBBLES, {
    presets: DAYTIME,
    seasons: ['spring', 'summer'],
    dry: true,
    note: 'Bubbles float up from the bottom of the window on a warm day, wobbling as they go.',
  }),
  scene('leaf-whirl', 'common', 'sky', 16, [], WHIRL, {
    presets: ANYTIME,
    seasons: ['autumn'],
    dry: true,
    note: 'A little whirlwind lifts a handful of autumn leaves and sets them down again.',
  }),
  scene('frost-sparkle', 'uncommon', 'sky', 22, [], FROST, {
    presets: ['morning', 'night'],
    seasons: ['winter'],
    note: 'Frost glitters: tiny stars wake and fade across the window on a cold morning or night.',
  }),
  scene('morning-motes', 'common', 'sky', 24, [], MOTES, {
    presets: ['morning'],
    dry: true,
    note: 'Specks of dust hang in the morning light and drift a little.',
  }),
];
