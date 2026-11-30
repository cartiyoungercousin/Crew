// Work states (catalog 36-43)

import type { VisualState } from '@shared/agent';
import type { Buddy, Prop, Script } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { buttonPress01 } from '../sim/vocab';
import { smooth } from '../world/math';
import {
  chance,
  gesture,
  jump,
  pointerOn,
  relocate,
  rnd,
  sitDown,
  turnTo,
  wait,
  walkTo,
  waitWith,
} from './script';

export interface WorkOptions {
  stay?: boolean;
}

export type WorkScript = (sim: Simulation, b: Buddy, options?: WorkOptions) => Script;

const CONFETTI_COLORS = [
  '#f28b82',
  '#f6b26b',
  '#e8c547',
  '#7cc9a2',
  '#74b9e8',
  '#c19be0',
  '#ee8fb8',
] as const;

// A spot to work at: where it already settled if that is still fine, else a fresh corner or edge.
function* goToWorkSpot(sim: Simulation, b: Buddy, options: WorkOptions): Script {
  if (options.stay) return;
  let x = b.workX;
  const crowded =
    x !== null &&
    sim.others(b).some((o) => Math.abs((o.targetX ?? o.x) - x!) < b.size * 0.9 && o.workX !== null);
  if (x === null || crowded || !sim.cursorClear(x, sim.world.floorY - b.size * 0.5, b.size * 0.5)) {
    x = sim.pickSpot(b);
  }
  b.workX = x;
  yield* relocate(sim, b, x);
}

/** Face a little toward the middle of the screen (the user's side) */
function* faceInward(sim: Simulation, b: Buddy, yaw = 0.85): Script {
  yield* turnTo(sim, b, b.x < sim.world.centerX ? 1 : -1, yaw);
}

function grow(sim: Simulation, p: Prop, seconds = 0.3): Script {
  return (function* () {
    for (let t = 0; t < seconds; t += sim.dt) {
      p.scale = Math.max(0.01, smooth(t / seconds));
      yield;
    }
    p.scale = 1;
  })();
}

export const editing: WorkScript = function* (sim, b, options = {}) {
  yield* goToWorkSpot(sim, b, options);
  yield* faceInward(sim, b);
  const laptop = sim.spawnProp('laptop', { scale: 0.01, a: 1 }, b, 'lap');
  yield* sitDown(sim, b, 'sit_type');
  yield* grow(sim, laptop, 0.3);
  b.phaseRate = 1.1;
  let next = rnd(b, 6, 14);
  let t = 0;
  for (;;) {
    t += sim.dt;
    laptop.a = 0.85 + 0.15 * Math.sin(t * 1.7 + b.phaseOffset * 6);
    if (t > next) {
      // A quick glance up, a scratch of the head, now and then: it is a person, not a loop
      next = t + rnd(b, 7, 16);
      b.play(chance(b, 0.55) ? 'look_around' : 'scratch');
    }
    yield;
  }
};

// 37. Thinking: paces three steps each way, chin in hand, "..." overhead.
export const thinking: WorkScript = function* (sim, b, options = {}) {
  yield* goToWorkSpot(sim, b, options);
  yield* faceInward(sim, b, 0.9);
  const cloud = sim.spawnProp('thought', { scale: 0.01 }, b, 'head');
  b.setUpper('think');
  yield* grow(sim, cloud, 0.35);
  let dir: 1 | -1 = b.x < sim.world.centerX ? 1 : -1;
  const step = b.size * 0.26;
  for (;;) {
    const x = b.x + dir * step * 3;
    if (x < b.minX + 2 || x > b.maxX - 2) dir = -dir as 1 | -1;
    yield* walkTo(sim, b, b.x + dir * step * 3, { pace: 0.7 });
    b.setUpper('think');
    yield* wait(sim, rnd(b, 1.0, 2.2));
    dir = -dir as 1 | -1;
  }
};

// 38a. Reading: a book held open, a page turned now and then.
export const reading: WorkScript = function* (sim, b, options = {}) {
  yield* goToWorkSpot(sim, b, options);
  yield* faceInward(sim, b, 0.8);
  const book = sim.spawnProp('book', { scale: 0.01, a: 0 }, b, 'hands');
  b.setPose('read_stand');
  yield* grow(sim, book, 0.3);
  let next = rnd(b, 1.5, 3);
  let flipAt = -10;
  let t = 0;
  for (;;) {
    t += sim.dt;
    if (t > next) {
      next = t + rnd(b, 2.2, 4.5);
      flipAt = t;
    }
    book.a = t - flipAt < 0.9 ? (t - flipAt) / 0.9 : 0;
    yield;
  }
};

/** 38b. Web: spins a small globe. */
export const web: WorkScript = function* (sim, b, options = {}) {
  yield* goToWorkSpot(sim, b, options);
  yield* faceInward(sim, b, 1.05);
  const globe = sim.spawnProp('globe', {
    x: b.x + b.dir * b.size * 0.5,
    y: sim.world.floorY,
    scale: 0.01,
    b: 0,
  });
  b.owned.add(globe);
  b.setPose('globe');
  yield* grow(sim, globe, 0.3);
  let spin = 0;
  for (;;) {
    // The hand flicks it, it spins fast and slows, flick again
    const phase = (b.poseT % 2.4) / 2.4;
    spin += sim.dt * (phase < 0.2 ? 14 : 6 * (1 - phase) + 1.2);
    globe.b = spin;
    globe.x = b.x + b.dir * b.size * 0.5;
    yield;
  }
};

export const running: WorkScript = function* (sim, b, options = {}) {
  yield* goToWorkSpot(sim, b, options);
  yield* faceInward(sim, b, 0.95);
  const button = sim.spawnProp('button', {
    x: b.x + b.dir * b.size * 0.52,
    y: sim.world.floorY,
    scale: 0.01,
  });
  b.owned.add(button);
  const gear = sim.spawnProp('gear', { scale: 0.01 }, b, 'head');
  b.setPose('press');
  yield* grow(sim, button, 0.3);
  gear.scale = 1;
  for (;;) {
    button.a = buttonPress01(b.poseT);
    button.x = b.x + b.dir * b.size * 0.52;
    yield;
  }
};

function* attentionLoop(sim: Simulation, b: Buddy, wave: boolean): Script {
  let since = 0;
  let beat = 0;
  let next = rnd(b, 1.4, 2.4);
  for (;;) {
    // Hops every 2.6-3.8 s, and about twice as often once it has been waiting for a minute
    const waiting = sim.time - b.visualSince > 60;
    since += sim.dt;
    if (since < next) {
      yield;
      continue;
    }
    since = 0;
    next = waiting ? rnd(b, 1.5, 2.3) : rnd(b, 2.6, 3.8);
    beat++;
    if (beat % 2 === 0) {
      sim.burst('exclaim', b.x + b.dir * b.size * 0.25, b.y - b.size * 1.35, 1, {
        speed: 4,
        size: b.size * 0.5,
        life: 1.1,
        vy: 14,
      });
    }
    // Reduced motion: no hop, no wave. The flag, the label and the "!" are enough.
    if (sim.reducedMotion) continue;
    if (wave && beat % 2 === 1) yield* gesture(sim, b, 'wave', 1.15);
    else {
      // The period is measured from one take-off to the next, so the hop itself counts toward it.
      const start = sim.time;
      yield* jump(sim, b, { height: b.size * 0.14, crouch: 0.07 });
      since = sim.time - start;
      if (!wave) b.setUpper('flag');
    }
  }
}

export const needsApproval: WorkScript = function* (sim, b, options = {}) {
  if (!options.stay && !pointerOn(sim, b)) {
    const slot = sim.frontSlot(b);
    b.targetX = slot;
    b.workX = slot;
    yield* relocate(sim, b, slot, { sprint: true, stopWhen: () => pointerOn(sim, b) });
  }
  b.workX = b.x; // wherever it ended up is its spot
  b.faceCamera();
  const flag = sim.spawnProp('flag', { scale: 0.01, color: '#f5a623' }, b, 'handR');
  b.setUpper('flag');
  yield* grow(sim, flag, 0.25);
  yield* attentionLoop(sim, b, false);
};

export const ringing: WorkScript = function* (sim, b) {
  b.workX = b.x;
  b.faceCamera();
  yield* attentionLoop(sim, b, true);
};

// 42. Error: slumped over with a "?" and a steam puff.
export const errorSlump: WorkScript = function* (sim, b) {
  b.faceCamera();
  b.setPose('slump');
  b.play('slump_in');
  let t = 0;
  let nextPuff = rnd(b, 0.8, 1.6);
  for (;;) {
    t += sim.dt;
    if (t > nextPuff) {
      nextPuff = t + rnd(b, 2.5, 4.5);
      sim.burst('steam', b.x + b.dir * b.size * 0.1, b.y - b.size * 1.05, 4, {
        speed: 14,
        size: 7,
        life: 1.1,
        vy: 26,
        color: '#d98a8a',
      });
      if (chance(b, 0.6)) {
        sim.burst('question', b.x - b.dir * b.size * 0.2, b.y - b.size * 1.2, 1, {
          speed: 4,
          size: b.size * 0.6,
          life: 1.8,
          vy: 12,
          color: '#e5484d',
        });
      }
    }
    yield;
  }
};

export const done: WorkScript = function* (sim, b) {
  b.faceCamera();
  const colors = [b.color, ...CONFETTI_COLORS];
  sim.burst('confetti', b.x, b.y - b.size * 1.0, 30, {
    speed: 150,
    size: 6,
    life: 1.5,
    gravity: 360,
    vy: 140,
    colors,
  });
  b.squash.vel -= 5;
  b.play('signature');
  yield* wait(sim, 0.25);
  sim.burst('confetti', b.x, b.y - b.size * 0.8, 14, {
    speed: 110,
    size: 5,
    life: 1.2,
    gravity: 320,
    vy: 100,
    colors,
  });
  yield* wait(sim, 1.9);
};

export const blocked: WorkScript = function* (sim, b) {
  b.faceCamera();
  b.setPose('arms_crossed');
  for (;;) {
    yield* wait(sim, rnd(b, 3, 5.5));
    yield* gesture(sim, b, 'shrug');
  }
};

export const subagent: WorkScript = function* (sim, b, options = {}) {
  yield* goToWorkSpot(sim, b, options);
  b.setPose('flick');
  for (;;) yield* wait(sim, 1);
};

// Which script a visual state runs, or null for idle.
export function workScriptFor(visual: VisualState): WorkScript | null {
  switch (visual) {
    case 'editing':
      return editing;
    case 'thinking':
      return thinking;
    case 'reading':
      return reading;
    case 'web':
      return web;
    case 'running':
      return running;
    case 'needs_approval':
      return needsApproval;
    case 'error':
      return errorSlump;
    case 'done':
      return done;
    case 'blocked':
      return blocked;
    case 'subagent':
      return subagent;
    case 'idle':
      return null;
  }
}

export { waitWith };
