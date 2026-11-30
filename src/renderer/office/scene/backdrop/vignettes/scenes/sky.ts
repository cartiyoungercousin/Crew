// New scenes in the sky

import type { Season } from '../../motion';
import {
  ANYTIME,
  DAYTIME,
  NIGHT,
  M,
  actor,
  clip,
  each,
  emit,
  loop,
  move,
  scene,
  set,
} from '../builders';
import type { Beat, VignetteDef } from '../types';

function flock(
  prefix: string,
  n: number,
  model: string,
  size: number,
  duration: number,
  flap: number,
  spread = 0.55,
  behind = 0.3,
): { actors: ReturnType<typeof actor>[]; beats: Beat[] } {
  const actors = each(n, (i) => actor(`${prefix}${i}`, model, { size }));
  const beats = each(n, (i): Beat[] => {
    const rank = (i + 1) >> 1;
    const side = i % 2 === 1 ? -1 : 1;
    const id = `${prefix}${i}`;
    return [
      set(id, { x: -0.07, along: -behind * rank, lat: side * spread * rank, y: -0.05 * rank }),
      move(id, { x: 1.09 }, 0, duration - 2),
      clip(id, 'flap', i * 0.17, flap),
      loop(id, { bob: [0.1, 3 + i * 0.1] }),
    ];
  }).flat();
  return { actors, beats };
}

function wander(
  id: string,
  start: [number, number, number],
  points: [number, number, number][],
  t0: number,
  step: number,
): Beat[] {
  const beats: Beat[] = [set(id, { x: start[0], lat: start[1], y: start[2] })];
  points.forEach(([x, lat, y], i) => beats.push(move(id, { x, lat, y }, t0 + i * step, step, 'inOut')));
  return beats;
}

const geese = flock('g', 7, 'proc:goose', 1.5, 42, 0.8, 0.6, 0.34);
const swallows = flock('s', 8, 'proc:bird', 0.65, 26, 0.45, 0.35, 0.18);

const butterfly = (i: number) => `proc:butterfly${['', '-b', '-c'][i % 3]}`;
const WANDER = [
  { t0: 0.5, step: 6.5, path: [[0.2, 0.7, 0.35], [0.36, -0.5, 0.1], [0.55, 0.55, 0.5], [0.74, -0.45, 0.2], [0.95, 0.4, 0.4], [1.1, -0.3, 0.2]] },
  { t0: 4, step: 7, path: [[0.16, -0.7, 0.2], [0.34, 0.5, 0.5], [0.5, -0.3, 0.15], [0.7, 0.7, 0.4], [0.9, -0.6, 0.3], [1.1, 0.2, 0.1]] },
  { t0: 8, step: 7.5, path: [[0.22, 0.2, 0.55], [0.4, 0.8, 0.2], [0.58, -0.6, 0.45], [0.76, 0.3, 0.1], [0.93, -0.4, 0.5], [1.1, 0.5, 0.2]] },
  { t0: 11, step: 8, path: [[0.18, -0.4, 0.3], [0.33, 0.6, 0.55], [0.52, -0.7, 0.2], [0.68, 0.1, 0.5], [0.88, 0.7, 0.15], [1.1, -0.5, 0.35]] },
] as const;
const wander4 = WANDER.map((w, i) =>
  wander(
    `f${i}`,
    [-0.06 - i * 0.01, w.path[0]![1] * -1, w.path[0]![2]],
    w.path.map((p) => [...p] as [number, number, number]),
    w.t0,
    w.step,
  ),
);

const bats = each(4, (i) => {
  const id = `b${i}`;
  const flit = (n: number): Beat[] =>
    each(n, (j) =>
      move(
        id,
        { x: -0.05 + ((j + 1) * 1.15) / n, lat: Math.sin(j * 2.3 + i * 1.7) * 0.9, y: Math.cos(j * 1.9 + i) * 0.25 },
        j * (20 / n) + i * 0.8,
        20 / n,
        'inOut',
      ),
    );
  return [set(id, { x: -0.06, lat: -0.6 + i * 0.4, y: 0 }), clip(id, 'flap', i * 0.2, 0.9), ...flit(9)];
});

// Streaks of a meteor shower: [at, sx, sy, angle]
const METEORS: [number, number, number, number][] = [
  [0.5, 0.12, 0.1, 18],
  [3.2, 0.5, 0.06, 24],
  [5.4, 0.28, 0.2, 14],
  [8.6, 0.74, 0.1, 28],
  [11.0, 0.4, 0.14, 20],
  [13.8, 0.86, 0.22, 30],
  [16.2, 0.2, 0.08, 16],
];

function gust(
  sprite: string,
  n: number,
  tints: string[],
  size: [number, number],
  alpha: number,
  gravity: number,
): Beat[] {
  return [0, 3.5].map((at, k) =>
    emit(at, {
      sprite,
      n: Math.round(n / (k + 1.4)),
      dur: 9 - k * 2,
      from: { sx: -0.03, sy: 0.35, spreadY: 640, spreadX: 20 },
      angle: [-8, 22],
      speed: [90, 190],
      life: [7, 10],
      gravity,
      wind: 12,
      sway: [18, 2.6],
      spin: [-120, 120],
      size,
      tints,
      alpha,
    }),
  );
}

const SEASONAL_GUSTS: { season: Season; id: string; note: string; beats: Beat[] }[] = [
  {
    season: 'spring',
    id: 'blossom-gust',
    note: 'A gust of wind blows cherry blossom petals across the window.',
    beats: gust('petal', 46, ['#F29BB2', '#F7B3C4', '#FFFFFF', '#EFA3B8'], [1.1, 1.8], 0.9, 5),
  },
  {
    season: 'autumn',
    id: 'leaf-gust',
    note: 'A gust of wind sweeps autumn leaves across the window.',
    beats: gust('leaf-a', 38, ['#E0906A', '#E8B04A', '#C96F4B', '#D9A877'], [1.1, 1.7], 0.92, 7),
  },
  {
    season: 'winter',
    id: 'snow-gust',
    note: 'A flurry of snow blows across the window.',
    beats: gust('flake', 70, ['#FFFFFF', '#E8F0FF'], [0.9, 1.7], 1, 4),
  },
];

export const SKY_SCENES: VignetteDef[] = [
  scene('geese-v', 'common', 'sky', 44, geese.actors, geese.beats, {
    presets: DAYTIME,
    seasons: ['spring', 'autumn'],
    mirror: true,
    weight: 2,
    note: 'Seven geese fly across in a V, in spring and autumn (the migrations).',
  }),
  scene(
    'swallows',
    'common',
    'sky',
    28,
    swallows.actors,
    swallows.beats,
    {
      presets: ['morning', 'golden'],
      seasons: ['spring', 'summer'],
      mirror: true,
      note: 'A loose bunch of small birds dart across at the ends of the day.',
    },
  ),
  scene(
    'helicopter',
    'uncommon',
    'sky',
    44,
    [
      actor('heli', 'proc:helicopter', {
        size: 1.3,
        lights: [
          { at: [0, 1.3, -1.5], color: '#F28B82', size: 0.1, blink: 1.2 },
          { at: [0, 0.35, 0.2], color: '#FFFDF6', size: 0.09, blink: 1.2 },
        ],
      }),
    ],
    [
      set('heli', { x: -0.08, pitch: -6, y: 0.1 }),
      clip('heli', 'fly'),
      loop('heli', { bob: [0.06, 2.4], wobble: [1.5, 3.1] }),
      move('heli', { x: 0.5 }, 0, 16, 'out'),
      move('heli', { pitch: 3 }, 12, 3, 'inOut'),
      move('heli', { pitch: -8 }, 24, 2.5, 'inOut'),
      move('heli', { x: 1.1 }, 24, 18, 'in'),
    ],
    {
      presets: ANYTIME,
      mirror: true,
      note: 'A little helicopter flies in, hovers for a few seconds as if looking at something, and flies on (nav lights blink at night).',
    },
  ),
  scene(
    'parachute-parcel',
    'uncommon',
    'sky',
    34,
    [actor('chute', 'proc:parachute', { size: 1.1 })],
    [
      set('chute', { x: 0.3, y: 3.2, s: 0.05 }),
      move('chute', { s: 1 }, 0.3, 2, 'overshoot'),
      clip('chute', 'sway'),
      move('chute', { x: 0.62, y: 0.3 }, 1, 28, 'inOut'),
      move('chute', { s: 0.05 }, 28.5, 4, 'in'),
    ],
    {
      presets: DAYTIME,
      dry: true,
      mirror: true,
      note: 'A parcel on a parachute drifts down through the sky and disappears into the clouds.',
    },
  ),
  scene(
    'butterflies',
    'common',
    'sky',
    58,
    each(4, (i) => actor(`f${i}`, butterfly(i), { size: 1.7 })),
    [
      ...wander4.flat(),
      ...each(4, (i) => clip(`f${i}`, 'flap', i * 0.3, 0.8 + i * 0.05)),
    ],
    {
      presets: DAYTIME,
      seasons: ['spring', 'summer', 'autumn'],
      dry: true,
      mirror: true,
      note: 'Four butterflies flutter across, drifting up and down.',
    },
  ),
  scene(
    'bats',
    'uncommon',
    'sky',
    24,
    each(4, (i) => actor(`b${i}`, 'proc:bat', { size: 1.5 })),
    bats.flat(),
    {
      presets: NIGHT,
      seasons: ['spring', 'summer', 'autumn'],
      dry: true,
      mirror: true,
      note: 'Four bats flit across the night sky, changing direction all the time.',
    },
  ),
  scene(
    'meteor-shower',
    'rare',
    'sky',
    22,
    [],
    METEORS.map(([at, sx, sy, angle]) =>
      emit(at, {
        sprite: 'streak',
        n: 1,
        from: { sx, sy },
        angle: [angle, angle],
        speed: [560, 700],
        life: [1.4, 1.7],
        size: [1.1, 1.7],
        tints: ['#FFFDF6'],
        alpha: 1,
        rot: [angle, angle],
      }),
    ),
    {
      presets: NIGHT,
      dry: true,
      note: 'A meteor shower: seven shooting stars in twenty seconds. A treat.',
    },
  ),
  scene(
    'lanterns-festival',
    'rare',
    'sky',
    74,
    [],
    [0, 7, 14, 22, 30].map((at, i) =>
      emit(at, {
        sprite: 'lantern',
        n: 7,
        dur: 10,
        from: { sx: i % 2 === 0 ? 0.14 : 0.86, sy: 1, spreadX: 340 },
        angle: [-99, -81],
        speed: [13, 22],
        life: [26, 36],
        sway: [10, 5.5],
        wind: i % 2 === 0 ? 3 : -3,
        size: [0.75, 1.2],
        alpha: 0.95,
        rot: [0, 0],
      }),
    ),
    {
      presets: NIGHT,
      seasons: ['autumn', 'winter'],
      dry: true,
      note: 'The lantern festival: dozens of paper lanterns rise into the autumn and winter nights.',
    },
  ),
  scene(
    'balloon-glow',
    'rare',
    'sky',
    90,
    [actor('balloon', M.balloon)],
    [
      set('balloon', { x: -0.08 }),
      move('balloon', { x: 1.08 }, 0, 88),
      loop('balloon', { bob: [0.22, 7], wobble: [1.4, 6] }),
      clip('balloon', 'float'),
      clip('balloon', 'burn', 14),
      clip('balloon', 'float', 18),
      clip('balloon', 'burn', 46),
      clip('balloon', 'float', 50),
    ],
    {
      presets: NIGHT,
      dry: true,
      big: true,
      mirror: true,
      note: 'A hot-air balloon drifts across the night with its burner glowing now and then.',
    },
  ),
  scene(
    'blimp-night',
    'uncommon',
    'sky',
    100,
    [actor('blimp', M.blimp)],
    [
      set('blimp', { x: -0.1 }),
      move('blimp', { x: 1.1 }, 0, 98),
      loop('blimp', { bob: [0.15, 8] }),
      clip('blimp', 'fly'),
    ],
    {
      presets: NIGHT,
      big: true,
      mirror: true,
      note: 'The blimp floats across the night with its beacon and window lights on.',
    },
  ),
  scene(
    'paper-plane-race',
    'common',
    'sky',
    26,
    [
      actor('p0', 'proc:paper-plane', { size: 1.3 }),
      actor('p1', 'proc:paper-plane', { size: 1.1 }),
    ],
    [
      set('p0', { x: -0.06, lat: -0.3 }),
      move('p0', { x: 1.08 }, 0, 23),
      loop('p0', { bob: [0.5, 4.2], wobble: [16, 2.1] }),
      set('p1', { x: -0.12, lat: 0.5, y: -0.2 }),
      move('p1', { x: 1.1 }, 0, 24),
      loop('p1', { bob: [0.4, 3.6], wobble: [20, 1.8] }),
    ],
    {
      presets: DAYTIME,
      dry: true,
      mirror: true,
      note: 'Two paper planes race each other across the sky, the smaller one wobbling more.',
    },
  ),
  ...SEASONAL_GUSTS.map((g) =>
    scene(g.id, 'common', 'sky', 24, [], g.beats, {
      presets: ANYTIME,
      seasons: [g.season],
      dry: g.season !== 'winter',
      note: g.note,
    }),
  ),
];
