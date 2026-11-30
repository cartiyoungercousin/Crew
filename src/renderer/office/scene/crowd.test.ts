import { describe, expect, it } from 'vitest';
import { Crowd, cruiseSpeed, type WalkerState } from './crowd';
import { layoutOffice } from './deskLayout';
import { NavGrid, type Rect } from './navGrid';
import { SpotAllocator, type SharedPlace } from './spots';

const DT = 1 / 60;

function openGrid(w = 16, d = 16, obstacles: Rect[] = []): NavGrid {
  return new NavGrid({ width: w, depth: d, cellSize: 0.25, agentRadius: 0.2, obstacles });
}

interface RunResult {
  minSeparation: number;
  steps: number;
  peakSpeed: Map<string, number>;
  states: Map<string, Set<string>>;
}

/** Step until nobody is walking (or the time limit), tracking the closest approach of any pair */
function run(crowd: Crowd, maxSeconds = 60): RunResult {
  const peak = new Map<string, number>();
  const states = new Map<string, Set<string>>();
  let minSep = Infinity;
  let steps = 0;
  for (; steps * DT < maxSeconds; steps++) {
    const ws = crowd.step(DT);
    for (let i = 0; i < ws.length; i++) {
      peak.set(ws[i].id, Math.max(peak.get(ws[i].id) ?? 0, ws[i].speed));
      if (!states.has(ws[i].id)) states.set(ws[i].id, new Set());
      states.get(ws[i].id)!.add(ws[i].state);
      for (let j = i + 1; j < ws.length; j++) {
        const sep =
          Math.hypot(ws[i].x - ws[j].x, ws[i].z - ws[j].z) - (ws[i].radius + ws[j].radius);
        minSep = Math.min(minSep, sep);
      }
    }
    if (ws.every((w) => w.state !== 'walking' && w.state !== 'running')) break;
  }
  return { minSeparation: minSep, steps, peakSpeed: peak, states };
}

const allArrived = (ws: readonly WalkerState[]): boolean => ws.every((w) => w.state === 'arrived');

describe('cruiseSpeed', () => {
  it('walks short trips and runs long ones, scaling in between', () => {
    expect(cruiseSpeed(1)).toBe(1.4);
    expect(cruiseSpeed(3)).toBe(1.4);
    expect(cruiseSpeed(10)).toBe(3);
    expect(cruiseSpeed(40)).toBe(3);
    const mid = cruiseSpeed(6.5);
    expect(mid).toBeGreaterThan(1.4);
    expect(mid).toBeLessThan(3);
    let prev = 0;
    for (let d = 0; d <= 14; d += 0.5) {
      const s = cruiseSpeed(d);
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
  });
});

describe('Crowd: a single walker', () => {
  it('arrives exactly on target and reports its state', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('a', { x: 2, z: 2 });
    const plan = crowd.plan('a', { x: 10, z: 5 });
    expect(plan.reachedTarget).toBe(true);
    expect(crowd.get('a')!.state).toBe('walking');
    const r = run(crowd);
    const a = crowd.get('a')!;
    expect(a.state).toBe('arrived');
    expect(a.x).toBeCloseTo(10, 9);
    expect(a.z).toBeCloseTo(5, 9);
    expect(a.speed).toBe(0);
    expect(r.steps * DT).toBeLessThan(30);
  });

  it('reports justArrived on exactly one step', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('a', { x: 2, z: 2 });
    crowd.plan('a', { x: 4, z: 2 });
    let count = 0;
    for (let i = 0; i < 600; i++) {
      if (crowd.step(DT)[0].justArrived) count++;
    }
    expect(count).toBe(1);
  });

  it('arrives immediately when already at the target', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('a', { x: 4, z: 4 });
    crowd.plan('a', { x: 4, z: 4 });
    expect(crowd.get('a')!.state).toBe('arrived');
    expect(crowd.step(DT)[0].justArrived).toBe(true);
    expect(crowd.step(DT)[0].justArrived).toBe(false);
  });

  it('speed scales with distance: short trips walk, long trips run', () => {
    const peaks: number[] = [];
    const sawRunning: boolean[] = [];
    for (const dist of [1.2, 4, 7, 12]) {
      const crowd = new Crowd(openGrid(20, 6));
      crowd.add('a', { x: 2, z: 3 });
      crowd.plan('a', { x: 2 + dist, z: 3 });
      const r = run(crowd);
      peaks.push(r.peakSpeed.get('a')!);
      sawRunning.push(r.states.get('a')!.has('running'));
      expect(crowd.get('a')!.state).toBe('arrived');
    }
    expect(peaks[0]).toBeLessThanOrEqual(1.4 + 1e-6);
    for (let i = 1; i < peaks.length; i++) expect(peaks[i]).toBeGreaterThan(peaks[i - 1]);
    expect(peaks[3]).toBeGreaterThan(2.7);
    expect(peaks[3]).toBeLessThanOrEqual(3 + 1e-6);
    expect(sawRunning).toEqual([false, false, expect.any(Boolean), true]);
  });

  it('accelerates from rest and brakes into the end', () => {
    const crowd = new Crowd(openGrid(20, 6));
    crowd.add('a', { x: 2, z: 3 });
    crowd.plan('a', { x: 16, z: 3 });
    const first = crowd.step(DT)[0].speed;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.3);
    let slowestNearEnd = Infinity;
    for (let i = 0; i < 2000 && crowd.get('a')!.state !== 'arrived'; i++) {
      const w = crowd.step(DT)[0];
      if (w.state !== 'arrived' && w.remaining < 0.4)
        slowestNearEnd = Math.min(slowestNearEnd, w.speed);
    }
    expect(slowestNearEnd).toBeLessThan(1.0);
  });

  it('faces the direction of travel (yaw 0 = +z)', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('a', { x: 2, z: 2 });
    crowd.plan('a', { x: 2, z: 10 });
    for (let i = 0; i < 90; i++) crowd.step(DT);
    expect(Math.abs(crowd.get('a')!.yaw)).toBeLessThan(0.05);
    crowd.plan('a', { x: 12, z: crowd.get('a')!.z });
    for (let i = 0; i < 90; i++) crowd.step(DT);
    expect(crowd.get('a')!.yaw).toBeCloseTo(Math.PI / 2, 1);
  });

  it('never enters furniture on the way', () => {
    const desk: Rect = { minX: 5, maxX: 7, minZ: 2, maxZ: 9 };
    const grid = openGrid(16, 12, [desk]);
    const crowd = new Crowd(grid);
    crowd.add('a', { x: 2, z: 5 });
    crowd.plan('a', { x: 12, z: 5 });
    for (let i = 0; i < 60 * 40 && crowd.get('a')!.state !== 'arrived'; i++) {
      const w = crowd.step(DT)[0];
      expect(w.x > 5 && w.x < 7 && w.z > 2 && w.z < 9).toBe(false);
      expect(grid.isWalkable({ x: w.x, z: w.z })).toBe(true);
    }
    expect(crowd.get('a')!.state).toBe('arrived');
  });

  it('is deterministic', () => {
    const trace = (): number[] => {
      const crowd = new Crowd(openGrid());
      crowd.add('a', { x: 2, z: 2 });
      crowd.add('b', { x: 12, z: 2.1 });
      crowd.plan('a', { x: 12, z: 2.1 });
      crowd.plan('b', { x: 2, z: 2 });
      const out: number[] = [];
      for (let i = 0; i < 300; i++) for (const w of crowd.step(DT)) out.push(w.x, w.z, w.yaw);
      return out;
    };
    expect(trace()).toEqual(trace());
  });

  it('lets the frame time vary without changing where it ends up', () => {
    const endAt = (dt: number): number => {
      const crowd = new Crowd(openGrid());
      crowd.add('a', { x: 2, z: 2 });
      crowd.plan('a', { x: 11, z: 9 });
      for (let t = 0; t < 20; t += dt) crowd.step(dt);
      const a = crowd.get('a')!;
      return a.state === 'arrived' ? a.x + a.z : -1;
    };
    expect(endAt(1 / 144)).toBeCloseTo(20, 6);
    expect(endAt(0.1)).toBeCloseTo(20, 6);
  });
});

describe('Crowd: avoiding each other', () => {
  it('two walkers swapping places never overlap and both arrive', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('a', { x: 2, z: 8 });
    crowd.add('b', { x: 14, z: 8 });
    crowd.plan('a', { x: 14, z: 8 });
    crowd.plan('b', { x: 2, z: 8 });
    const r = run(crowd);
    expect(r.minSeparation).toBeGreaterThanOrEqual(-1e-6); // never closer than 2 x radius
    expect(allArrived(crowd.all())).toBe(true);
    expect(crowd.get('a')!.x).toBeCloseTo(14, 6);
    expect(crowd.get('b')!.x).toBeCloseTo(2, 6);
  });

  it('swaps with exact head-on geometry and with the opposite priority', () => {
    for (const [pa, pb] of [
      [1, 0],
      [0, 1],
      [0, 0],
    ]) {
      const crowd = new Crowd(openGrid(16, 16));
      crowd.add('a', { x: 3, z: 8 }, { priority: pa });
      crowd.add('b', { x: 13, z: 8 }, { priority: pb });
      crowd.plan('a', { x: 13, z: 8 });
      crowd.plan('b', { x: 3, z: 8 });
      const r = run(crowd);
      expect(r.minSeparation).toBeGreaterThanOrEqual(-1e-6);
      expect(allArrived(crowd.all())).toBe(true);
    }
  });

  it('swaps places inside a narrow aisle between desks', () => {
    // Two desks leave a 1.2-wide aisle (0.8 walkable once inflated).
    const desks: Rect[] = [
      { minX: 4, maxX: 12, minZ: 2, maxZ: 6.4 },
      { minX: 4, maxX: 12, minZ: 7.6, maxZ: 12 },
    ];
    const crowd = new Crowd(openGrid(16, 14, desks));
    crowd.add('a', { x: 2, z: 7 });
    crowd.add('b', { x: 14, z: 7 });
    crowd.plan('a', { x: 14, z: 7 });
    crowd.plan('b', { x: 2, z: 7 });
    const r = run(crowd, 90);
    expect(allArrived(crowd.all())).toBe(true);
    expect(crowd.get('a')!.x).toBeCloseTo(14, 6);
    expect(crowd.get('b')!.x).toBeCloseTo(2, 6);
    expect(r.minSeparation).toBeGreaterThanOrEqual(-1e-6);
  });

  it('four walkers crossing in the middle all arrive without touching', () => {
    const crowd = new Crowd(openGrid());
    const starts = [
      { id: 'n', x: 8, z: 2, tx: 8, tz: 14 },
      { id: 's', x: 8, z: 14, tx: 8, tz: 2 },
      { id: 'w', x: 2, z: 8, tx: 14, tz: 8 },
      { id: 'e', x: 14, z: 8, tx: 2, tz: 8 },
    ];
    for (const s of starts) crowd.add(s.id, { x: s.x, z: s.z });
    for (const s of starts) crowd.plan(s.id, { x: s.tx, z: s.tz });
    const r = run(crowd, 60);
    expect(r.minSeparation).toBeGreaterThanOrEqual(-1e-6);
    expect(allArrived(crowd.all())).toBe(true);
    for (const s of starts) {
      const w = crowd.get(s.id)!;
      expect(Math.hypot(w.x - s.tx, w.z - s.tz)).toBeLessThan(1e-6);
    }
  });

  it('walks around someone standing in the way', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('idle', { x: 8, z: 8 });
    crowd.add('a', { x: 2, z: 8 });
    crowd.plan('a', { x: 14, z: 8 });
    const r = run(crowd);
    expect(crowd.get('a')!.state).toBe('arrived');
    expect(r.minSeparation).toBeGreaterThanOrEqual(-1e-6);
    expect(crowd.get('idle')!.x).toBe(8);
  });

  it('plans routes that bend around a standing walker', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('idle', { x: 8, z: 8 });
    crowd.add('a', { x: 2, z: 8 });
    const plan = crowd.plan('a', { x: 14, z: 8 });
    expect(plan.waypoints.length).toBeGreaterThan(2);
    expect(plan.length).toBeGreaterThan(12);
  });

  it('stops short when someone is standing on its destination', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('idle', { x: 8, z: 8 });
    crowd.add('a', { x: 2, z: 8 });
    crowd.plan('a', { x: 8, z: 8 });
    const r = run(crowd);
    expect(crowd.get('a')!.state).toBe('arrived');
    expect(r.minSeparation).toBeGreaterThanOrEqual(-1e-6);
  });

  it('a crowd of eight all heading to the same area arrives with no overlap', () => {
    const crowd = new Crowd(openGrid(16, 16));
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    ids.forEach((id, i) => crowd.add(id, { x: 2 + (i % 4) * 1.2, z: 2 + Math.floor(i / 4) * 1.2 }));
    ids.forEach((id, i) =>
      crowd.plan(id, { x: 12 + (i % 4) * 0.9, z: 12 + Math.floor(i / 4) * 0.9 }),
    );
    const r = run(crowd, 60);
    expect(allArrived(crowd.all())).toBe(true);
    expect(r.minSeparation).toBeGreaterThanOrEqual(-1e-6);
  });
});

describe('Crowd: office layout', () => {
  it('sends three agents around the office to different places', () => {
    const layout = layoutOffice(3);
    const grid = new NavGrid({
      width: layout.width,
      depth: layout.depth,
      cellSize: 0.25,
      agentRadius: 0.2,
      obstacles: layout.obstacles,
    });
    const crowd = new Crowd(grid);
    layout.slots.forEach((s, i) => crowd.add(`agent${i}`, s.seat, { yaw: s.seat.yaw }));
    crowd.plan('agent0', layout.waypoints.globe);
    crowd.plan('agent1', layout.waypoints.whiteboard);
    crowd.plan('agent2', layout.waypoints.inbox);
    const r = run(crowd);
    expect(allArrived(crowd.all())).toBe(true);
    expect(r.minSeparation).toBeGreaterThanOrEqual(-1e-6);
    // Then everyone walks back to their seat; the last step snaps exactly onto the chair.
    layout.slots.forEach((s, i) => crowd.plan(`agent${i}`, s.seat));
    run(crowd);
    layout.slots.forEach((s, i) => {
      const w = crowd.get(`agent${i}`)!;
      expect(w.x).toBeCloseTo(s.seat.x, 9);
      expect(w.z).toBeCloseTo(s.seat.z, 9);
    });
  });

  it('nudges a standing walker aside so a boxed-in one can leave', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('stander', { x: 5.3, z: 5 });
    crowd.add('leaver', { x: 5, z: 5 }); // touching: 0.3 apart
    crowd.teleport('stander', { x: 5.4, z: 5 });
    crowd.plan('leaver', { x: 10, z: 5 });
    const r = run(crowd, 30);
    expect(crowd.get('leaver')!.state).toBe('arrived');
    expect(crowd.get('leaver')!.x).toBeCloseTo(10, 6);
    expect(r.minSeparation).toBeGreaterThan(-0.12); // they started 0.3 apart, closer than 2 x radius
  });

  it('manages walkers: add, remove, teleport, cancel', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('a', { x: 2, z: 2 });
    expect(() => crowd.add('a', { x: 3, z: 3 })).toThrow();
    crowd.plan('a', { x: 10, z: 10 });
    crowd.step(0.5);
    crowd.cancel('a');
    expect(crowd.get('a')!.state).toBe('idle');
    crowd.teleport('a', { x: 5, z: 5 }, 1);
    expect(crowd.get('a')!.x).toBe(5);
    expect(crowd.get('a')!.yaw).toBe(1);
    crowd.remove('a');
    expect(crowd.has('a')).toBe(false);
    expect(() => crowd.plan('a', { x: 1, z: 1 })).toThrow();
  });
});

describe('Crowd: brisk trips (handoff carriers)', () => {
  it('a brisk trip of 4 units runs while a normal one only walks, and both arrive', () => {
    const crowd = new Crowd(openGrid());
    crowd.add('slow', { x: 1, z: 2 });
    crowd.add('fast', { x: 1, z: 6 });
    crowd.plan('slow', { x: 5, z: 2 });
    crowd.plan('fast', { x: 5, z: 6 }, { brisk: true });
    const result = run(crowd);
    expect(result.states.get('slow')?.has('running')).toBe(false);
    expect(result.states.get('fast')?.has('running')).toBe(true);
    expect(result.peakSpeed.get('fast')!).toBeGreaterThan(result.peakSpeed.get('slow')!);
    expect(allArrived(crowd.all())).toBe(true);
  });

  it('brisk speed still scales with distance and is capped at the run speed', () => {
    const peak = (distance: number): number => {
      const crowd = new Crowd(openGrid(24, 24));
      crowd.add('a', { x: 1, z: 1 });
      crowd.plan('a', { x: 1 + distance, z: 1 }, { brisk: true });
      return run(crowd).peakSpeed.get('a')!;
    };
    const near = peak(1.5);
    const mid = peak(3);
    const far = peak(12);
    expect(near).toBeLessThan(mid);
    expect(mid).toBeLessThan(far);
    expect(far).toBeLessThanOrEqual(3.0 + 1e-6);
  });
});

const SEEDS = 200;
const ROUNDS = 6;

function lcg(seed0: number): () => number {
  let seed = (seed0 * 2654435761 + 12345) % 4294967296;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function officeGrid(layout: ReturnType<typeof layoutOffice>): NavGrid {
  return new NavGrid({
    width: layout.width,
    depth: layout.depth,
    cellSize: 0.25,
    agentRadius: 0.2,
    obstacles: layout.obstacles,
  });
}

interface TrialStats {
  trials: number;
  rounds: number;
  failures: string[];
  yields: number;
  gaveUp: number;
  worstSeparation: number;
  slowestRound: number;
}

function stats(): TrialStats {
  return {
    trials: 0,
    rounds: 0,
    failures: [],
    yields: 0,
    gaveUp: 0,
    worstSeparation: Infinity,
    slowestRound: 0,
  };
}

function playRound(crowd: Crowd, st: TrialStats, label: string): void {
  const gave = crowd.stats.gaveUp;
  const r = run(crowd, 90);
  st.rounds++;
  if (crowd.stats.gaveUp > gave) st.failures.push(`${label}: a trip ended early`);
  st.worstSeparation = Math.min(st.worstSeparation, r.minSeparation);
  st.slowestRound = Math.max(st.slowestRound, r.steps * DT);
  if (r.minSeparation < -1e-6) st.failures.push(`${label}: overlap ${r.minSeparation.toFixed(4)}`);
  if (!allArrived(crowd.all())) st.failures.push(`${label}: not everyone arrived`);
}

describe('Crowd: property tests (many seeds, real layouts)', () => {
  it(`2 to 8 agents on random errands: no overlap, everybody arrives (${SEEDS} seeds each)`, () => {
    const st = stats();
    for (let agents = 2; agents <= 8; agents++) {
      const layout = layoutOffice(agents);
      const grid = officeGrid(layout);
      const places = [
        ...Object.values(layout.waypoints),
        ...layout.workSpots,
        ...layout.slots.map((sl) => sl.seat),
      ];
      for (let seed = 1; seed <= SEEDS; seed++) {
        const rand = lcg(seed);
        const crowd = new Crowd(grid);
        layout.slots.forEach((sl, i) => crowd.add(`w${i}`, sl.seat, { priority: i % 3 }));
        for (let round = 0; round < ROUNDS; round++) {
          layout.slots.forEach((_, i) =>
            crowd.plan(`w${i}`, places[Math.floor(rand() * places.length)]),
          );
          playRound(crowd, st, `${agents} agents, seed ${seed}, round ${round}`);
        }
        st.trials++;
        st.yields += crowd.stats.yields;
        st.gaveUp += crowd.stats.gaveUp;
      }
    }
    expect(st.failures.slice(0, 5)).toEqual([]);
    expect(st.trials).toBe(7 * SEEDS);
    expect(st.gaveUp).toBe(0); // nobody ever had to end a trip early
    expect(st.worstSeparation).toBeGreaterThanOrEqual(-1e-6);
  }, 180_000);

  it(`the real mix (agents claiming spots, the owner, subagent minis) never overlaps (${SEEDS} seeds, 1 to 8 agents)`, () => {
    const st = stats();
    const shared: SharedPlace[] = ['globe', 'whiteboard', 'filingCabinet', 'inbox', 'work'];
    for (let agents = 1; agents <= 8; agents++) {
      const layout = layoutOffice(agents);
      const grid = officeGrid(layout);
      for (let seed = 1; seed <= SEEDS; seed++) {
        const rand = lcg(seed + 1000 * agents);
        const crowd = new Crowd(grid);
        const spots = new SpotAllocator(layout, grid);
        layout.slots.forEach((sl, i) => crowd.add(`w${i}`, sl.seat, { priority: i % 3 }));
        crowd.add('owner', layout.ownerSpot.seat, { radius: 0.22, priority: 3 });
        const minis = layout.slots.slice(0, Math.min(agents, 4)).map((sl, i) => {
          crowd.add(`mini${i}`, sl.approach, { radius: 0.12 });
          return `mini${i}`;
        });
        for (let round = 0; round < ROUNDS; round++) {
          layout.slots.forEach((sl, i) => {
            const id = `w${i}`;
            const pick = Math.floor(rand() * (shared.length + 2));
            if (pick >= shared.length) {
              spots.release(id);
              crowd.plan(id, sl.seat);
            } else {
              crowd.plan(id, spots.claim(id, shared[pick]));
            }
          });
          for (const m of minis) crowd.plan(m, spots.claim(m, 'work'));
          const ownerGoals = [
            layout.ownerSpot.approach,
            layout.ownerSpot.seat,
            layout.waypoints.coffee,
            layout.waypoints.mail,
          ];
          crowd.plan('owner', ownerGoals[Math.floor(rand() * ownerGoals.length)], { brisk: true });
          playRound(crowd, st, `${agents} agents + owner + minis, seed ${seed}, round ${round}`);
        }
        st.trials++;
        st.yields += crowd.stats.yields;
        st.gaveUp += crowd.stats.gaveUp;
      }
    }
    expect(st.failures.slice(0, 5)).toEqual([]);
    expect(st.trials).toBe(8 * SEEDS);
    expect(st.gaveUp).toBe(0);
    expect(st.worstSeparation).toBeGreaterThanOrEqual(-1e-6);
  }, 180_000);

  it('a lane one person wide with two people meeting head-on is resolved by one backing out, never by passing through', () => {
    // A 1.0 wide corridor (walkable 0.5 wide once inflated: two cells) leading off a room: only one
    // person fits
    const walls: Rect[] = [
      { minX: 5, maxX: 11, minZ: 0, maxZ: 3.8 },
      { minX: 5, maxX: 11, minZ: 4.8, maxZ: 8 },
    ];
    for (const [pa, pb] of [
      [0, 0],
      [1, 0],
      [0, 1],
    ]) {
      const crowd = new Crowd(openGrid(16, 8, walls));
      crowd.add('a', { x: 3, z: 4.25 }, { priority: pa });
      crowd.add('b', { x: 13, z: 4.25 }, { priority: pb });
      crowd.plan('a', { x: 13, z: 4.25 });
      crowd.plan('b', { x: 3, z: 4.25 });
      const r = run(crowd, 120);
      expect(r.minSeparation).toBeGreaterThanOrEqual(-1e-6);
      expect(allArrived(crowd.all())).toBe(true);
      expect(crowd.get('a')!.x).toBeCloseTo(13, 6);
      expect(crowd.get('b')!.x).toBeCloseTo(3, 6);
    }
  });
});
