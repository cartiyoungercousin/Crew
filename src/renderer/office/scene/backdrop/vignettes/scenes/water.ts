// New scenes on the pond

import {
  ANYTIME,
  DAYTIME,
  NIGHT,
  M,
  actor,
  clip,
  each,
  emit,
  gone,
  loop,
  move,
  pop,
  ripples,
  scene,
  set,
  splash,
} from '../builders';
import type { Beat, VignetteDef } from '../types';

const across = (x: number): number => -0.34 + ((x - 0.1) / 0.8) * 1.68;

function afloat(id: string, props: Parameters<typeof set>[1], end: number): Beat[] {
  return [set(id, { ...props, s: 0.05 }), pop(id, 0.3, 1.4), gone(id, end - 3, 2.8)];
}

export const POND_SCENES: VignetteDef[] = [
  scene(
    'swans',
    'common',
    'pond',
    58,
    [actor('w0', 'proc:swan', { size: 1.1 }), actor('w1', 'proc:swan', { size: 1.05 })],
    [
      ...afloat('w0', { x: across(0.18), lat: -0.35 }, 58),
      ...afloat('w1', { x: across(0.14), lat: 0.35 }, 58),
      move('w0', { x: across(0.82) }, 1, 52),
      move('w1', { x: across(0.78) }, 1, 52),
      // midway they glide close together and a little cloud of hearts rises
      move('w0', { lat: -0.1 }, 22, 6, 'inOut'),
      move('w1', { lat: 0.1 }, 22, 6, 'inOut'),
      move('w0', { lat: -0.35 }, 36, 6, 'inOut'),
      move('w1', { lat: 0.35 }, 36, 6, 'inOut'),
      clip('w0', 'glide', 1),
      clip('w1', 'glide', 1.7),
      loop('w0', { bob: [0.008, 2.8] }, 1),
      loop('w1', { bob: [0.008, 3.1] }, 1),
      ripples('w0', 1.5, 48, 9),
      ripples('w1', 2, 48, 9),
      emit(27, {
        sprite: 'heart',
        n: 6,
        dur: 6,
        from: { actor: 'w0', dy: -34, spreadX: 30 },
        angle: [-110, -70],
        speed: [8, 16],
        life: [2.2, 3.2],
        sway: [5, 2.2],
        size: [0.7, 1.1],
        tints: ['#F5B5C8', '#F28B82', '#FFFDF6'],
        alpha: 0.9,
        rot: [-12, 12],
      }),
    ],
    { presets: DAYTIME, mirror: true, note: 'A pair of swans glide across the pond; halfway they drift close and hearts rise.' },
  ),
  scene(
    'paper-boats',
    'common',
    'pond',
    54,
    each(3, (i) => actor(`b${i}`, 'proc:paper-boat', { size: 1.3 })),
    [
      ...each(3, (i): Beat[] => {
        const id = `b${i}`;
        return [
          ...afloat(id, { x: across(0.14 - i * 0.02), lat: [-0.4, 0, 0.4][i]! }, 54),
          move(id, { x: across(0.86 - i * 0.04) }, 1 + i * 1.4, 48 - i * 4),
          loop(id, { bob: [0.01, 2.2 + i * 0.4], wobble: [7, 2.4 + i * 0.3] }, 1),
          ripples(id, 2, 46, 8, 0.4),
        ];
      }).flat(),
    ],
    { presets: DAYTIME, mirror: true, note: 'Three paper boats drift across the pond at their own pace, rocking.' },
  ),
  scene(
    'kayaks',
    'common',
    'pond',
    48,
    [actor('k0', 'proc:kayak', { size: 1.2 }), actor('k1', 'proc:kayak-b', { size: 1.2 })],
    [
      ...afloat('k0', { x: across(0.1), lat: -0.25 }, 48),
      ...afloat('k1', { x: across(0.04), lat: 0.3 }, 48),
      move('k0', { x: across(0.9) }, 1, 44),
      move('k1', { x: across(0.84) }, 1.6, 44),
      clip('k0', 'paddle', 1),
      clip('k1', 'paddle', 1.9, 0.9),
      loop('k0', { bob: [0.008, 2.4] }, 1),
      loop('k1', { bob: [0.008, 2.7] }, 1),
      ripples('k0', 1.5, 42, 12),
      ripples('k1', 2, 42, 12),
    ],
    { presets: DAYTIME, mirror: true, note: 'Two kayakers paddle across the pond side by side, the double paddles dipping.' },
  ),
  scene(
    'fisher-rowboat',
    'uncommon',
    'pond',
    64,
    [actor('boat', 'proc:rowboat', { size: 1.25 })],
    [
      ...afloat('boat', { x: across(0.1) }, 64),
      move('boat', { x: 0.5 }, 1, 11, 'out'),
      clip('boat', 'fish', 1),
      loop('boat', { bob: [0.012, 3.1], wobble: [1.6, 4.2] }, 1),
      move('boat', { x: across(0.9) }, 42, 20, 'in'),
      ripples('boat', 2, 10, 5),
      ripples('boat', 44, 14, 6),
      // a fish jumps beside the boat
      splash(31, { actor: 'boat', dy: 4, spreadX: 50 }, 14),
      ripples('boat', 31, 2, 4, 0.55),
      splash(36.5, { actor: 'boat', dy: 4, spreadX: 50 }, 8),
    ],
    {
      presets: DAYTIME,
      mirror: true,
      note: 'A fisherman rows out, drops his line and waits; a fish jumps nearby; he rows home.',
    },
  ),
  scene(
    'duckling-train',
    'common',
    'pond',
    56,
    [
      actor('mum', 'proc:duck', { size: 0.9 }),
      ...each(4, (i) => actor(`d${i}`, 'proc:duck', { size: 0.5 })),
    ],
    [
      // the whole family stays on the water: the mother starts well inside the pond with the
      // ducklings close behind
      ...afloat('mum', { x: across(0.1) }, 56),
      move('mum', { x: across(0.9) }, 1, 51),
      clip('mum', 'waddle', 1, 0.5),
      loop('mum', { bob: [0.012, 2.6] }, 1),
      ripples('mum', 1.5, 48, 8),
      ...each(4, (i): Beat[] => {
        const id = `d${i}`;
        return [
          ...afloat(id, { x: across(0.1), along: -0.17 * (i + 1), lat: (i % 2 === 0 ? 1 : -1) * 0.07 }, 56),
          move(id, { x: across(0.9) }, 1, 51),
          clip(id, 'waddle', 1 + i * 0.2, 0.7),
          loop(id, { bob: [0.008, 1.8 + i * 0.2] }, 1),
          ripples(id, 2, 46, 3, 0.35),
        ];
      }).flat(),
    ],
    { presets: DAYTIME, mirror: true, note: 'A mother duck leads four ducklings across the pond in single file.' },
  ),
  scene(
    'whale-spout',
    'uncommon',
    'pond',
    40,
    [actor('whale', M.whale)],
    [
      // (under the water it is not drawn at all: a whale a unit down shows below the pond in the
      // sky)
      set('whale', { x: 0.5, y: -0.25, s: 0 }),
      move('whale', { y: 0, s: 1 }, 2, 2.5, 'out'),
      clip('whale', 'swim', 2),
      move('whale', { x: 0.62 }, 2, 28, 'inOut'),
      ...[6, 14, 22].map((at) =>
        emit(at, {
          sprite: 'drop',
          n: 12,
          dur: 1,
          from: { actor: 'whale', dy: -18, spreadX: 6 },
          angle: [-105, -75],
          speed: [60, 100],
          life: [0.9, 1.4],
          gravity: 150,
          size: [0.6, 1],
          tints: ['#FFFFFF'],
          alpha: 0.9,
        }),
      ),
      ...[6, 14, 22].map((at) =>
        emit(at, {
          sprite: 'puff',
          n: 4,
          dur: 1.2,
          from: { actor: 'whale', dy: -26 },
          angle: [-110, -70],
          speed: [8, 16],
          life: [1.2, 1.8],
          size: [0.3, 0.55],
          grow: 0.6,
          tints: ['#FFFFFF'],
          alpha: 0.5,
        }),
      ),
      ripples('whale', 3, 26, 9, 0.5),
      move('whale', { y: -0.25, s: 0 }, 33, 3, 'in'),
    ],
    {
      presets: DAYTIME,
      mirror: true,
      note: 'A whale rises, blows three spouts as it swims slowly across, and dives again.',
    },
  ),
  scene(
    'sail-race',
    'uncommon',
    'pond',
    68,
    [actor('s0', M.sailboat, { variant: 'sky' }), actor('s1', M.sailboat, { variant: 'mint' })],
    [
      set('s0', { x: across(0.14), lat: -0.28, s: 0.05 }),
      set('s1', { x: across(0.04), lat: 0.28, s: 0.05 }),
      pop('s0', 0.3, 1.4),
      pop('s1', 1.5, 1.4),
      move('s0', { x: across(0.9) }, 1, 62),
      move('s1', { x: across(0.9) }, 1.6, 56, 'inOut'),
      clip('s0', 'sail', 1),
      clip('s1', 'sail', 1.6),
      loop('s0', { bob: [0.02, 3], wobble: [3, 4.2] }, 1),
      loop('s1', { bob: [0.02, 2.6], wobble: [3.4, 3.8] }, 1),
      ripples('s0', 2, 58, 12),
      ripples('s1', 2.6, 54, 12),
      gone('s0', 63, 3),
      gone('s1', 62, 3),
    ],
    {
      presets: DAYTIME,
      mirror: true,
      note: 'Two sailboats race across the pond; the one that started behind slowly overtakes.',
    },
  ),
  scene(
    'moonlit-sail',
    'uncommon',
    'pond',
    70,
    [actor('boat', M.sailboat)],
    [
      ...afloat('boat', { x: across(0.1) }, 70),
      move('boat', { x: across(0.9) }, 1, 64),
      clip('boat', 'sail', 1),
      loop('boat', { bob: [0.02, 3.2], wobble: [2.6, 4.4] }, 1),
      ripples('boat', 2, 60, 12, 0.35),
      emit(2, {
        sprite: 'star4',
        n: 40,
        dur: 62,
        from: { actor: 'boat', dy: 4, spreadX: 120, spreadY: 14 },
        angle: [0, 0],
        speed: [0, 0],
        life: [0.8, 1.4],
        size: [0.35, 0.65],
        tints: ['#FFF6D8', '#F3EFE0'],
        alpha: 0.85,
        rot: [0, 0],
      }),
    ],
    {
      presets: NIGHT,
      mirror: true,
      note: 'A sailboat with its lamps lit glides over the moonlit pond, sparkles on the water.',
    },
  ),
  scene(
    'lantern-boats',
    'uncommon',
    'pond',
    58,
    each(4, (i) =>
      actor(`l${i}`, 'proc:paper-boat', {
        size: 1.3,
        lights: [{ at: [0, 0.3, 0], color: '#FFD98A', size: 0.12 }],
      }),
    ),
    [
      ...each(4, (i): Beat[] => {
        const id = `l${i}`;
        return [
          ...afloat(id, { x: across(0.14 - i * 0.015), lat: [-0.42, -0.14, 0.14, 0.42][i]! }, 58),
          move(id, { x: across(0.86 - i * 0.03) }, 1 + i * 1.8, 50),
          loop(id, { bob: [0.01, 2.2 + i * 0.35], wobble: [6, 2.5 + i * 0.3] }, 1),
          ripples(id, 2, 50, 6, 0.3),
        ];
      }).flat(),
    ],
    {
      presets: NIGHT,
      dry: true,
      mirror: true,
      note: 'Four little paper boats with candles inside float across the dark water.',
    },
  ),
  scene(
    'rain-ducks',
    'common',
    'pond',
    50,
    each(3, (i) => actor(`d${i}`, 'proc:duck', { size: 0.8 })),
    [
      ...each(3, (i): Beat[] => {
        const id = `d${i}`;
        return [
          ...afloat(id, { x: across(0.2 - i * 0.03), lat: [-0.4, 0, 0.4][i]! }, 50),
          move(id, { x: across(0.78 - i * 0.04) }, 1, 44),
          clip(id, 'waddle', 1, 0.5),
          loop(id, { bob: [0.012, 2.4 + i * 0.3] }, 1),
          ripples(id, 1.5, 42, 10, 0.5),
        ];
      }).flat(),
    ],
    { presets: ANYTIME, wet: 'rain', mirror: true, note: 'Three ducks paddle happily in the rain.' },
  ),
];
