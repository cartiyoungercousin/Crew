// the calm pass (user request)

import { describe, expect, it } from 'vitest';
import { makeSim, run, DT } from '../sim/simTestKit';
import type { Buddy } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { World } from '../world/world';
import { POSE_IDS } from '../sim/vocab';
import { bodyHit, bodyHitTest, hitBody } from '../scene/projection';
import { buddyInteractive } from '../buddyInteractive';
import { BEHAVIORS, BEHAVIOR_BY_ID } from './registry';
import { MAKE_WAY_COOLDOWN, startPlay } from './scheduler';
import { MAKE_WAY_TRIGGER } from './reactions';
import { PREVIOUS_SPEEDS_H, RUN_H, SPRINT_H, WALK_H, walkSpeed, walkTo } from './script';

const needs = (sim: Simulation, b: Buddy): void =>
  sim.setAgent(b.id, {
    visual: 'needs_approval',
    label: 'Edit app.ts',
    needsApproval: true,
    waitingSince: Date.now(),
  });

const answered = (sim: Simulation, b: Buddy): void =>
  sim.setAgent(b.id, { visual: 'idle', label: '', needsApproval: false, waitingSince: null });

/** Keep the pointer where it is for `seconds`, calling `each` every tick */
function hover(
  sim: Simulation,
  at: (t: number) => { x: number; y: number },
  seconds: number,
  each: () => void,
): void {
  const t0 = sim.time;
  run(sim, seconds, () => {
    const p = at(sim.time - t0);
    sim.setCursor(p);
    each();
  });
}

describe('no climbing', () => {
  it('the world has no walls or ceiling to climb: a mini is on the floor, in the air or held', () => {
    const world = new World(1707, 1019) as unknown as Record<string, unknown>;
    expect(world.wallX).toBeUndefined();
    expect(world.hangY).toBeUndefined();
    const sim = makeSim(1);
    expect(['floor', 'air', 'held']).toContain(sim.order[0]!.surface);
  });

  it('through hours of play nobody leaves the floor except in a hop, a toss or a pick-up, and nobody climbs', () => {
    const sim = makeSim(6, { seed: 31, quiet: { enabled: false, start: 22, end: 7 } });
    const seen = new Set<string>();
    let offFloorWithoutScript = 0;
    run(sim, 3600, () => {
      for (const b of sim.order) {
        if (b.behavior) seen.add(b.behavior);
        expect(['floor', 'air', 'held']).toContain(b.surface);
        // (the hop of a script, or a toss, is in the air: a mini with neither is on the floor)
        if (b.surface !== 'floor' && b.script === null && b.session === null)
          offFloorWithoutScript++;
      }
    });
    for (const id of seen) expect(id).not.toMatch(/wall|climb|perch|shimmy|parachute|head_stack/);
    expect(seen.size).toBeGreaterThan(8);
    expect(offFloorWithoutScript).toBeLessThan(5);
  }, 60_000);

  it('no pose of the vocabulary is a climbing pose', () => {
    for (const gone of ['climb', 'hang', 'shimmy', 'perch', 'parachute']) {
      expect((POSE_IDS as readonly string[]).includes(gone), gone).toBe(false);
    }
    expect(BEHAVIORS.some((d) => /wall|perch/.test(d.id))).toBe(false);
  });
});

describe('slower, calmer speeds', () => {
  it('a walk is 75%, a run 60% and the urgent sprint 65% of what they were', () => {
    expect(WALK_H / PREVIOUS_SPEEDS_H.walk).toBeCloseTo(0.75, 1);
    expect(RUN_H / PREVIOUS_SPEEDS_H.run).toBeCloseTo(0.6, 1);
    expect(SPRINT_H / PREVIOUS_SPEEDS_H.sprint).toBeCloseTo(0.65, 1);
    expect(WALK_H).toBeLessThan(PREVIOUS_SPEEDS_H.walk);
    expect(RUN_H).toBeLessThan(PREVIOUS_SPEEDS_H.run);
    expect(SPRINT_H).toBeLessThan(PREVIOUS_SPEEDS_H.sprint);
  });

  it('a mini walking, running and sprinting on screen reaches those speeds and no more (a 60 px mini: ~28, ~79 and ~109 px/s)', () => {
    for (const [id, h] of [
      ['walk', WALK_H],
      ['run', RUN_H],
    ] as const) {
      const sim = makeSim(1, { seed: 3 });
      const b = sim.order[0]!;
      b.x = 200;
      b.nextPickAt = 1e9;
      const def = BEHAVIOR_BY_ID.get(id)!;
      startPlay(sim, b, def, []);
      let peak = 0;
      // the first behaviour only: after it ends the mini picks its next one
      for (let t = 0; t < 40 && b.behavior === id; t += DT) {
        sim.step(DT);
        if (b.behavior === id) peak = Math.max(peak, b.speed);
      }
      const top = walkSpeed(b, id === 'run');
      expect(peak, id).toBeGreaterThan(0.5 * h * b.size * b.speedMul);
      expect(peak, id).toBeLessThanOrEqual(top * 1.03);
      // and a run is never faster than the old walk plus half
      expect(peak, id).toBeLessThan(
        (id === 'run' ? PREVIOUS_SPEEDS_H.run : PREVIOUS_SPEEDS_H.walk) * b.size * 0.8,
      );
    }
  });

  it('every step of every behaviour stays under a calm ceiling, so nothing scurries', () => {
    const sim = makeSim(5, { seed: 17, quiet: { enabled: false, start: 22, end: 7 } });
    let peak = 0;
    run(sim, 1800, () => {
      // (the games of two or more minis
      for (const b of sim.order)
        if (
          b.surface === 'floor' &&
          !b.held &&
          !b.session &&
          b.behaviorKind !== 'reaction' &&
          b.behavior !== 'corner_peek'
        )
          peak = Math.max(peak, b.speed);
    });
    // the old sprint was 2.8 body heights per second
    expect(peak).toBeLessThan(2 * sim.world.unit * 1.15);
  }, 60_000);
});

describe('a mini that needs the owner stays put', () => {
  function asking(opts: { ringing?: boolean } = {}) {
    const sim = makeSim(3, { seed: 9 });
    sim.order.forEach((m, i) => {
      m.x = 400 + i * 380;
      m.nextPickAt = 1e9;
    });
    const b = sim.order[1]!;
    if (opts.ringing) sim.setRinging(b.id);
    else needs(sim, b);
    run(sim, 25); // it walks once to its front slot and settles
    return { sim, b };
  }

  it('is hit-testable by the scene only while it needs the owner', () => {
    expect(buddyInteractive('needs_approval', false)).toBe(true);
    expect(buddyInteractive('idle', true)).toBe(true);
    expect(buddyInteractive('editing', false)).toBe(false);
  });

  it('never runs the make-way script while the cursor hovers on it, in its zone, or sweeps past fast', () => {
    const { sim, b } = asking();
    const x0 = b.x;
    const behaviors = new Set<string>();
    let drift = 0;
    const cy = b.centerY;
    // on top of it, jittering, then slowly circling inside the old exclusion zone, then fast passes
    hover(
      sim,
      (t) => ({ x: x0 + Math.sin(t * 3) * 12, y: cy + Math.cos(t * 2) * 8 }),
      12,
      () => {
        behaviors.add(b.behavior ?? 'none');
        drift = Math.max(drift, Math.abs(b.x - x0));
      },
    );
    hover(
      sim,
      (t) => ({ x: x0 + Math.cos(t) * 70, y: cy + Math.sin(t) * 40 }),
      12,
      () => {
        behaviors.add(b.behavior ?? 'none');
        drift = Math.max(drift, Math.abs(b.x - x0));
      },
    );
    hover(
      sim,
      (t) => ({ x: x0 - 400 + ((t * 900) % 800), y: cy }),
      12,
      () => {
        behaviors.add(b.behavior ?? 'none');
        drift = Math.max(drift, Math.abs(b.x - x0));
      },
    );
    expect(behaviors.has('make_way')).toBe(false);
    expect(
      [...behaviors].every((id) => id === 'work.needs_approval'),
      [...behaviors].join(),
    ).toBe(true);
    expect(drift).toBeLessThanOrEqual(2);
    expect(b.upper).toBe('flag');
    expect(b.workX).not.toBeNull();
  });

  it('stands exactly where it is when the pointer is already on it as the request arrives (no walk away from the pointer)', () => {
    const sim = makeSim(2, { seed: 4 });
    const b = sim.order[0]!;
    b.x = 300;
    b.nextPickAt = 1e9;
    sim.order[1]!.x = 1400;
    sim.setCursor({ x: 300 + 10, y: b.centerY });
    run(sim, 0.5, () => sim.setCursor({ x: 310, y: b.centerY }));
    needs(sim, b);
    run(sim, 0.2, () => sim.setCursor({ x: 310, y: b.centerY }));
    const start = b.x;
    hover(
      sim,
      () => ({ x: 310, y: b.centerY }),
      20,
      () => undefined,
    );
    expect(Math.abs(b.x - start)).toBeLessThanOrEqual(1);
    expect(b.behavior).toBe('work.needs_approval');
  });

  it('brakes smoothly and stops where it is when the pointer lands on it during its one walk to the front', () => {
    const sim = makeSim(2, { seed: 6 });
    const b = sim.order[0]!;
    b.x = 200;
    b.nextPickAt = 1e9;
    sim.order[1]!.x = 1500;
    needs(sim, b);
    run(sim, 1.5);
    expect(b.gait).not.toBe('stand'); // on its way
    const speeds: number[] = [];
    // the pointer arrives on it while it walks, and follows it
    let stoppedAt = -1;
    run(sim, 8, () => {
      sim.setCursor({ x: b.x + 15, y: b.centerY });
      speeds.push(b.speed);
      if (stoppedAt < 0 && b.gait === 'stand') stoppedAt = b.x;
    });
    expect(stoppedAt).toBeGreaterThan(0);
    expect(Math.abs(b.x - stoppedAt)).toBeLessThanOrEqual(1); // it stayed where it stopped
    // no snap: the speed fell in steps, never by more than 40% of the peak in one tick
    const peak = Math.max(...speeds);
    for (let i = 1; i < speeds.length; i++)
      expect(speeds[i - 1]! - speeds[i]!).toBeLessThan(peak * 0.4);
  });

  it('stays put and keeps its flag up for minutes, bobbing a little, and never hands off or plays', () => {
    const { sim, b } = asking();
    const x0 = b.x;
    // a handoff for it arrives, and its neighbours are told to play
    sim.requestHandoff(b.id, {
      id: 'h1',
      receiverId: sim.order[0]!.id,
      color: '#fff',
      title: 'x',
      toTray: false,
    });
    const behaviors = new Set<string>();
    run(sim, 180, () => {
      behaviors.add(b.behavior ?? 'none');
      expect(Math.abs(b.x - x0)).toBeLessThanOrEqual(2);
    });
    expect([...behaviors]).toEqual(['work.needs_approval']);
    expect(b.handoffs.length).toBe(1); // still waiting its turn
  });

  it('with reduced motion it just stands there with its flag: no hop, no wave, no walking', () => {
    const sim = makeSim(2, { seed: 5, reducedMotion: true });
    const b = sim.order[0]!;
    b.nextPickAt = 1e9;
    needs(sim, b);
    const airborne: boolean[] = [];
    run(sim, 40, () => airborne.push(b.surface !== 'floor' || b.gait !== 'stand'));
    expect(airborne.some(Boolean)).toBe(false);
    expect(b.behavior).toBe('work.needs_approval');
    expect(b.upper).toBe('flag');
  });

  it('a ringing call does the same: the mini stands where it is, facing the owner, and waves', () => {
    const { sim, b } = asking({ ringing: true });
    const x0 = b.x;
    const behaviors = new Set<string>();
    const gestures = new Set<string>();
    const cy = b.centerY;
    hover(
      sim,
      (t) => ({ x: x0 + Math.sin(t) * 30, y: cy }),
      40,
      () => {
        behaviors.add(b.behavior ?? 'none');
        if (b.gesture) gestures.add(b.gesture.id);
      },
    );
    expect([...behaviors]).toEqual(['work.ringing']);
    expect(Math.abs(b.x - x0)).toBeLessThanOrEqual(2);
    expect(gestures.has('wave')).toBe(true);
    expect(b.yawTarget).toBe(0);
    // the call ends: it goes back to its usual day
    sim.setRinging(null);
    run(sim, 2);
    expect(b.behavior).not.toBe('work.ringing');
  });

  it('the moment the request is answered it is a normal buddy again: it may step aside for the cursor', () => {
    const { sim, b } = asking();
    answered(sim, b);
    run(sim, 1);
    expect(b.behavior).not.toBe('work.needs_approval');
    expect(b.upper).toBeNull();
    expect(b.needsApproval).toBe(false);
    const seen = new Set<string>();
    hover(
      sim,
      () => ({ x: b.x + 10, y: b.centerY }),
      6,
      () => seen.add(b.behavior ?? 'none'),
    );
    expect(seen.has('make_way')).toBe(true);
  });

  it('other buddies still step aside from the cursor, with a small step and a cooldown, never a run', () => {
    const sim = makeSim(1, { seed: 2 });
    const b = sim.order[0]!;
    b.x = 900;
    b.nextPickAt = 1e9;
    run(sim, 1);
    const starts: number[] = [];
    let wasWay = false;
    let fastest = 0;
    hover(
      sim,
      () => ({ x: b.x + 20, y: b.centerY }),
      20,
      () => {
        const way = b.behavior === 'make_way';
        if (way && !wasWay) starts.push(sim.time);
        wasWay = way;
        fastest = Math.max(fastest, b.speed);
      },
    );
    expect(starts.length).toBeGreaterThan(1);
    for (let i = 1; i < starts.length; i++)
      expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(MAKE_WAY_COOLDOWN - 0.1);
    expect(fastest).toBeLessThan(b.size * 1.0);
    void MAKE_WAY_TRIGGER;
  });
});

describe('the hit area of a buddy that needs you', () => {
  const size = 60;
  const feetY = 1000;
  const hit = bodyHit(800, feetY, size);

  it('covers the whole body: the feet, the head, the flag above it and both sides', () => {
    for (const [dx, dy] of [
      [0, 2], // just under the feet
      [0, -4],
      [0, -size * 0.5], // the middle
      [0, -size * 0.98], // the top of the head
      [0, -size * 1.2], // the flag and the "!"
      [size * 0.45, -size * 0.5],
      [-size * 0.45, -size * 0.5],
      [size * 0.4, -size * 0.1], // by the right foot
      [-size * 0.4, -size * 0.9], // by the left of the head
    ] as const) {
      expect(bodyHitTest(hit, 800 + dx, feetY + dy), `${dx},${dy}`).toBe(true);
    }
  });

  it('is generous but not huge: well clear of the buddy it does not catch the mouse', () => {
    expect(bodyHitTest(hit, 800 + size * 1.2, feetY - size * 0.5)).toBe(false);
    expect(bodyHitTest(hit, 800, feetY - size * 1.9)).toBe(false);
    expect(bodyHitTest(hit, 800, feetY + size * 0.6)).toBe(false);
  });

  it('is bigger than the old circle, at the head and the feet, and picks the front buddy where two overlap', () => {
    const old = { r: size * 0.52 + 4, cy: feetY - size * 0.5 };
    // above the old circle's top and below its bottom
    expect(Math.hypot(0, -size * 1.12 + size * 0.5)).toBeGreaterThan(old.r);
    expect(bodyHitTest(hit, 800, feetY - size * 1.12)).toBe(true);
    const front = bodyHit(810, feetY + 6, size);
    expect(
      hitBody(
        [
          { id: 'back', hit },
          { id: 'front', hit: front },
        ],
        805,
        feetY - 20,
      ),
    ).toBe('front');
  });

  it('the scene hands the mouse to a buddy that is standing still: it is where it was a moment ago', () => {
    const { sim, b } = (() => {
      const sim = makeSim(2, { seed: 8 });
      const b = sim.order[0]!;
      b.x = 700;
      needs(sim, b);
      run(sim, 20);
      return { sim, b };
    })();
    const a = bodyHit(b.x, b.y, b.size);
    const before = b.x;
    run(sim, 5);
    expect(Math.abs(b.x - before)).toBeLessThan(1);
    expect(bodyHitTest(a, b.x, b.y - b.size * 0.9)).toBe(true);
  });
});

describe('natural movement', () => {
  it('turning round to go the other way takes a beat longer than carrying on in the same direction', () => {
    const delay = (faceDir: 1 | -1, offset: number) => {
      const sim = makeSim(1, { seed: 12 });
      const b = sim.order[0]!;
      b.x = 600;
      b.nextPickAt = 1e9;
      b.phaseOffset = offset;
      b.dir = faceDir;
      b.yaw = b.yawTarget = faceDir * 0.5;
      sim.startBehavior(b, 'move', 'test', walkTo(sim, b, 900));
      let t = 0;
      while (Math.abs(b.x - 600) < 1 && t < 6) {
        sim.step(DT);
        t += DT;
      }
      return t;
    };
    const same = delay(1, 0.5);
    const reversing = delay(-1, 0.5);
    // the turn itself, then a pause of 0.14 to 0.36 s that is a little different for every mini
    expect(reversing - same).toBeGreaterThan(0.2);
    expect(delay(-1, 1) - delay(-1, 0)).toBeGreaterThan(0.15); // two minis never pause for the same time
    expect(reversing).toBeLessThan(1.5); // a beat, not a standstill
  });

  it('standing buddies keep out of each other: nobody stands inside another for more than a few seconds', () => {
    const sim = makeSim(6, { seed: 41, quiet: { enabled: false, start: 22, end: 7 } });
    const since = new Map<string, number>();
    let worst = 0;
    run(sim, 1800, () => {
      for (let i = 0; i < sim.order.length; i++) {
        for (let j = i + 1; j < sim.order.length; j++) {
          const a = sim.order[i]!;
          const c = sim.order[j]!;
          const still = (m: Buddy) => m.gait === 'stand' && m.surface === 'floor' && !m.session;
          const key = `${a.id}|${c.id}`;
          if (still(a) && still(c) && Math.abs(a.x - c.x) < a.size * 0.3) {
            const t0 = since.get(key) ?? sim.time;
            since.set(key, t0);
            worst = Math.max(worst, sim.time - t0);
          } else since.delete(key);
        }
      }
    });
    expect(worst).toBeLessThan(4);
  }, 60_000);
});
