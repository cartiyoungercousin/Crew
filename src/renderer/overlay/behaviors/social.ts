// social behaviours (catalog 19-29).

import type { Buddy, Script } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { GRAVITY } from '../world/physics';
import { clamp, smooth } from '../world/math';
import { chance, gesture, jump, rnd, turnTo, wait, waitWith, walkTo, all } from './script';

const BLOCK_COLORS = ['#f28b82', '#f6b26b', '#e8c547', '#7cc9a2', '#74b9e8', '#c19be0'] as const;

function meetingX(sim: Simulation, members: readonly Buddy[], spread: number): number {
  let c = members.reduce((s, m) => s + m.x, 0) / members.length;
  const half = spread / 2 + members[0]!.size * 0.5;
  c = clamp(c, half, sim.world.width - half);
  if (
    sim.cursor.known &&
    Math.abs(sim.cursor.x! - c) < sim.cursor.radius + half &&
    sim.cursor.y! > sim.world.floorY - 260
  ) {
    c = clamp(
      c + (c >= sim.cursor.x! ? 1 : -1) * (sim.cursor.radius + half),
      half,
      sim.world.width - half,
    );
  }
  return c;
}

// The first member waves a friend over; the friend nods.
function* invite(sim: Simulation, lead: Buddy, others: readonly Buddy[]): Script {
  for (const o of others) {
    o.look = { x: lead.x, y: lead.centerY };
    o.face(lead.x >= o.x ? 1 : -1, 0.9);
  }
  lead.face(others[0]!.x >= lead.x ? 1 : -1, 0.9);
  lead.play('wave', 1.4);
  yield* wait(sim, 0.7);
  for (const o of others) o.play('nod');
  yield* wait(sim, 0.7);
  for (const o of others) o.look = null;
}

function* gather(
  sim: Simulation,
  members: readonly Buddy[],
  xs: readonly number[],
  options: { run?: boolean; keepRoles?: boolean } = {},
): Script {
  // Friends meet without swapping sides: the one on the left takes the left spot (soccer keeps its
  // roles)
  let who = [...members];
  let where = [...xs];
  if (!options.keepRoles) {
    who = [...members].sort((p, q) => p.x - q.x);
    where = [...xs].sort((p, q) => p - q);
  }
  yield* all(
    ...who.map((m, i) =>
      walkTo(sim, m, where[i]!, {
        run: options.run === true || Math.abs(where[i]! - m.x) > 300 * (m.size / 64),
      }),
    ),
  );
}

function* faceEachOther(sim: Simulation, a: Buddy, b: Buddy): Script {
  const dir: 1 | -1 = b.x >= a.x ? 1 : -1;
  yield* all(turnTo(sim, a, dir, 0.9), turnTo(sim, b, -dir as 1 | -1, 0.9));
}

export function* highFive(sim: Simulation, _lead: Buddy, members: Buddy[]): Script {
  const [a, b] = members as [Buddy, Buddy];
  yield* invite(sim, a, [b]);
  const c = meetingX(sim, members, 200);
  const gap = a.size * 1.05;
  yield* gather(sim, [a, b], [c - gap / 2, c + gap / 2]);
  yield* faceEachOther(sim, a, b);
  yield* wait(sim, 0.25);
  // Both jump; the hands meet at the top.
  const height = a.size * 0.42;
  a.play('hi5_reach', 1.1);
  b.play('hi5_reach', 1.1);
  const tail = all(
    jump(sim, a, { height, crouch: 0.12 }),
    (function* () {
      yield* wait(sim, 0.03);
      yield* jump(sim, b, { height: height * 1.04, crouch: 0.11 });
    })(),
  );
  let t = 0;
  let clapped = false;
  for (;;) {
    if (tail.next().done) break;
    t += sim.dt;
    if (!clapped && t > 0.33) {
      clapped = true;
      sim.burst('spark', c, a.y - a.size * 1.25, 7, {
        speed: 80,
        size: 5,
        life: 0.32,
        color: '#ffd166',
      });
    }
    yield;
  }
  yield* all(gesture(sim, a, 'cheer_jump'), gesture(sim, b, 'cheer_jump'));
}

export function* rockPaperScissors(sim: Simulation, _lead: Buddy, members: Buddy[]): Script {
  const [a, b] = members as [Buddy, Buddy];
  yield* invite(sim, a, [b]);
  const c = meetingX(sim, members, 180);
  const gap = a.size * 1.5;
  yield* gather(sim, [a, b], [c - gap / 2, c + gap / 2]);
  yield* faceEachOther(sim, a, b);
  a.setPose('rps_ready');
  b.setPose('rps_ready');
  for (let round = 0; round < 2; round++) {
    // Three pumps (the second a little out of step: they are two people, not a machine)
    for (let i = 0; i < 3; i++) {
      a.play('rps_pump');
      yield* wait(sim, 0.08);
      b.play('rps_pump');
      yield* wait(sim, 0.5);
    }
    const ca = Math.floor(a.rng() * 3);
    let cb = Math.floor(b.rng() * 3);
    if (round === 1 && ca === cb) cb = (cb + 1 + Math.floor(b.rng() * 2)) % 3;
    a.play('rps_throw');
    b.play('rps_throw');
    const hands = [a, b].map((m, i) =>
      sim.spawnProp('hand', {
        x: m.x + m.dir * m.size * 0.55,
        y: m.y - m.size * 0.7,
        b: i === 0 ? ca : cb,
        scale: 0.01,
        color: m.color,
      }),
    );
    for (const h of hands) a.owned.add(h);
    yield* waitWith(sim, 0.25, (t) => {
      for (const h of hands) h.scale = smooth(t / 0.2);
    });
    yield* wait(sim, 0.9);
    const win = ca === cb ? 0 : (ca - cb + 3) % 3 === 1 ? 1 : -1;
    if (win === 0) {
      if (round === 0) {
        yield* all(gesture(sim, a, 'shrug'), gesture(sim, b, 'shrug'));
        for (const h of hands) sim.retireProp(h, 0.2);
        yield* wait(sim, 0.2);
        continue;
      }
      yield* all(gesture(sim, a, 'laugh'), gesture(sim, b, 'laugh'));
    } else {
      const [winner, loser] = win === 1 ? [a, b] : [b, a];
      yield* all(gesture(sim, winner, 'cheer_jump'), gesture(sim, loser, 'slump_in'));
    }
    for (const h of hands) sim.retireProp(h, 0.3);
    break;
  }
  yield* wait(sim, 0.3);
}

// ---- 29

export function* coffeeChat(sim: Simulation, _lead: Buddy, members: Buddy[]): Script {
  const [a, b] = members as [Buddy, Buddy];
  yield* invite(sim, a, [b]);
  const c = meetingX(sim, members, 160);
  const gap = a.size * 1.1;
  yield* gather(sim, [a, b], [c - gap / 2, c + gap / 2]);
  yield* faceEachOther(sim, a, b);
  yield* all(
    (function* () {
      a.setPose('sit_chat');
      yield* wait(sim, a.play('sit_down') * 0.9);
    })(),
    (function* () {
      yield* wait(sim, 0.12);
      b.setPose('sit_chat');
      yield* wait(sim, b.play('sit_down') * 0.9);
    })(),
  );
  const mugs = [a, b].map((m) => sim.spawnProp('mug', { color: m.color, scale: 0.01 }, m, 'handR'));
  for (let t = 0; t < 0.3; t += sim.dt) {
    for (const m of mugs) m.scale = smooth(t / 0.3);
    yield;
  }
  // Take turns talking: squiggles over the speaker, a nod from the listener, a sip now and then.
  const total = rnd(a, 8, 11);
  let t = 0;
  let speaker = 0;
  let turnEnds = rnd(a, 1.6, 2.6);
  let speech = sim.spawnProp('speech', { scale: 1 }, members[speaker]!, 'head');
  while (t < total - 1.2) {
    t += sim.dt;
    if (t > turnEnds) {
      sim.retireProp(speech, 0.15);
      if (chance(a, 0.35)) members[1 - speaker]!.play('sip');
      speaker = 1 - speaker;
      turnEnds = t + rnd(a, 1.4, 2.6);
      speech = sim.spawnProp('speech', { scale: 1 }, members[speaker]!, 'head');
      members[1 - speaker]!.play('nod', 0.8);
    }
    yield;
  }
  sim.retireProp(speech, 0.15);
  yield* all(gesture(sim, a, 'laugh'), gesture(sim, b, 'laugh'));
  for (const m of mugs) sim.retireProp(m);
  yield* wait(sim, 0.3);
  yield* all(
    (function* () {
      a.setPose('stand');
      yield* wait(sim, a.play('stand_up') * 0.9);
    })(),
    (function* () {
      yield* wait(sim, 0.1);
      b.setPose('stand');
      yield* wait(sim, b.play('stand_up') * 0.9);
    })(),
  );
}

// ---- 25.

export function* paperPlane(sim: Simulation, _lead: Buddy, members: Buddy[]): Script {
  const [a, b] = members as [Buddy, Buddy];
  yield* invite(sim, a, [b]);
  const c = meetingX(sim, members, 340);
  const gap = a.size * 5;
  yield* gather(sim, [a, b], [c - gap / 2, c + gap / 2]);
  yield* faceEachOther(sim, a, b);
  // Fold.
  const plane = sim.spawnProp('plane', { a: 0, scale: 1 }, a, 'hands');
  a.setPose('fold_plane');
  yield* waitWith(sim, 1.4, (t) => {
    plane.a = smooth(t / 1.3);
  });
  plane.a = 1;
  a.setPose('throw_ready');
  yield* wait(sim, 0.35);
  a.play('throw');
  yield* wait(sim, 0.22);
  // The throw: a long arc, the plane gliding level at the end.
  const sx = a.x + a.dir * a.size * 0.4;
  const sy = a.y - a.size * 0.85;
  const hit = chance(a, 0.4);
  const tx = b.x - b.dir * 0 + (hit ? 0 : 0);
  const ty = b.y - b.size * (hit ? 0.95 : 0.55);
  sim.dropProp(plane);
  plane.dropped = false;
  plane.physics = false;
  plane.ttl = 0;
  plane.alpha = 1;
  plane.a = 1;
  const flight = 1.5;
  b.look = { x: sx, y: sy };
  yield* waitWith(sim, flight, (t) => {
    const k = t / flight;
    plane.x = sx + (tx - sx) * smooth(k * 0.95 + 0.05 * k);
    plane.y = sy + (ty - sy) * k - Math.sin(Math.PI * k) * a.size * 0.9;
    plane.rot =
      Math.atan2(ty - sy + Math.cos(Math.PI * k) * -Math.PI * a.size * 0.9, tx - sx) * 0.7;
    plane.b = k;
  });
  b.look = null;
  plane.x = tx;
  plane.y = ty;
  if (hit) {
    // Bonk: it hits the nose, drops, stars.
    b.play('startle');
    sim.burst('star', b.x, b.y - b.size * 0.95, 4, {
      speed: 24,
      size: b.size * 0.12,
      life: 0.8,
      color: '#f5c542',
    });
    plane.physics = true;
    plane.vy = -80;
    plane.vx = -b.dir * 40;
    yield* wait(sim, 0.9);
    yield* all(gesture(sim, a, 'laugh'), gesture(sim, b, 'embarrassed'));
    sim.retireProp(plane, 0.4);
  } else {
    b.play('catch');
    plane.physics = false;
    sim.removeProp(plane);
    const held = sim.spawnProp('plane', { a: 1, scale: 1 }, b, 'hands');
    yield* wait(sim, 0.6);
    yield* all(gesture(sim, b, 'cheer_jump'), gesture(sim, a, 'clap'));
    sim.retireProp(held, 0.3);
  }
  yield* wait(sim, 0.3);
}

// ---- 26.

export function* jugglingPass(sim: Simulation, _lead: Buddy, members: Buddy[]): Script {
  const [a, b] = members as [Buddy, Buddy];
  yield* invite(sim, a, [b]);
  const c = meetingX(sim, members, 260);
  const gap = a.size * 2.6;
  yield* gather(sim, [a, b], [c - gap / 2, c + gap / 2]);
  yield* faceEachOther(sim, a, b);
  const colors = ['#f28b82', '#74b9e8', '#e8c547'] as const;
  const balls = colors.map((col, i) =>
    sim.spawnProp('juggle', { b: i, color: col, scale: 0.01 }, a, 'hands'),
  );
  a.setPose('juggle');
  yield* waitWith(sim, 0.5, (t) => {
    for (const p of balls) p.scale = smooth(t / 0.4);
  });
  for (const p of balls) p.scale = 1;
  yield* wait(sim, rnd(a, 2.2, 3.2));
  // Pass one ball to the friend: it arcs across, they catch it and juggle on
  const pass = balls[2]!;
  const sx = a.x + a.dir * a.size * 0.3;
  const sy = a.y - a.size * 0.9;
  a.owned.delete(pass);
  pass.owner = null;
  pass.slot = null;
  a.play('throw');
  yield* wait(sim, 0.18);
  yield* waitWith(sim, 0.9, (t) => {
    const k = t / 0.9;
    pass.x = sx + (b.x - sx) * k;
    pass.y = sy + (b.y - b.size * 0.8 - sy) * k - Math.sin(Math.PI * k) * a.size * 0.9;
  });
  b.play('catch');
  sim.removeProp(pass);
  const mine = sim.spawnProp('juggle', { b: 0, color: colors[2], scale: 1 }, b, 'hands');
  yield* wait(sim, 0.5);
  b.setPose('juggle');
  yield* wait(sim, rnd(a, 1.2, 2));
  // A drop
  const dropped = balls[1]!;
  sim.dropProp(dropped);
  dropped.vx = 20;
  dropped.vy = -120;
  dropped.ttl = 1.6;
  dropped.dropped = false;
  a.setPose('stand');
  b.setPose('stand');
  yield* all(gesture(sim, a, 'startle'), gesture(sim, b, 'laugh'));
  yield* wait(sim, 0.2);
  yield* all(gesture(sim, a, 'bow'), gesture(sim, b, 'bow'));
  for (const p of [balls[0]!, mine]) sim.retireProp(p, 0.3);
}

// ---- 22

export function* piggyback(sim: Simulation, _lead: Buddy, members: Buddy[]): Script {
  const [rider, carrier] = members as [Buddy, Buddy];
  yield* invite(sim, rider, [carrier]);
  const dir: 1 | -1 = rider.x < carrier.x ? 1 : -1;
  // The rider runs up behind the carrier, who bends over.
  const back = carrier.x - dir * carrier.size * 0.5;
  yield* all(
    walkTo(sim, rider, back - dir * rider.size * 1.1, { run: true }),
    turnTo(sim, carrier, dir, 1.0),
  );
  carrier.setPose('carry_back');
  carrier.play('sit_down', 1.4);
  yield* wait(sim, 0.45);
  yield* turnTo(sim, rider, dir, 1.0);
  // Hop on
  yield* jump(sim, rider, {
    dx: back - rider.x + dir * rider.size * 0.05,
    height: rider.size * 0.5,
    crouch: 0.14,
    land: false,
    landY: rider.y - carrier.size * 0.5,
  });
  rider.setPose('ride');
  const follow = () => {
    rider.x = carrier.x - dir * carrier.size * 0.1;
    rider.y = carrier.y - carrier.size * 0.5;
    rider.dir = carrier.dir;
    rider.yawTarget = carrier.yawTarget;
  };
  follow();
  yield* wait(sim, 0.35);
  // Carried 200 px (a trundling walk), both bouncing a little.
  const dist = 200 * (carrier.size / 64);
  const goal = sim.world.clampX(carrier.x + dir * dist, carrier.size * 0.6);
  carrier.setPose('carry_back');
  const walk = walkTo(sim, carrier, goal, { pace: 0.8, noWindup: true });
  for (;;) {
    follow();
    if (walk.next().done) break;
    yield;
  }
  follow();
  yield* wait(sim, 0.3);
  // Hop off.
  rider.setPose('stand');
  carrier.setPose('stand');
  yield* jump(sim, rider, {
    dx: dir * rider.size * 0.5,
    height: rider.size * 0.3,
    crouch: 0.06,
    landY: sim.world.floorYFor(rider.depth),
  });
  yield* all(gesture(sim, rider, 'bow'), gesture(sim, carrier, 'laugh'));
}

// ---- 19

export function* soccerPenalty(sim: Simulation, _lead: Buddy, members: Buddy[]): Script {
  const [kicker, keeper] = members as [Buddy, Buddy];
  const w = sim.world;
  const size = kicker.size;
  yield* invite(sim, kicker, [keeper]);
  // The net goes against whichever wall has the room; the spot is 3.6 heights out from it
  const side: 1 | -1 = kicker.x < w.centerX ? -1 : 1; // net on the left (-1) or right (+1)
  const netX = side === -1 ? size * 1.0 : w.width - size * 1.0;
  const ballX = netX - side * size * 3.6;
  // Keeper in front of the net, kicker behind the ball
  const keeperX = netX - side * size * 0.95;
  const kickerX = ballX - side * size * 1.1;
  yield* gather(sim, [keeper, kicker], [keeperX, kickerX], { keepRoles: true });
  keeper.faceCamera();
  keeper.setPose('keeper');
  const net = sim.spawnProp('net', { x: netX, y: w.floorY, a: 0, b: 0, scale: 1 });
  kicker.owned.add(net);
  const ball = sim.spawnProp('ball', { x: ballX, y: w.floorY - size * 2.2, physics: false });
  kicker.owned.add(ball);
  // The net unfolds, the ball drops and bounces once onto the spot.
  const drop = waitWith(sim, 0.9, (t) => {
    net.a = smooth(t / 0.8);
  });
  const fallVy = 0;
  void fallVy;
  ball.physics = true;
  ball.vx = 0;
  yield* drop;
  net.a = 1;
  for (let i = 0; i < 80 && (ball.y < w.floorY - 0.5 || Math.abs(ball.vy) > 30); i++) yield;
  ball.physics = false;
  ball.y = w.floorY;
  ball.vy = 0;
  yield* turnTo(sim, kicker, side, 0.95);
  kicker.setPose('kick_ready');
  yield* wait(sim, 0.7);
  // Step back (two small steps), a beat, then the run-up
  yield* walkTo(sim, kicker, kickerX - side * size * 0.5, { pace: 0.6 });
  yield* turnTo(sim, kicker, side, 0.95);
  yield* wait(sim, 0.5);
  yield* walkTo(sim, kicker, ballX - side * size * 0.32, { run: true, noWindup: false });
  // Kick.
  kicker.play('kick');
  yield* wait(sim, 0.2 / kicker.rate);
  const goal = chance(kicker, 0.6);
  const targetX = goal ? netX + side * size * 0.1 * -1 : keeperX;
  const targetY = goal ? w.floorY - size * (0.3 + kicker.rng() * 0.4) : w.floorY - size * 0.6;
  const startX = ball.x;
  const startY = ball.y;
  sim.burst('dust', ball.x, ball.y, 3, { speed: 40, size: 5, life: 0.3, vy: 8 });
  // keeper dives: toward the ball on a save, the other way on a goal.
  const diveDir: 1 | -1 = goal
    ? ((-Math.sign(targetX - keeperX) || 1) as 1 | -1)
    : ((Math.sign(targetX - keeperX) || (side === 1 ? 1 : -1)) as 1 | -1);
  keeper.face(diveDir, 1.0);
  keeper.play('dive');
  const flight = 0.62;
  yield* waitWith(sim, flight, (t) => {
    const k = t / flight;
    ball.x = startX + (targetX - startX) * k;
    ball.y = startY + (targetY - startY) * k - Math.sin(Math.PI * k) * size * 0.7;
    ball.rot += sim.dt * 14 * side;
    // The keeper flies sideways and down
    keeper.x = clamp(keeperX + diveDir * size * 0.9 * smooth(k * 1.1), keeper.minX, keeper.maxX);
    keeper.y = w.floorYFor(keeper.depth) - Math.sin(Math.PI * Math.min(1, k * 1.1)) * size * 0.25;
  });
  keeper.y = w.floorYFor(keeper.depth);
  if (goal) {
    // the net ripples, the ball drops inside it.
    net.b = 1;
    ball.x = netX;
    ball.physics = true;
    ball.vx = side * 40;
    ball.vy = -60;
    sim.burst('confetti', netX, w.floorY - size * 0.6, 12, {
      speed: 140,
      size: 5,
      life: 0.9,
      gravity: 320,
      vy: 80,
      colors: BLOCK_COLORS,
    });
    yield* wait(sim, 0.4);
    yield* all(gesture(sim, kicker, 'cheer_jump'), gesture(sim, keeper, 'slump_in'));
    yield* gesture(sim, kicker, 'cheer_jump');
  } else {
    // Saved: the ball bounces off the gloves
    ball.physics = true;
    ball.vx = -side * rnd(kicker, 120, 200);
    ball.vy = -rnd(kicker, 260, 360);
    yield* wait(sim, 0.4);
    yield* all(gesture(sim, kicker, 'slump_in'), gesture(sim, keeper, 'cheer_jump'));
    yield* gesture(sim, keeper, 'thumbs_up');
  }
  // Pack up.
  keeper.setPose('stand');
  kicker.setPose('stand');
  sim.retireProp(ball, 0.4);
  yield* waitWith(sim, 0.7, (t) => {
    net.a = 1 - smooth(t / 0.6);
  });
  sim.removeProp(net);
  yield* wait(sim, 0.2);
}

// ---- 21.

export function* tag(sim: Simulation, _lead: Buddy, members: Buddy[]): Script {
  const w = sim.world;
  yield* invite(sim, members[0]!, members.slice(1));
  let it = members[0]!;
  const speedOf = (m: Buddy, chasing: boolean) => m.size * (chasing ? 1.25 : 1.45) * m.speedMul;
  const dirs = new Map<Buddy, 1 | -1>();
  const turnAt = new Map<Buddy, number>();
  for (const m of members) {
    dirs.set(m, m.x < w.centerX ? 1 : -1);
    turnAt.set(m, rnd(m, 1.0, 1.8));
    m.gait = 'run';
    m.setPose('stand');
  }
  for (let round = 0; round < 3; round++) {
    // The one who is "it" taps the nearest runner, then the chase is on.
    const runners = members.filter((m) => m !== it);
    it.play('tag');
    let t = 0;
    const chaseTime = rnd(it, 2.4, 3.2);
    while (t < chaseTime) {
      t += sim.dt;
      const target = runners.reduce(
        (best, r) => (Math.abs(r.x - it.x) < Math.abs(best.x - it.x) ? r : best),
        runners[0]!,
      );
      for (const m of members) {
        let dir = dirs.get(m)!;
        let v: number;
        if (m === it) {
          dir = target.x >= it.x ? 1 : -1;
          v = speedOf(m, true);
        } else {
          // Runners dart away and change their minds now and then.
          if (t > (turnAt.get(m) ?? 0)) {
            turnAt.set(m, t + rnd(m, 1.1, 2.0));
            dir = m.rng() < 0.5 ? ((Math.sign(m.x - it.x) || 1) as 1 | -1) : (-dir as 1 | -1);
          }
          if (m.x < m.size * 1.2) dir = 1;
          if (m.x > w.width - m.size * 1.2) dir = -1;
          v = speedOf(m, false);
        }
        dirs.set(m, dir);
        if (m.dir !== dir) m.face(dir, 1.1);
        m.gait = 'run';
        m.x = clamp(m.x + dir * v * sim.dt, m.minX, m.maxX);
        if (sim.rng() < sim.dt * 3)
          sim.burst('dust', m.x, m.y, 1, { speed: 14, size: 4, life: 0.3, vy: 4 });
      }
      yield;
    }
    // close the gap, tag!
    for (const m of members) m.gait = 'stand';
    const target = runners.reduce(
      (best, r) => (Math.abs(r.x - it.x) < Math.abs(best.x - it.x) ? r : best),
      runners[0]!,
    );
    it.x = clamp(target.x - (target.x >= it.x ? 1 : -1) * it.size * 0.55, it.minX, it.maxX);
    it.face(target.x >= it.x ? 1 : -1, 1.0);
    target.face(it.x >= target.x ? 1 : -1, 0.9);
    it.play('tag');
    yield* wait(sim, 0.2);
    target.play('startle');
    sim.burst('spark', (it.x + target.x) / 2, it.y - it.size * 0.7, 4, {
      speed: 50,
      size: 4,
      life: 0.25,
      color: '#ffd166',
    });
    yield* wait(sim, 0.6);
    it = target;
  }
  for (const m of members) m.gait = 'stand';
  yield* all(...members.map((m) => gesture(sim, m, 'laugh')));
}

// ---- 27

export function* coopTower(sim: Simulation, _lead: Buddy, members: Buddy[]): Script {
  const [a, b] = members as [Buddy, Buddy];
  const w = sim.world;
  yield* invite(sim, a, [b]);
  const blockPx = w.unit * 0.2;
  const c = meetingX(sim, members, 300);
  const gap = a.size * 2.2;
  yield* gather(sim, [a, b], [c - gap / 2, c + gap / 2]);
  yield* faceEachOther(sim, a, b);
  const towerX = c;
  const blocks = Array.from({ length: 6 }, (_, i) =>
    sim.spawnProp('block', {
      x:
        c + (i % 2 === 0 ? -1 : 1) * (a.size * 0.5 + blockPx * (1 + Math.floor(i / 2) * 1.2)) * 1.2,
      y: w.floorY,
      color: BLOCK_COLORS[i % BLOCK_COLORS.length]!,
      scale: 0.01,
    }),
  );
  for (const p of blocks) a.owned.add(p);
  for (let t = 0; t < 0.4; t += sim.dt) {
    for (const p of blocks) p.scale = smooth(t / 0.35);
    yield;
  }
  for (const p of blocks) p.scale = 1;
  const place = function* (builder: Buddy, i: number): Script {
    const block = blocks[i]!;
    builder.setPose('build');
    builder.play('stack');
    yield* wait(sim, 0.35);
    const fx = block.x;
    const fy = block.y;
    const toY = w.floorY - i * blockPx;
    let t = 0;
    while (t < 0.5) {
      t += sim.dt;
      const k = smooth(t / 0.5);
      block.x = fx + (towerX - fx) * k;
      block.y = fy + (toY - fy) * k - Math.sin(Math.PI * k) * blockPx * 1.7;
      yield;
    }
    block.x = towerX;
    block.y = toY;
    sim.burst('spark', towerX, toY - blockPx * 0.5, 1, { speed: 14, size: 3.5, life: 0.2 });
    yield* wait(sim, 0.3);
  };
  // Alternate bricks
  for (let i = 0; i < 4; i++) yield* place(i % 2 === 0 ? a : b, i);
  // The last two are too high to reach: one lifts the other
  a.setPose('lift');
  yield* wait(sim, a.play('sit_down', 1.2) * 0.8);
  yield* wait(sim, 0.2);
  const upY = a.y - a.size * 0.55;
  yield* waitWith(sim, 0.5, (t) => {
    b.x = a.x + a.dir * a.size * 0.05;
    b.y = a.y + (upY - a.y) * smooth(t / 0.4);
  });
  b.setPose('build');
  yield* place(b, 4);
  yield* place(b, 5);
  yield* waitWith(sim, 0.4, (t) => {
    b.y = upY + (a.y - upY) * smooth(t / 0.35);
  });
  b.y = w.floorYFor(b.depth);
  a.setPose('stand');
  b.setPose('stand');
  yield* all(gesture(sim, a, 'cheer_jump'), gesture(sim, b, 'cheer_jump'));
  yield* gesture(sim, a, 'thumbs_up');
  for (const p of blocks) sim.retireProp(p, 0.5);
  yield* wait(sim, 0.4);
}

// ---- 28.

export function* napPile(sim: Simulation, lead: Buddy, members: Buddy[]): Script {
  const c = meetingX(sim, members, members.length * lead.size * 0.7);
  const spacing = lead.size * 0.62;
  const xs = members.map((_, i) => c + (i - (members.length - 1) / 2) * spacing);
  yield* gather(sim, members, xs);
  // lean together: everyone sits, leaning on the neighbour, in a shared snore rhythm.
  yield* all(
    ...members.map((m, i) =>
      (function* () {
        m.face(i < members.length / 2 ? 1 : -1, 0.5);
        m.setPose('sit_lean');
        yield* wait(sim, i * 0.12);
        yield* wait(sim, m.play('sit_down') * 0.9);
      })(),
    ),
  );
  const total = rnd(lead, 60, 150);
  const rhythm = 0.22;
  let t = 0;
  let last = -1;
  while (t < total) {
    t += sim.dt;
    const cycle = Math.floor(t * rhythm);
    if (cycle !== last) {
      last = cycle;
      const m = members[cycle % members.length]!;
      sim.burst('zzz', m.x + m.dir * m.size * 0.2, m.y - m.size * 0.7, 1, {
        speed: 6,
        size: 9,
        life: 2.4,
        vy: 12,
      });
    }
    for (const m of members) {
      m.phase = (t * rhythm) % 1; // one shared rhythm
      m.phaseRate = 0;
    }
    yield;
  }
  for (const m of members) m.setPose('stand');
  yield* all(
    ...members.map((m) =>
      (function* () {
        m.setPose('stand');
        yield* wait(sim, m.play('stand_up') * 0.9);
      })(),
    ),
  );
}

// Gravity is shared with the physics module (kept referenced for the soccer arc tuning).
export const SOCCER_GRAVITY = GRAVITY;
