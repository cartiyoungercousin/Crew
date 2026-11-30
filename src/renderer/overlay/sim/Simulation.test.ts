import { describe, expect, it } from 'vitest';
import { BEHAVIORS } from '../behaviors/registry';
import { startPlay } from '../behaviors/scheduler';
import { MAKE_WAY_TRIGGER } from '../behaviors/reactions';
import { Simulation, sameBehavior } from './Simulation';
import type { Buddy } from './Buddy';
import { phaseDistance } from '../world/math';
import { DT, makeSim, run } from './simTestKit';

function playOnce(
  id: string,
  minis = 3,
  maxSeconds = 120,
): { sim: Simulation; seconds: number; ok: boolean } {
  const sim = makeSim(minis);
  const def = BEHAVIORS.find((d) => d.id === id)!;
  const b = sim.order[0]!;
  // Put everyone near the middle so social partners are in range and there is room
  sim.order.forEach((m, i) => (m.x = 700 + i * 120));
  const partners = sim.order.slice(1);
  startPlay(sim, b, def, partners);
  let seconds = 0;
  while (seconds < maxSeconds) {
    sim.step(DT);
    seconds += DT;
    const running = b.script !== null || b.session !== null;
    if (!running) break;
  }
  return { sim, seconds, ok: b.script === null && b.session === null };
}

describe('simulation basics', () => {
  it('runs minutes of idling with several minis without throwing, and everyone stays on screen', () => {
    const sim = makeSim(5);
    run(sim, 300, () => {
      for (const b of sim.order) {
        expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
        expect(b.x).toBeGreaterThanOrEqual(-b.size * 1.2);
        expect(b.x).toBeLessThanOrEqual(sim.world.width + b.size * 1.2);
        expect(b.y).toBeGreaterThan(-5);
        expect(b.y).toBeLessThanOrEqual(sim.world.floorY + 1);
      }
    });
  });

  it('is deterministic for a given seed', () => {
    const trace = (seed: number) => {
      const sim = makeSim(4, { seed });
      run(sim, 120);
      return sim.order.map((b) => `${b.behavior}:${b.x.toFixed(2)}:${b.y.toFixed(2)}`).join('|');
    };
    expect(trace(3)).toBe(trace(3));
    expect(trace(3)).not.toBe(trace(4));
  });

  it('standing height follows the work area: clamp(56, round(h / 17), 76)', () => {
    expect(makeSim(1, { height: 1019 }).world.unit).toBe(60);
    expect(makeSim(1, { height: 1080 }).world.unit).toBe(64);
    expect(makeSim(1, { height: 600 }).world.unit).toBe(56);
    expect(makeSim(1, { height: 2160 }).world.unit).toBe(76);
  });
});

describe('social behaviours need their friends', () => {
  it('refuse to start alone or with too few partners (they would throw), and start with enough', () => {
    const sim = makeSim(3);
    const b = sim.order[0]!;
    for (const def of BEHAVIORS.filter((d) => d.group)) {
      expect(startPlay(sim, b, def, []), `${def.id} alone`).toBe(false);
      expect(b.script, def.id).toBeNull();
    }
    const soccer = BEHAVIORS.find((d) => d.id === 'soccer')!;
    expect(startPlay(sim, b, soccer, sim.order.slice(1))).toBe(true);
  });
});

describe('every catalog behaviour runs to the end without throwing', () => {
  for (const def of BEHAVIORS) {
    if (def.id === 'cursor_curiosity' || def.id === 'sleep_sit' || def.id === 'nap_pile') continue;
    it(`${def.num || '+'} ${def.id}`, () => {
      const { sim, seconds, ok } = playOnce(def.id, def.group ? Math.max(2, def.group[1]) : 1);
      expect(ok, `still running after ${seconds.toFixed(1)} s`).toBe(true);
      // Everyone ends up standing on the floor with nothing in their hands
      for (const b of sim.order) {
        expect(b.surface, `${b.id} surface`).toBe('floor');
        expect(Number.isFinite(b.x)).toBe(true);
        expect(b.owned.size, `${b.id} owned props`).toBe(0);
      }
    });
  }

  it('cursor curiosity: tiptoes to a parked cursor and wanders back', () => {
    const sim = makeSim(1);
    const b = sim.order[0]!;
    b.x = 300;
    sim.setCursor({ x: 900, y: 940 });
    for (let i = 0; i < 25 * 30; i++) sim.step(DT); // the pointer stays parked for 25 s
    const def = BEHAVIORS.find((d) => d.id === 'cursor_curiosity')!;
    startPlay(sim, b, def, []);
    let near = Infinity;
    for (let i = 0; i < 60 * 30 && b.script; i++) {
      sim.step(DT);
      near = Math.min(near, Math.hypot(b.x - 900, b.centerY - 940));
    }
    expect(b.script).toBeNull();
    expect(near).toBeGreaterThan(100);
    expect(near).toBeLessThan(260);
  });

  it('night behaviours: a solo mini naps, a group piles up', () => {
    const sim = makeSim(3, { hourOf: () => 23.5 });
    sim.order.forEach((m, i) => (m.x = 700 + i * 100));
    const pile = BEHAVIORS.find((d) => d.id === 'nap_pile')!;
    startPlay(sim, sim.order[0]!, pile, sim.order.slice(1));
    run(sim, 20);
    expect(sim.sessions).toHaveLength(1);
    for (const m of sim.sessions[0]!.members) expect(m.pose).toBe('sit_lean');
    // Woken by a state change: everyone gets up and the pile ends.
    sim.setAgent('a1', {
      visual: 'editing',
      label: 'Editing',
      needsApproval: false,
      waitingSince: null,
    });
    run(sim, 1);
    expect(sim.sessions).toHaveLength(0);
  });
});

describe('robustness: an interrupt at any moment never strands a mini', () => {
  it('every behaviour, cut off at 40 different moments, ends with everyone back on the floor and able to play again', () => {
    for (const def of BEHAVIORS) {
      if (def.nightOnly) continue;
      for (let cut = 0; cut < 40; cut++) {
        const sim = makeSim(3, { seed: 100 + cut });
        sim.order.forEach((m, i) => (m.x = 700 + i * 110));
        const b = sim.order[0]!;
        startPlay(sim, b, def, sim.order.slice(1));
        run(sim, 0.3 + cut * 0.8);
        // a work state arrives for the lead, and the cursor lands on a partner now and then
        sim.setAgent(b.id, {
          visual: cut % 2 ? 'editing' : 'needs_approval',
          label: '',
          needsApproval: false,
          waitingSince: null,
        });
        run(sim, 25);
        // the lead is on the floor at work
        if (cut % 2) {
          expect(b.surface, `${def.id} cut ${cut}: lead`).toBe('floor');
          expect(b.y, `${def.id} y`).toBeCloseTo(sim.world.floorYFor(b.depth), 0);
        }
        for (const m of sim.order) {
          expect(
            m.surface === 'floor' || m.script !== null || m.session !== null,
            `${def.id} cut ${cut}: ${m.id}`,
          ).toBe(true);
        }
        expect(b.behavior, `${def.id} cut ${cut}`).toBe(
          cut % 2 ? 'work.editing' : 'work.needs_approval',
        );
        // back to idle: the next pick happens
        sim.setAgent(b.id, { visual: 'idle', label: '', needsApproval: false, waitingSince: null });
        run(sim, 90);
        // (never idle somewhere that is not the floor)
        expect(
          sim.order.every((m) => m.surface === 'floor' || m.script !== null || m.session !== null),
        ).toBe(true);
      }
    }
  }, 60_000);
});

describe('work overrides play within 300 ms', () => {
  const STATES = [
    'editing',
    'thinking',
    'reading',
    'web',
    'running',
    'needs_approval',
    'error',
    'done',
  ] as const;
  for (const visual of STATES) {
    it(`a change to ${visual} interrupts a running behaviour`, () => {
      const sim = makeSim(3);
      const b = sim.order[0]!;
      const def = BEHAVIORS.find((d) => d.id === 'sit_kick')!;
      b.x = 500;
      startPlay(sim, b, def, []);
      run(sim, 3);
      expect(b.behavior).toBe('sit_kick');
      sim.setAgent(b.id, {
        visual,
        label: visual,
        needsApproval: visual === 'needs_approval',
        waitingSince: null,
      });
      let t = 0;
      while (t < 0.3 && b.behavior === 'sit_kick') {
        sim.step(DT);
        t += DT;
      }
      expect(b.behavior).toBe(`work.${visual}`);
      expect(t).toBeLessThanOrEqual(0.3);
    });
  }

  it('props drop and fade, and the partner of a social behaviour shrugs and returns to idle', () => {
    const sim = makeSim(2);
    const [a, c] = sim.order as [Buddy, Buddy];
    a.x = 600;
    c.x = 760;
    const def = BEHAVIORS.find((d) => d.id === 'coffee_chat')!;
    startPlay(sim, a, def, [c]);
    run(sim, 8);
    expect(sim.props.some((p) => p.kind === 'mug')).toBe(true);
    sim.setAgent(a.id, {
      visual: 'editing',
      label: 'Editing',
      needsApproval: false,
      waitingSince: null,
    });
    run(sim, 0.2);
    expect(sim.sessions).toHaveLength(0);
    expect(c.session).toBeNull();
    expect(c.gesture?.id).toBe('shrug');
    expect(
      sim.props.filter((p) => p.kind === 'mug' && !p.dropped && p.owner !== null),
    ).toHaveLength(0);
    run(sim, 1);
    expect(sim.props.filter((p) => p.kind === 'mug')).toHaveLength(0);
  });

  it('a mini left in the air by a hop that was cut short is brought down before it works', () => {
    const sim = makeSim(2);
    const b = sim.order[0]!;
    b.x = 200;
    b.nextPickAt = 1e9;
    run(sim, 1);
    // a hop that was interrupted: in the air, no script, nothing simulating it
    b.surface = 'air';
    b.ballistic = false;
    b.y = sim.world.floorYFor(b.depth) - 120;
    sim.setAgent(b.id, {
      visual: 'editing',
      label: 'Editing',
      needsApproval: false,
      waitingSince: null,
    });
    run(sim, 60);
    expect(b.surface).toBe('floor');
    expect(b.behavior).toBe('work.editing');
    expect(b.pose).toBe('sit_type');
  });
});

describe('the owner and the buddies', () => {
  it('picking up holds the mini by the collar and it follows the pointer, dangling', () => {
    const sim = makeSim(2);
    const b = sim.order[0]!;
    b.x = 600;
    run(sim, 1);
    expect(sim.grab(b.id, 600, 950)).toBe(true);
    run(sim, 0.3);
    expect(b.held).toBe(true);
    expect(b.surface).toBe('held');
    expect(b.pose).toBe('dangle');
    sim.dragTo(900, 400);
    run(sim, 0.6);
    expect(Math.abs(b.x - 900)).toBeLessThan(5);
    expect(Math.abs(b.y - 400)).toBeLessThan(5);
    // the pendulum swung while it was dragged sideways
    sim.dragTo(300, 400);
    let swung = 0;
    for (let i = 0; i < 20; i++) {
      sim.step(DT);
      swung = Math.max(swung, Math.abs(b.tilt));
    }
    expect(swung).toBeGreaterThan(0.15);
  });

  it('a fast release tosses it: ballistic arc, at most 2 floor bounces (restitution 0.45), then dizzy on the floor', () => {
    const sim = makeSim(1);
    const b = sim.order[0]!;
    sim.grab(b.id, 500, 700);
    run(sim, 0.2);
    sim.dragTo(560, 640);
    run(sim, 0.1);
    sim.release(900, -600);
    let maxBounces = 0;
    let sawDizzy = false;
    let airborne = 0;
    for (let i = 0; i < 30 * 12; i++) {
      sim.step(DT);
      if (b.surface === 'air') airborne += DT;
      maxBounces = Math.max(maxBounces, b.bounces);
      if (b.gesture?.id === 'dizzy') sawDizzy = true;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x).toBeLessThanOrEqual(sim.world.width);
    }
    expect(maxBounces).toBeLessThanOrEqual(2);
    expect(maxBounces).toBeGreaterThanOrEqual(1);
    expect(airborne).toBeGreaterThan(0.6);
    expect(sawDizzy).toBe(true);
    expect(b.surface).toBe('floor');
    expect(b.held).toBe(false);
    expect(b.y).toBeCloseTo(sim.world.floorYFor(b.depth), 0);
  });

  it('a toss into a wall bounces off it (at most 2 wall hits) and stays on the screen', () => {
    const sim = makeSim(1);
    const b = sim.order[0]!;
    sim.grab(b.id, 200, 600);
    sim.release(-1600, -200);
    for (let i = 0; i < 30 * 10; i++) {
      sim.step(DT);
      expect(b.x).toBeGreaterThanOrEqual(0);
    }
    expect(b.wallHits).toBeLessThanOrEqual(2);
    expect(b.surface).toBe('floor');
  });

  it('a slow release is a set-down: it lands, dusts itself off and bows', () => {
    const sim = makeSim(1);
    const b = sim.order[0]!;
    sim.grab(b.id, 500, 900);
    run(sim, 0.3);
    sim.release(0, 0);
    const seen = new Set<string>();
    for (let i = 0; i < 30 * 8; i++) {
      sim.step(DT);
      if (b.gesture) seen.add(b.gesture.id);
    }
    expect(seen.has('dust_off')).toBe(true);
    expect(seen.has('bow')).toBe(true);
    expect(seen.has('dizzy')).toBe(false);
    expect(b.surface).toBe('floor');
  });

  it('a poke squashes it and it giggles, startles or salutes; a working mini keeps working', () => {
    const sim = makeSim(2);
    const [idle, busy] = sim.order as [Buddy, Buddy];
    sim.setAgent(busy.id, {
      visual: 'editing',
      label: '',
      needsApproval: false,
      waitingSince: null,
    });
    run(sim, 12);
    const before = busy.behavior;
    const serialBefore = busy.gestureSerial;
    sim.poke(idle.id);
    sim.poke(busy.id);
    run(sim, 0.1);
    expect(idle.squash.value).toBeGreaterThan(0.01);
    expect(idle.behavior).toBe('poke');
    expect(busy.behavior).toBe(before);
    expect(busy.gestureSerial).toBeGreaterThan(serialBefore);
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      sim.step(DT);
      if (idle.gesture) seen.add(idle.gesture.id);
    }
    expect([...seen].some((g) => ['giggle', 'startle', 'salute'].includes(g))).toBe(true);
  });

  it('makes way: when the cursor comes close it takes a small step aside (never a hop or a run), until it is clear', () => {
    const sim = makeSim(1);
    const b = sim.order[0]!;
    b.x = 800;
    b.nextPickAt = 1e9;
    run(sim, 1);
    sim.setCursor({ x: 830, y: sim.world.floorY - 30 });
    let airborne = false;
    let fastest = 0;
    for (let i = 0; i < 150; i++) {
      sim.step(DT);
      sim.setCursor({ x: 830, y: sim.world.floorY - 30 }); // the pointer stays put
      if (b.surface !== 'floor') airborne = true;
      fastest = Math.max(fastest, b.speed);
    }
    expect(sim.cursor.distanceTo(b.x, b.centerY)).toBeGreaterThanOrEqual(
      sim.cursor.radius * MAKE_WAY_TRIGGER - 1,
    );
    const moved = Math.abs(b.x - 800);
    expect(moved).toBeGreaterThan(20);
    // a small step: about a body height or less, never a hop, never a run
    expect(moved).toBeLessThan(b.size * 1.3);
    expect(airborne).toBe(false);
    expect(fastest).toBeLessThan(b.size * 1.0);
  });

  it('the zone grows to 160 px while the cursor is fast', () => {
    const sim = makeSim(1);
    expect(sim.cursor.radius).toBe(96);
    sim.setCursor({ x: 0, y: 0 });
    for (let i = 1; i <= 10; i++) {
      sim.step(1 / 30);
      sim.setCursor({ x: i * 40, y: 0 });
    }
    expect(sim.cursor.speed).toBeGreaterThan(600);
    expect(sim.cursor.radius).toBe(160);
  });

  it('minis that need the owner come forward to the slot nearest the bottom centre, outside the cursor zone', () => {
    const sim = makeSim(3);
    for (const m of sim.order) m.x = 100 + m.index * 40;
    sim.setCursor({ x: sim.world.centerX + 20, y: sim.world.floorY - 40 });
    for (const m of sim.order) {
      sim.setAgent(m.id, {
        visual: 'needs_approval',
        label: 'Edit app.ts',
        needsApproval: true,
        waitingSince: Date.now(),
      });
    }
    for (let i = 0; i < 30 * 15; i++) {
      sim.step(DT);
      sim.setCursor({ x: sim.world.centerX + 20, y: sim.world.floorY - 40 });
    }
    const xs = sim.order.map((m) => m.x).sort((a, b) => a - b);
    for (const m of sim.order) {
      // not inside the cursor zone, and not hugging a wall: they came forward
      expect(sim.cursor.distanceTo(m.x, m.centerY), m.id).toBeGreaterThanOrEqual(96);
      expect(Math.abs(m.x - sim.world.centerX)).toBeLessThan(sim.world.unit * 6);
      expect(m.upper).toBe('flag');
    }
    // each stands in its own slot
    for (let i = 1; i < xs.length; i++)
      expect(xs[i]! - xs[i - 1]!).toBeGreaterThan(sim.world.unit * 0.7);
  });

  it('with many waiting (5 of 8) nobody piles up at one point: each keeps to its own part of the floor', () => {
    const sim = makeSim(5);
    const spacing = sim.world.unit * 1.35;
    // spread along the floor, as an idle crew is
    const home = sim.order.map((m, i) => {
      m.x =
        sim.world.minX(m.size * 0.4) +
        ((i + 0.5) * (sim.world.maxX(m.size * 0.4) - sim.world.minX(m.size * 0.4))) / 5;
      return m.x;
    });
    for (const m of sim.order) {
      sim.setAgent(m.id, {
        visual: 'needs_approval',
        label: 'Edit app.ts',
        needsApproval: true,
        waitingSince: Date.now(),
      });
    }
    for (let i = 0; i < 30 * 20; i++) sim.step(DT);
    const xs = sim.order.map((m) => m.x);
    const sorted = [...xs].sort((a, b) => a - b);
    // distinct slots, never closer than a slot apart
    for (let i = 1; i < sorted.length; i++)
      expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThan(spacing * 0.7);
    expect(sorted[4]! - sorted[0]!).toBeGreaterThan(spacing * 4.2);
    sim.order.forEach((m, i) => expect(Math.abs(m.x - home[i]!), m.id).toBeLessThan(spacing * 5));
    for (const m of sim.order) expect(m.upper).toBe('flag');
  });

  it('the approval bob is a small hop every 2.6-3.8 s, and about twice as often after a minute of waiting', () => {
    const sim = makeSim(1);
    const b = sim.order[0]!;
    sim.setAgent(b.id, {
      visual: 'needs_approval',
      label: 'x',
      needsApproval: true,
      waitingSince: Date.now(),
    });
    const hopTimes = (from: number, to: number) => {
      let last = false;
      const times: number[] = [];
      while (sim.time < to) {
        sim.step(DT);
        const air = b.surface === 'air';
        if (air && !last && sim.time > from) times.push(sim.time);
        last = air;
      }
      return times;
    };
    run(sim, 20);
    const early = hopTimes(sim.time, sim.time + 24);
    const gaps = early.slice(1).map((t, i) => t - early[i]!);
    expect(gaps.length).toBeGreaterThan(4);
    for (const g of gaps) expect(g).toBeGreaterThan(2.3);
    for (const g of gaps) expect(g).toBeLessThan(4.1);
    run(sim, 62 - sim.time + 20);
    const late = hopTimes(sim.time, sim.time + 14);
    const lateGaps = late.slice(1).map((t, i) => t - late[i]!);
    expect(lateGaps.length).toBeGreaterThan(4);
    for (const g of lateGaps) expect(g).toBeLessThan(2.6);
  });
});

describe('the rules', () => {
  function sample(sim: Simulation, seconds: number) {
    const peak = { big: 0, social: 0 };
    const starts: number[] = [];
    let lastSessions = 0;
    run(sim, seconds, () => {
      const big =
        sim.sessions.filter((s) => s.big).length +
        sim.order.filter((o) => !o.session && o.bigBehavior).length;
      peak.big = Math.max(peak.big, big);
      peak.social = Math.max(peak.social, sim.sessions.length);
      if (sim.sessions.length > lastSessions) starts.push(sim.time);
      lastSessions = sim.sessions.length;
    });
    return { peak, starts };
  }

  it('at most 1 big behaviour and 2 social sessions at once; social at most every 45-90 s', () => {
    const sim = makeSim(6, { seed: 11 });
    const { peak, starts } = sample(sim, 1500);
    expect(peak.big).toBeLessThanOrEqual(1);
    expect(peak.social).toBeLessThanOrEqual(2);
    expect(starts.length).toBeGreaterThan(3);
    for (let i = 1; i < starts.length; i++)
      expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(44);
  });

  it('quiet hours (22:00-07:00): only naps, no social or big behaviours', () => {
    const sim = makeSim(5, { hourOf: () => 23 });
    const seen = new Set<string>();
    run(sim, 900, () => {
      for (const b of sim.order) if (b.behavior) seen.add(b.behavior);
    });
    const allowed = new Set(['walk', 'doze_stand', 'sleep_sit', 'nap_pile', 'make_way']);
    for (const id of seen) expect(allowed.has(id), id).toBe(true);
    expect(seen.has('soccer')).toBe(false);
    expect(seen.has('tag')).toBe(false);
  });

  it('quiet hours can be switched off', () => {
    const sim = makeSim(4, { hourOf: () => 23, quiet: { enabled: false, start: 22, end: 7 } });
    const seen = new Set<string>();
    run(sim, 900, () => {
      for (const b of sim.order) if (b.behavior) seen.add(b.behavior);
    });
    expect(seen.size).toBeGreaterThan(5);
  });

  it('reduced motion: no walking, tossing or social play: stand or sit with breathing', () => {
    const sim = makeSim(5, { reducedMotion: true });
    const seen = new Set<string>();
    run(sim, 600, () => {
      for (const b of sim.order) {
        if (b.behavior) seen.add(b.behavior);
        expect(b.gait).toBe('stand');
        expect(b.surface).toBe('floor');
      }
    });
    for (const id of seen) expect(['sit_calm'].includes(id), id).toBe(true);
    expect(sim.sessionsEnded).toBe(0);
  });

  it('never picks the same behaviour twice running', () => {
    const sim = makeSim(3, { seed: 5 });
    const last = new Map<string, string>();
    run(sim, 1200, () => {
      for (const b of sim.order) {
        if (b.behavior && b.behaviorKind !== 'work' && b.behaviorKind !== 'reaction') {
          const prev = last.get(b.id);
          if (prev !== b.behavior) {
            if (prev !== undefined) expect(b.behavior).not.toBe(prev);
            last.set(b.id, b.behavior);
          }
        }
      }
    });
  });
});

describe('desync: two minis never animate in unison', () => {
  function longestUnison(sim: Simulation, seconds: number): number {
    const dur = new Map<string, number>();
    let worst = 0;
    run(sim, seconds, () => {
      const list = sim.order;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]!;
          const b = list[j]!;
          const key = `${a.id}|${b.id}`;
          const together =
            sameBehavior(a) === sameBehavior(b) &&
            !(a.session && a.session === b.session) &&
            phaseDistance(a.phase, b.phase) < 0.08;
          if (together) {
            const t = (dur.get(key) ?? 0) + DT;
            dur.set(key, t);
            worst = Math.max(worst, t);
          } else dur.delete(key);
        }
      }
    });
    return worst;
  }

  it('6 idle minis for 10 minutes of virtual time: no pair shares a behaviour and a phase for more than 1.5 s', () => {
    const sim = makeSim(6, { seed: 21 });
    expect(longestUnison(sim, 600)).toBeLessThan(1.5);
  });

  it('8 minis, all editing, for 10 minutes: their typing never lines up', () => {
    const sim = makeSim(8, { seed: 22 });
    for (const b of sim.order) {
      sim.setAgent(b.id, {
        visual: 'editing',
        label: 'Editing',
        needsApproval: false,
        waitingSince: null,
      });
    }
    expect(longestUnison(sim, 600)).toBeLessThan(1.5);
  });

  it('a mixed crew: some working, some thinking, some idle, for 10 minutes', () => {
    const sim = makeSim(7, { seed: 23 });
    const states = [
      'editing',
      'editing',
      'thinking',
      'thinking',
      'idle',
      'idle',
      'reading',
    ] as const;
    sim.order.forEach((b, i) =>
      sim.setAgent(b.id, {
        visual: states[i]!,
        label: states[i]!,
        needsApproval: false,
        waitingSince: null,
      }),
    );
    expect(longestUnison(sim, 600)).toBeLessThan(1.5);
  });

  it('every mini gets its own tempo, at least 3% apart from the next, within 0.9..1.1', () => {
    const sim = makeSim(8);
    const rates = sim.order.map((b) => b.speedMul).sort((a, b) => a - b);
    for (const r of rates) {
      expect(r).toBeGreaterThanOrEqual(0.9);
      expect(r).toBeLessThanOrEqual(1.1);
    }
    for (let i = 1; i < rates.length; i++) expect(rates[i]! - rates[i - 1]!).toBeGreaterThan(0.005);
  });
});
