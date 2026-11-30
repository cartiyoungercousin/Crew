// New scenes on the rails

import { ANYTIME, DAYTIME, NIGHT, M, actor, clip, emit, gone, move, pop, scene, set } from '../builders';
import type { Beat, VignetteDef } from '../types';

function run(duration: number, speed: number, smoke: { tints: string[]; alpha: number; n: number }): Beat[] {
  return [
    set('train', { x: -0.14 }),
    move('train', { x: 1.2 }, 0.5, duration - 2),
    clip('train', 'chug', 0.5, speed),
    emit(0.5, {
      sprite: 'puff',
      n: smoke.n,
      dur: duration - 3,
      from: { actor: 'train', dy: -40 },
      angle: [-110, -70],
      speed: [6, 12],
      life: [2, 3],
      size: [0.4, 0.7],
      grow: 0.4,
      wind: -8,
      tints: smoke.tints,
      alpha: smoke.alpha,
    }),
  ];
}

export const RAIL_SCENES: VignetteDef[] = [
  scene('train-express', 'common', 'rail', 22, [actor('train', M.train)], run(22, 1.9, { tints: ['#FFFFFF'], alpha: 0.55, n: 22 }), {
    presets: ANYTIME,
    mirror: true,
    note: 'The express rattles through quickly, leaving a long trail of smoke.',
  }),
  scene(
    'train-freight',
    'common',
    'rail',
    50,
    [actor('train', M.train, { tint: '#C99A6A' })],
    run(50, 0.7, { tints: ['#8E8579'], alpha: 0.55, n: 30 }),
    {
      presets: ['morning', 'golden'],
      mirror: true,
      note: 'A slow brown goods train pulls through with dark smoke.',
    },
  ),
  scene('train-night', 'uncommon', 'rail', 40, [actor('train', M.train)], run(40, 1, { tints: ['#CFD6EE'], alpha: 0.4, n: 26 }), {
    presets: NIGHT,
    mirror: true,
    note: 'The night train, its windows and headlamp lit, rolls through the dark.',
  }),
  scene(
    'train-waving-kids',
    'uncommon',
    'rail',
    40,
    [
      actor('train', M.train),
      actor('k0', [M.person, M.kid], { size: 1.2 }),
      actor('k1', [M.person, M.kid], { size: 1.2 }),
    ],
    [
      ...run(38, 1, { tints: ['#FFFFFF'], alpha: 0.5, n: 24 }),
      // two kids at the verge wave at the train as it goes by
      set('k0', { x: 0.52, lat: 0.55, s: 0.05, yaw: 90 }),
      set('k1', { x: 0.54, lat: 0.6, s: 0.05, yaw: 90 }),
      pop('k0', 6),
      pop('k1', 7),
      clip('k0', 'idle', 6),
      clip('k1', 'idle', 7),
      clip('k0', 'wave', 12),
      clip('k1', 'wave', 12.6),
      clip('k0', 'cheer', 20),
      clip('k1', 'cheer', 20.5),
      clip('k0', 'wave', 27),
      gone('k0', 34, 1.5),
      gone('k1', 35, 1.5),
    ],
    {
      presets: DAYTIME,
      mirror: true,
      note: 'Two kids stand by the track and wave at the train as it passes, then cheer.',
    },
  ),
  scene(
    'train-snow',
    'uncommon',
    'rail',
    42,
    [actor('train', M.train)],
    [
      ...run(42, 0.9, { tints: ['#FFFFFF'], alpha: 0.6, n: 28 }),
      emit(1, {
        sprite: 'flake',
        n: 50,
        dur: 38,
        from: { actor: 'train', dy: -10, spreadX: 60 },
        angle: [-160, -20],
        speed: [10, 30],
        life: [1.4, 2.4],
        gravity: 24,
        size: [0.7, 1.3],
        tints: ['#FFFFFF'],
        alpha: 0.95,
      }),
    ],
    {
      presets: ANYTIME,
      seasons: ['winter'],
      mirror: true,
      note: 'A train steams through the winter with snow swirling in its wake.',
    },
  ),
];
