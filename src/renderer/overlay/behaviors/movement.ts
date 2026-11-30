// Getting back onto the floor.

import type { Buddy, Script } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { clamp } from '../world/math';
import { wait } from './script';

const FALL_G = 1500;

export function* dropToFloor(sim: Simulation, b: Buddy): Script {
  const floorY = sim.world.floorYFor(b.depth);
  const fromHeight = floorY - b.y;
  if (fromHeight < 4 && (b.surface === 'floor' || b.surface === 'air')) {
    if (b.surface === 'air' && !b.ballistic) b.surface = 'floor';
    return;
  }
  b.surface = 'air';
  b.ballistic = false;
  b.setPose('jump_down');
  let v = 0;
  while (b.y < floorY) {
    v += FALL_G * sim.dt;
    b.y = Math.min(floorY, b.y + v * sim.dt);
    yield;
  }
  b.surface = 'floor';
  b.setPose('stand');
  b.squash.vel += clamp(v * 0.012, 3, 10);
  sim.burst('dust', b.x, b.y, 3, { speed: 30, size: 6, life: 0.4, vy: 10 });
  yield* wait(sim, 0.3);
}
