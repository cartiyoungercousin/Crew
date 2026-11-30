// subagent helpers (60% size, hard hat) and handoff runs (catalog 40)

import type { Buddy, HandoffJob, Script } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { smooth } from '../world/math';
import { clamp } from '../world/math';
import { dropToFloor } from './movement';
import { all, gesture, jump, rnd, turnTo, wait, waitWith, walkTo } from './script';
import { workScriptFor } from './work';

function helperSpot(sim: Simulation, helper: Buddy, parent: Buddy): number {
  const side: 1 | -1 = parent.x < sim.world.centerX ? 1 : -1;
  const sibling = sim.order.filter((o) => o.helperOf === parent.id && o !== helper);
  const index = sibling.filter((o) => o.index < helper.index).length;
  const out = parent.size * (0.95 + 0.62 * index);
  return sim.world.clampX(parent.x + side * out, helper.size * 0.4);
}

/** The helper's whole life: hop out, work while the subagent runs, run back with a folder, vanish */
export function* helperLife(sim: Simulation, b: Buddy, skipHopOut = false): Script {
  const parent = sim.buddies.get(b.helperOf ?? '');
  if (!parent) {
    b.retiring = true;
    return;
  }
  if (!skipHopOut) {
    b.x = parent.x;
    b.y = sim.world.floorYFor(b.depth);
    b.pop = 0;
    yield* wait(sim, 0.15);
    const spot = helperSpot(sim, b, parent);
    b.face(spot >= b.x ? 1 : -1, 1.0);
    yield* jump(sim, b, { dx: spot - b.x, height: b.size * 0.8, crouch: 0.08 });
  }
  // Work: the same silhouettes as the grown-ups, in place.
  const work = workScriptFor(b.visual);
  const spot = helperSpot(sim, b, parent);
  if (Math.abs(spot - b.x) > 8) yield* walkTo(sim, b, spot, { pace: 1.2 });
  if (work) {
    const run = work(sim, b, { stay: true });
    for (;;) {
      if (b.retiring) {
        run.return();
        break;
      }
      if (run.next().done) break;
      yield;
    }
  } else {
    while (!b.retiring) yield;
  }
  yield* helperReturn(sim, b, parent);
}

// Run back to the parent, hand over a folder, vanish.
function* helperReturn(sim: Simulation, b: Buddy, parent: Buddy): Script {
  sim.cleanupProps(b);
  b.resetPose();
  const dir: 1 | -1 = parent.x >= b.x ? 1 : -1;
  const folder = sim.spawnProp('folder', { scale: 0.01, color: b.color }, b, 'hands');
  b.setUpper('carry');
  for (let t = 0; t < 0.25; t += sim.dt) {
    folder.scale = smooth(t / 0.25);
    yield;
  }
  folder.scale = 1;
  yield* walkTo(sim, b, clamp(parent.x - dir * parent.size * 0.75, b.minX, b.maxX), {
    sprint: true,
  });
  yield* turnTo(sim, b, dir, 1.0);
  b.play('nod');
  parent.play('nod');
  yield* wait(sim, 0.35);
  // The folder flies to the parent's hands and fades
  sim.dropProp(folder);
  folder.dropped = false;
  folder.physics = false;
  folder.alpha = 1;
  folder.ttl = 0;
  const sx = b.x + dir * b.size * 0.3;
  const sy = b.y - b.size * 0.6;
  yield* waitWith(sim, 0.4, (t) => {
    const k = smooth(t / 0.4);
    folder.x = sx + (parent.x + parent.dir * parent.size * 0.2 - sx) * k;
    folder.y = sy + (parent.y - parent.size * 0.55 - sy) * k - Math.sin(Math.PI * k) * b.size * 0.5;
  });
  sim.retireProp(folder, 0.2);
  b.setUpper(null);
  yield* wait(sim, 0.3);
  // Pop out of existence
  b.vanishing = true;
  for (let t = 0; t < 0.35; t += sim.dt) {
    b.pop = 1 - smooth(t / 0.3);
    yield;
  }
  b.pop = 0;
}

export function* handoffRun(sim: Simulation, b: Buddy, job: HandoffJob): Script {
  const receiver = sim.buddies.get(job.receiverId);
  if (!receiver || receiver === b) return;
  yield* dropToFloor(sim, b);
  const folder = sim.spawnProp('folder', { scale: 0.01, color: job.color }, b, 'hands');
  b.setUpper('carry');
  for (let t = 0; t < 0.3; t += sim.dt) {
    folder.scale = smooth(t / 0.3);
    yield;
  }
  folder.scale = 1;
  const dir: 1 | -1 = receiver.x >= b.x ? 1 : -1;
  const stop = clamp(receiver.x - dir * receiver.size * 0.9, b.minX, b.maxX);
  receiver.look = { x: b.x, y: b.centerY };
  yield* walkTo(sim, b, stop, { sprint: true });
  yield* turnTo(sim, b, dir, 1.0);
  receiver.face(-dir as 1 | -1, 0.9);
  b.play('nod');
  receiver.play('nod');
  yield* wait(sim, 0.4);
  // The folder flies to the receiver's hands (or its tray by the feet if it is busy), then fades
  sim.dropProp(folder);
  folder.dropped = false;
  folder.physics = false;
  folder.alpha = 1;
  folder.ttl = 0;
  const sx = b.x + dir * b.size * 0.3;
  const sy = b.y - b.size * 0.6;
  const tx = receiver.x + (job.toTray ? receiver.dir * receiver.size * 0.35 : 0);
  const ty = receiver.y - receiver.size * (job.toTray ? 0.1 : 0.6);
  yield* waitWith(sim, 0.45, (t) => {
    const k = smooth(t / 0.45);
    folder.x = sx + (tx - sx) * k;
    folder.y = sy + (ty - sy) * k - Math.sin(Math.PI * k) * b.size * 0.45;
  });
  sim.retireProp(folder, job.toTray ? 1.2 : 0.25);
  b.setUpper(null);
  receiver.look = null;
  // A high-five to finish
  if (!job.toTray) {
    yield* wait(sim, 0.2);
    b.play('hi5_reach');
    receiver.play('hi5_reach');
    yield* wait(sim, 0.35);
    sim.burst('spark', (b.x + receiver.x) / 2, b.y - b.size * 1.0, 5, {
      speed: 60,
      size: 4.5,
      life: 0.28,
      color: '#ffd166',
    });
    yield* all(gesture(sim, b, 'cheer_jump'), wait(sim, rnd(b, 0.2, 0.3)));
  } else {
    yield* wait(sim, 0.4);
  }
}
