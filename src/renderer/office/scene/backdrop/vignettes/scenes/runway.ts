// New scenes on the runway

import { ANYTIME, DAYTIME, NIGHT, M, actor, clip, each, emit, gone, move, pop, scene, set } from '../builders';
import type { Beat, VignetteDef } from '../types';

const roll = (at: number, dur: number): Beat =>
  emit(at, {
    sprite: 'puff',
    n: 9,
    dur,
    from: { actor: 'plane', dy: -4 },
    angle: [-30, 30],
    speed: [-8, 6],
    life: [1.2, 2],
    size: [0.4, 0.7],
    grow: 0.5,
    tints: ['#FFFFFF'],
    alpha: 0.5,
  });

function takeoff(at: number): Beat[] {
  return [
    set('plane', { x: -0.3 }),
    clip('plane', 'taxi', at),
    move('plane', { x: 0.32 }, at, 9, 'out'),
    move('plane', { x: 0.7 }, at + 11, 7, 'in'),
    roll(at + 11, 7),
    clip('plane', 'takeoff', at + 16.5, 1, false),
    move('plane', { y: 2.6, pitch: 16 }, at + 17.3, 9, 'out'),
    clip('plane', 'fly', at + 18.3),
    // on at the speed it left the ground at, and away
    move('plane', { x: 1.9 }, at + 18, 11),
  ];
}

export const RUNWAY_SCENES: VignetteDef[] = [
  scene('plane-takeoff', 'common', 'runway', 32, [actor('plane', M.plane)], takeoff(0), {
    presets: ANYTIME,
    mirror: true,
    note: 'A toy plane taxis out, waits for a moment, rolls down the runway and climbs away.',
  }),
  scene(
    'touch-and-go',
    'common',
    'runway',
    34,
    [actor('plane', M.plane)],
    [
      set('plane', { x: -0.1, y: 3.2, pitch: -8 }),
      clip('plane', 'fly'),
      move('plane', { x: 0.34 }, 0, 11),
      move('plane', { y: 0, pitch: -5 }, 0, 11, 'in'),
      clip('plane', 'landing', 9.6, 1, false),
      move('plane', { pitch: 0 }, 10.4, 1.5),
      // a bounce, a roll and up again
      move('plane', { y: 0.35 }, 11.2, 0.6, 'out'),
      move('plane', { y: 0 }, 11.8, 0.6, 'in'),
      move('plane', { x: 0.74 }, 11.2, 6, 'in'),
      roll(11.8, 4),
      clip('plane', 'takeoff', 16, 1, false),
      move('plane', { y: 2.8, pitch: 15 }, 16.6, 9, 'out'),
      clip('plane', 'fly', 17.6),
      move('plane', { x: 1.3 }, 17, 12),
    ],
    {
      presets: DAYTIME,
      mirror: true,
      note: 'A toy plane lands, bounces once and takes off again without stopping (touch and go).',
    },
  ),
  scene(
    'runway-lights-night',
    'uncommon',
    'runway',
    52,
    [
      ...each(8, (i) => actor(`l${i}`, M.runwayLight)),
      actor('plane', M.plane),
    ],
    [
      // the lights come on one after another along both edges and blink
      ...each(8, (i): Beat[] => {
        const id = `l${i}`;
        const x = 0.16 + (i % 4) * 0.2;
        return [
          set(id, { x, lat: i < 4 ? -0.95 : 0.95, s: 0.05 }),
          pop(id, 1 + (i % 4) * 0.5 + (i < 4 ? 0 : 0.25), 0.8),
          clip(id, 'blink', 2 + i * 0.1),
          gone(id, 47, 1.5),
        ];
      }).flat(),
      set('plane', { x: -0.1, y: 3.2, pitch: -8 }),
      clip('plane', 'fly', 3),
      move('plane', { x: 0.3 }, 4, 12),
      move('plane', { y: 0, pitch: -6 }, 4, 12, 'in'),
      clip('plane', 'landing', 14, 1, false),
      move('plane', { pitch: 0 }, 15, 2),
      move('plane', { x: 0.7 }, 16, 12, 'out'),
      clip('plane', 'taxi', 17),
      // and taxis on into the hangar at the end (it is gone: the hangar hides it)
      move('plane', { x: 1.2 }, 30, 12, 'in'),
    ],
    {
      presets: NIGHT,
      mirror: true,
      note: 'The runway lights come on one by one along both edges and a plane lands between them, in the night.',
    },
  ),
  scene(
    'plane-spectators',
    'uncommon',
    'runway',
    40,
    [
      actor('plane', M.plane),
      actor('k0', [M.person, M.kid], { size: 1.5 }),
      actor('k1', [M.person, M.kid], { size: 1.5 }),
    ],
    [
      ...takeoff(3),
      set('k0', { x: 0.42, lat: 1.1, s: 0.05, yaw: 90 }),
      set('k1', { x: 0.45, lat: 1.15, s: 0.05, yaw: 90 }),
      pop('k0', 1),
      pop('k1', 1.8),
      clip('k0', 'idle', 1),
      clip('k1', 'idle', 1.8),
      clip('k0', 'wave', 6),
      clip('k1', 'wave', 7),
      clip('k0', 'cheer', 20),
      clip('k1', 'cheer', 20.5),
      clip('k0', 'wave', 27),
      gone('k0', 35, 1.5),
      gone('k1', 36, 1.5),
    ],
    {
      presets: DAYTIME,
      mirror: true,
      note: 'Two kids beside the runway wave at a plane as it taxis, and cheer as it takes off.',
    },
  ),
];
