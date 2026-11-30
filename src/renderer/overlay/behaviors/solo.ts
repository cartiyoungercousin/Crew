// Solo idles (catalog 1-10).

import type { Buddy, Prop, Script } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { GRAVITY, speedForHeight } from '../world/physics';
import { smooth } from '../world/math';
import {
  chance,
  faceYaw,
  gesture,
  hop,
  relocate,
  rnd,
  sitDown,
  standUp,
  turnTo,
  wait,
  waitWith,
  walkTo,
} from './script';

const BLOCK_COLORS = ['#f28b82', '#f6b26b', '#e8c547', '#7cc9a2', '#74b9e8', '#c19be0'] as const;

// 1. Sit on the floor and kick the legs (10-30 s).
export function* sitKick(sim: Simulation, b: Buddy): Script {
  yield* relocate(sim, b);
  yield* turnTo(sim, b, b.x < sim.world.centerX ? 1 : -1, 1.0);
  yield* sitDown(sim, b, 'sit_kick');
  b.phaseRate = 0.9;
  const total = rnd(b, 10, 30);
  let t = 0;
  let nextLook = rnd(b, 3, 7);
  while (t < total) {
    t += sim.dt;
    if (t > nextLook) {
      nextLook = t + rnd(b, 4, 9);
      b.play(chance(b, 0.5) ? 'look_around' : 'scratch');
    }
    yield;
  }
  b.phaseRate = 0;
  yield* standUp(sim, b);
}

export function* stretchYawn(sim: Simulation, b: Buddy): Script {
  if (chance(b, 0.6)) b.faceCamera();
  yield* wait(sim, 0.2);
  yield* gesture(sim, b, 'stretch_yawn');
  yield* wait(sim, 0.3);
}

// 3. Look around, wave if the user's cursor is within 300 px.
export function* lookWave(sim: Simulation, b: Buddy): Script {
  const near = sim.cursor.known && sim.cursor.distanceTo(b.x, b.centerY) < 300;
  if (near) {
    b.look = { x: sim.cursor.x!, y: sim.cursor.y! };
    b.faceCamera();
    yield* wait(sim, 0.35);
    yield* gesture(sim, b, 'wave');
    b.look = null;
  } else {
    yield* gesture(sim, b, 'look_around');
  }
  yield* wait(sim, 0.2);
}

export function* sipMug(sim: Simulation, b: Buddy): Script {
  const mug = sim.spawnProp('mug', { color: b.color, scale: 0.01 }, b, 'handR');
  for (let t = 0; t < 0.3; t += sim.dt) {
    mug.scale = smooth(t / 0.3);
    yield;
  }
  mug.scale = 1;
  yield* wait(sim, 0.7);
  b.play('sip');
  yield* waitWith(sim, 2.6, (t) => {
    if (t > 1.1 && t < 1.3 && sim.rng() < sim.dt * 14) {
      const p = sim.attachPosition(mug);
      sim.burst('steam', p.x, p.y - b.size * 0.12, 1, { speed: 8, size: 6, life: 0.9, vy: 22 });
    }
  });
  yield* wait(sim, 0.8);
  sim.retireProp(mug);
  yield* wait(sim, 0.3);
}

export function* dozeStand(sim: Simulation, b: Buddy): Script {
  b.setPose('doze');
  const total = 5;
  yield* waitWith(sim, total, (t) => {
    if (sim.rng() < sim.dt * 0.9) {
      sim.burst('zzz', b.x + b.dir * b.size * 0.3, b.y - b.size * 1.05, 1, {
        speed: 6,
        size: 9,
        life: 1.6,
        vy: 14,
      });
    }
    void t;
  });
  b.setPose('stand');
  yield* gesture(sim, b, 'snap_up');
  b.faceCamera();
  yield* gesture(sim, b, 'embarrassed');
}

export function* keepyUppy(sim: Simulation, b: Buddy): Script {
  b.bigBehavior = false;
  yield* relocate(sim, b);
  const dir = b.x < sim.world.centerX ? 1 : -1;
  yield* turnTo(sim, b, dir, 0.9);
  const size = b.size;
  const ball = sim.spawnProp(
    'ball',
    { x: b.x + dir * size * 0.42, y: b.y - size * 0.9, scale: 1 },
    null,
    null,
  );
  b.owned.add(ball);
  const kneeY = b.y - size * 0.34;
  const lift = size * 0.8;
  const hang = 2 * (speedForHeight(lift) / GRAVITY); // up and back down to the knee
  // Drop the ball onto the knee first.
  const touches = 3 + Math.floor(b.rng() * 4);
  const bx = () => b.x + dir * size * 0.36;
  // Fall from above to the knee.
  {
    const fallTime = Math.sqrt((2 * (kneeY - ball.y)) / GRAVITY);
    let t = 0;
    const y0 = ball.y;
    while (t < fallTime) {
      t += sim.dt;
      ball.y = y0 + 0.5 * GRAVITY * t * t;
      ball.x = bx();
      yield;
    }
  }
  for (let i = 0; i < touches; i++) {
    const left = i % 2 === 0;
    b.play(left ? 'knee_l' : 'knee_r', 1.1);
    yield* wait(sim, 0.17 / b.rate); // the knee reaches the ball
    sim.burst('spark', ball.x, ball.y - size * 0.1, 2, { speed: 30, size: 4, life: 0.25 });
    b.squash.vel += 1.2;
    const v0 = speedForHeight(lift * (0.85 + b.rng() * 0.3));
    const air = (2 * v0) / GRAVITY;
    let t = 0;
    while (t < air) {
      t += sim.dt;
      ball.x = bx();
      ball.y = kneeY - v0 * t + 0.5 * GRAVITY * t * t;
      ball.rot += sim.dt * 6;
      yield;
    }
    ball.y = kneeY;
    void hang;
  }
  // the miss: it clips the toe and bounces away.
  b.play('startle', 1.2);
  ball.physics = true;
  ball.vx = dir * rnd(b, 120, 200);
  ball.vy = -rnd(b, 220, 340);
  yield* wait(sim, 0.5);
  // Chase it down.
  for (let guard = 0; guard < 600; guard++) {
    if (ball.vy === 0 && Math.abs(ball.vx) < 25) break;
    yield;
  }
  ball.physics = false;
  const target = ball.x - Math.sign(ball.x - b.x) * size * 0.35;
  yield* walkTo(sim, b, target, { run: Math.abs(target - b.x) > 140 });
  yield* turnTo(sim, b, ball.x >= b.x ? 1 : -1, 0.9);
  b.play('catch');
  yield* wait(sim, 0.35);
  sim.retireProp(ball, 0.3);
  yield* wait(sim, 0.3);
  yield* gesture(sim, b, 'wipe_brow');
}

export function* readProne(sim: Simulation, b: Buddy): Script {
  yield* relocate(sim, b);
  const dir = b.x < sim.world.centerX ? 1 : -1;
  yield* turnTo(sim, b, dir, 1.35);
  const book = sim.spawnProp('book', { x: b.x + dir * b.size * 0.5, y: b.y, scale: 0.01, a: 0 });
  b.owned.add(book);
  b.setPose('prone_read');
  b.play('sit_down', 0.8);
  yield* waitWith(sim, 0.6, (t) => {
    book.scale = smooth(t / 0.5);
  });
  book.scale = 1;
  b.phaseRate = 0.8;
  const total = rnd(b, 12, 17);
  let next = 2;
  let flipAt = -1;
  yield* waitWith(sim, total, (t) => {
    if (t > next) {
      next = t + rnd(b, 2.5, 4.5);
      flipAt = t;
    }
    book.a = flipAt >= 0 && t - flipAt < 0.9 ? (t - flipAt) / 0.9 : 0;
    book.x = b.x + dir * b.size * 0.5;
  });
  b.phaseRate = 0;
  sim.retireProp(book);
  b.setPose('stand');
  yield* wait(sim, b.play('stand_up'));
}

export function* cornerPeek(sim: Simulation, b: Buddy): Script {
  const side: 'L' | 'R' = b.x < sim.world.centerX ? 'L' : 'R';
  const edge = side === 'L' ? 0 : sim.world.width;
  const inward: 1 | -1 = side === 'L' ? 1 : -1;
  yield* walkTo(sim, b, sim.world.corner(side, b.size * 0.7));
  // slip behind the corner (off the edge of the screen), then come back to peek.
  b.minX = -b.size;
  b.maxX = sim.world.width + b.size;
  yield* turnTo(sim, b, (inward * -1) as 1 | -1);
  yield* walkTo(sim, b, edge - inward * b.size * 0.8, { pace: 0.8 });
  yield* wait(sim, rnd(b, 0.6, 1.4));
  b.face(inward, 1.0);
  b.setPose('peek');
  b.x = edge - inward * b.size * 0.22;
  b.play('peek_in');
  yield* wait(sim, 1.3);
  yield* wait(sim, rnd(b, 1.5, 3));
  b.play('duck');
  yield* wait(sim, 0.35);
  b.x = edge - inward * b.size * 0.8;
  b.setPose('stand');
  yield* wait(sim, 0.4);
  b.minX = sim.world.minX(b.size * 0.35);
  b.maxX = sim.world.maxX(b.size * 0.35);
  yield* walkTo(sim, b, sim.world.corner(side, b.size * 0.9));
}

export function* fishing(sim: Simulation, b: Buddy): Script {
  yield* relocate(sim, b);
  const dir = b.x < sim.world.centerX ? 1 : -1;
  yield* turnTo(sim, b, dir, 1.25);
  yield* sitDown(sim, b, 'sit_fish');
  const rod = sim.spawnProp('rod', { a: 0, b: 0, scale: 0.01 }, b, 'hands');
  for (let t = 0; t < 0.3; t += sim.dt) {
    rod.scale = smooth(t / 0.3);
    yield;
  }
  rod.scale = 1;
  yield* wait(sim, 0.3);
  b.play('cast');
  yield* waitWith(sim, 1.0, (t) => {
    rod.a = smooth(t / 0.8); // the line flies out to the bobber
  });
  rod.a = 1;
  const bobberX = () => b.x + dir * b.size * 1.1;
  sim.burst('splash', bobberX(), b.y, 4, { speed: 40, size: 5, life: 0.5, vy: 34, gravity: 160 });
  // Wait, with a little tug now and then.
  const total = rnd(b, 7, 11);
  yield* waitWith(sim, total, (t) => {
    rod.b = Math.max(0, Math.sin(t * 2.1)) * 0.25; // the bobber bobs
    if (sim.rng() < sim.dt * 0.4)
      sim.burst('splash', bobberX(), b.y, 2, {
        speed: 20,
        size: 4,
        life: 0.4,
        vy: 20,
        gravity: 120,
      });
  });
  // A bite: a hard tug, the reel, the catch.
  rod.b = 1;
  b.play('startle', 0.8);
  yield* wait(sim, 0.5);
  b.play('reel');
  yield* wait(sim, 0.9);
  rod.a = 0.15;
  rod.b = 0;
  sim.burst('splash', bobberX(), b.y, 7, { speed: 60, size: 5, life: 0.6, vy: 90, gravity: 300 });
  const star = chance(b, 0.7);
  sim.burst(star ? 'star' : 'note', bobberX(), b.y - b.size * 0.1, 1, {
    speed: 10,
    size: b.size * 0.3,
    life: 1.8,
    vy: 150,
    gravity: 190,
    color: star ? '#f5c542' : '#7a675a',
  });
  yield* wait(sim, 0.4);
  yield* gesture(sim, b, star ? 'cheer_jump' : 'shrug');
  sim.retireProp(rod);
  yield* wait(sim, 0.3);
  yield* standUp(sim, b);
}

interface Tower {
  blocks: Prop[];
}

function* stackBlocks(
  sim: Simulation,
  b: Buddy,
  tower: Tower,
  x: number,
  pileX: number,
  count: number,
  blockPx: number,
): Script {
  for (let i = 0; i < count; i++) {
    const block = tower.blocks[i]!;
    b.setPose('build');
    b.play('stack');
    const fromX = pileX + (i - 1.5) * blockPx * 1.2;
    const toY = sim.world.floorY - i * blockPx;
    yield* wait(sim, 0.35);
    // hop the block over: an arc into place.
    let t = 0;
    const dur = 0.45;
    while (t < dur) {
      t += sim.dt;
      const k = smooth(t / dur);
      block.x = fromX + (x - fromX) * k;
      block.y =
        sim.world.floorY + (toY - sim.world.floorY) * k - Math.sin(Math.PI * k) * blockPx * 1.6;
      block.rot = Math.sin(Math.PI * k) * 0.3;
      yield;
    }
    block.x = x + (i % 2 === 0 ? 0 : (b.rng() - 0.5) * 2);
    block.y = toY;
    block.rot = 0;
    sim.burst('spark', x, toY - blockPx * 0.5, 1, { speed: 14, size: 3.5, life: 0.2 });
    yield* wait(sim, 0.25);
  }
}

export function* soloTower(sim: Simulation, b: Buddy): Script {
  b.bigBehavior = true;
  yield* relocate(sim, b);
  const dir = b.x < sim.world.centerX ? 1 : -1;
  yield* turnTo(sim, b, dir, 0.9);
  const blockPx = sim.world.unit * 0.2;
  const towerX = b.x + dir * b.size * 0.8;
  const pileX = b.x - dir * b.size * 0.15;
  const tower: Tower = { blocks: [] };
  for (let i = 0; i < 4; i++) {
    const p = sim.spawnProp('block', {
      x: pileX + (i - 1.5) * blockPx * 1.2,
      y: sim.world.floorY,
      color: BLOCK_COLORS[(i + Math.floor(b.rng() * 6)) % BLOCK_COLORS.length]!,
      scale: 0.01,
    });
    b.owned.add(p);
    tower.blocks.push(p);
  }
  for (let t = 0; t < 0.4; t += sim.dt) {
    for (const p of tower.blocks) p.scale = smooth(t / 0.35);
    yield;
  }
  for (const p of tower.blocks) p.scale = 1;
  yield* stackBlocks(sim, b, tower, towerX, pileX, 4, blockPx);
  // Wobble.
  b.setPose('stand');
  b.play('wobble');
  const collapse = chance(b, 0.4);
  yield* waitWith(sim, 1.2, (t) => {
    const amp = Math.sin(t * 22) * 2.2 * Math.max(0, 1 - t / 1.2);
    tower.blocks.forEach((p, i) => (p.x = towerX + amp * (i / 3)));
  });
  if (collapse) {
    // Down it comes.
    b.play('startle');
    tower.blocks.forEach((p, i) => {
      p.physics = true;
      p.vx = (i % 2 === 0 ? 1 : -1) * rnd(b, 60, 150) * (1 + i * 0.2);
      p.vy = -rnd(b, 50, 160);
    });
    yield* wait(sim, 1.4);
    yield* gesture(sim, b, 'shrug');
  } else {
    // Caught it: a proud pose
    yield* gesture(sim, b, 'thumbs_up');
  }
  for (const p of tower.blocks) sim.retireProp(p, 0.4);
  yield* wait(sim, 0.5);
}

export function* tinyHop(sim: Simulation, b: Buddy): Script {
  yield* hop(sim, b, 0.28);
}

export { faceYaw };
