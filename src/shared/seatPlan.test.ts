import { describe, expect, it } from 'vitest';
import { LOUNGE_SPOTS, MAX_AGENTS_PER_ROOM, MAX_RENDERED_PER_ROOM } from './agent';
import {
  SEAT_DWELL_MS,
  bringIn,
  emptySeatState,
  planSeats,
  renderedIds,
  seatClassOf,
  seatCounts,
  tierOf,
  type SeatAgent,
  type SeatClass,
  type SeatMove,
  type SeatState,
} from './seatPlan';

const DESKS = MAX_AGENTS_PER_ROOM;
const T0 = 1_000_000;

const agent = (id: string, cls: SeatClass = 'own', lastActive = 0): SeatAgent => ({
  id,
  cls,
  lastActive,
});
const many = (n: number, cls: SeatClass = 'own', prefix = 'a'): SeatAgent[] =>
  Array.from({ length: n }, (_, i) => agent(`${prefix}${i}`, cls, i));
const plan = (prev: SeatState, agents: SeatAgent[], now: number) => planSeats(prev, agents, now);

describe('the caps', () => {
  it('12 desks, 4 lounge spots, 16 rendered', () => {
    expect(MAX_AGENTS_PER_ROOM).toBe(12);
    expect(LOUNGE_SPOTS).toBe(4);
    expect(MAX_RENDERED_PER_ROOM).toBe(16);
  });
});

describe('seatClassOf', () => {
  it('needs-you beats working beats own beats terminal', () => {
    expect(seatClassOf({ needsYou: true, working: true, external: true })).toBe('needs');
    expect(seatClassOf({ needsYou: false, working: true, external: true })).toBe('working');
    expect(seatClassOf({ needsYou: false, working: false, external: false })).toBe('own');
    expect(seatClassOf({ needsYou: false, working: false, external: true })).toBe('terminal');
  });
});

describe('first placement', () => {
  it('seats everyone when there is room, in the usual order', () => {
    const { state, moves } = plan(emptySeatState(), many(5), T0);
    expect(state.desks).toEqual(['a0', 'a1', 'a2', 'a3', 'a4']);
    expect(state.hallway).toEqual([]);
    expect(moves.every((m) => m.from === null && m.to === 'desk')).toBe(true);
  });

  it('fills desks, then the lounge, then the hallway', () => {
    const { state } = plan(emptySeatState(), many(20), T0);
    expect(seatCounts(state)).toEqual({ desks: 12, lounge: 4, hallway: 4 });
    expect(renderedIds(state)).toHaveLength(MAX_RENDERED_PER_ROOM);
  });

  it('gives the desks to the best first: needs you, working, own, terminal', () => {
    const agents = [
      ...many(8, 'terminal', 't'),
      ...many(8, 'own', 'o'),
      ...many(2, 'working', 'w'),
      agent('n', 'needs'),
    ];
    const { state } = plan(emptySeatState(), agents, T0);
    expect(tierOf(state, 'n')).toBe('desk');
    expect(tierOf(state, 'w0')).toBe('desk');
    expect(tierOf(state, 'w1')).toBe('desk');
    // 12 desks: n, w0, w1, then nine of the ten better-than-terminal... the rest in order
    expect(state.desks.filter((id) => id.startsWith('o'))).toHaveLength(8);
    expect(state.desks.filter((id) => id.startsWith('t'))).toHaveLength(1);
    // the lounge and hallway hold only terminal sessions
    for (const id of [...state.lounge, ...state.hallway]) expect(id?.startsWith('t')).toBe(true);
  });

  it('seats someone who needs you before an idle agent that arrived earlier in a full first fill', () => {
    const agents = [...many(16, 'own'), agent('late', 'needs')];
    const { state } = plan(emptySeatState(), agents, T0);
    expect(tierOf(state, 'late')).toBe('desk');
  });
});

describe('stability', () => {
  it('changes nothing when nothing changed', () => {
    const agents = many(14);
    const a = plan(emptySeatState(), agents, T0);
    const b = plan(a.state, agents, T0 + 5_000);
    expect(b.moves).toEqual([]);
    expect(b.state.desks).toEqual(a.state.desks);
    expect(b.state.lounge).toEqual(a.state.lounge);
  });

  it('does not mutate what it is given', () => {
    const agents = many(14);
    const a = plan(emptySeatState(), agents, T0);
    const frozen = JSON.stringify(a.state);
    plan(a.state, [...agents, agent('x', 'working')], T0 + 100_000);
    expect(JSON.stringify(a.state)).toBe(frozen);
  });

  it('a leaver gives its desk to the best waiting agent; desks stay compact', () => {
    const agents = [...many(12, 'own'), agent('lounger', 'own'), agent('hall', 'terminal')];
    const a = plan(emptySeatState(), agents, T0);
    expect(tierOf(a.state, 'lounger')).toBe('lounge');
    const left = agents.filter((x) => x.id !== 'a3');
    const b = plan(a.state, left, T0 + 1_000);
    expect(b.state.desks).toHaveLength(12);
    expect(b.state.desks).not.toContain('a3');
    expect(tierOf(b.state, 'lounger')).toBe('desk');
  });

  it('the waiting agent takes the very desk that was vacated, and nobody else changes desks', () => {
    const agents = many(14);
    const a = plan(emptySeatState(), agents, T0);
    const b = plan(
      a.state,
      agents.filter((x) => x.id !== 'a3'),
      T0 + 1_000,
    );
    expect(b.state.desks.map((id, i) => (i === 3 ? null : id))).toEqual(
      a.state.desks.map((id, i) => (i === 3 ? null : id)),
    );
    expect(b.state.desks[3]).toBe('a12');
  });

  it('with nobody waiting, only the agent at the last desk moves into the hole', () => {
    const agents = many(6);
    const a = plan(emptySeatState(), agents, T0);
    const b = plan(
      a.state,
      agents.filter((x) => x.id !== 'a1'),
      T0 + 1_000,
    );
    expect(b.state.desks).toEqual(['a0', 'a5', 'a2', 'a3', 'a4']);
  });

  it('keeps lounge spots where they are when someone leaves', () => {
    const agents = many(16);
    const a = plan(emptySeatState(), agents, T0);
    const spot = a.state.lounge.indexOf('a13');
    const left = agents.filter((x) => x.id !== 'a12');
    const b = plan(a.state, left, T0 + 1_000);
    expect(b.state.lounge.indexOf('a13')).toBe(spot);
    expect(b.state.lounge[a.state.lounge.indexOf('a12')]).toBeNull();
  });
});

describe('a working agent without a desk', () => {
  const full = () => {
    const agents = many(14, 'own');
    return { agents, a: plan(emptySeatState(), agents, T0) };
  };

  it('takes the desk of the idle agent that has been idle the longest, who goes to the lounge', () => {
    const { agents, a } = full();
    expect(tierOf(a.state, 'a13')).toBe('lounge');
    const next = agents.map((x) => (x.id === 'a13' ? agent('a13', 'working', 99) : x));
    const b = plan(a.state, next, T0 + SEAT_DWELL_MS + 1);
    // a0 has the smallest lastActive among the seated: it has been idle longest
    expect(tierOf(b.state, 'a13')).toBe('desk');
    expect(tierOf(b.state, 'a0')).toBe('lounge');
    expect(b.state.desks[0]).toBe('a13');
    expect(b.moves).toContainEqual({ id: 'a0', from: 'desk', to: 'lounge' });
  });

  it('waits for the dwell: nobody is bumped in their first minute', () => {
    const { agents, a } = full();
    const next = agents.map((x) => (x.id === 'a13' ? agent('a13', 'working', 99) : x));
    const b = plan(a.state, next, T0 + SEAT_DWELL_MS - 1);
    expect(tierOf(b.state, 'a13')).toBe('lounge');
    expect(b.moves).toEqual([]);
    const c = plan(b.state, next, T0 + SEAT_DWELL_MS);
    expect(tierOf(c.state, 'a13')).toBe('desk');
  });

  it('never bumps an agent that is working or needs you', () => {
    const agents = [...many(6, 'working', 'w'), ...many(6, 'needs', 'n'), ...many(2, 'own', 'o')];
    const a = plan(emptySeatState(), agents, T0);
    // the two idle agents are in the lounge; another working agent arrives
    const next = [...agents, agent('w9', 'working')];
    const b = plan(a.state, next, T0 + 10 * SEAT_DWELL_MS);
    expect(tierOf(b.state, 'w9')).not.toBe('desk');
    for (const id of b.state.desks) expect(id.startsWith('o')).toBe(false);
    expect(b.moves.filter((m) => m.from === 'desk')).toEqual([]);
  });

  it('yields the lowest priority first: a terminal session before an own idle agent', () => {
    const agents = [...many(6, 'own', 'o'), ...many(6, 'terminal', 't'), agent('w', 'terminal')];
    const a = plan(emptySeatState(), agents, T0);
    expect(tierOf(a.state, 'w')).toBe('lounge');
    const next = agents.map((x) => (x.id === 'w' ? agent('w', 'working', 50) : x));
    const b = plan(a.state, next, T0 + SEAT_DWELL_MS);
    expect(tierOf(b.state, 'w')).toBe('desk');
    const gone = b.moves.find((m) => m.from === 'desk' && m.to === 'lounge')!;
    expect(gone.id.startsWith('t')).toBe(true);
  });
});

describe('an agent that needs you', () => {
  it('takes an idle agent’s desk at once, without waiting out the dwell', () => {
    const agents = many(14, 'own');
    const a = plan(emptySeatState(), agents, T0);
    const next = agents.map((x) => (x.id === 'a13' ? agent('a13', 'needs', 99) : x));
    const b = plan(a.state, next, T0 + 1_000);
    expect(tierOf(b.state, 'a13')).toBe('desk');
  });

  it('is never in the hallway when anybody idle could yield', () => {
    const agents = many(20, 'own');
    const a = plan(emptySeatState(), agents, T0);
    expect(tierOf(a.state, 'a19')).toBe('hallway');
    const next = agents.map((x) => (x.id === 'a19' ? agent('a19', 'needs', 99) : x));
    const b = plan(a.state, next, T0 + 1_000);
    expect(tierOf(b.state, 'a19')).toBe('desk');
    expect(seatCounts(b.state)).toEqual({ desks: 12, lounge: 4, hallway: 4 });
  });

  it('goes to the lounge when every desk is busy but a lounge spot is idle', () => {
    const agents = [...many(12, 'working', 'w'), ...many(4, 'own', 'o'), agent('n', 'own')];
    const a = plan(emptySeatState(), agents, T0);
    expect(tierOf(a.state, 'n')).toBe('hallway');
    const next = agents.map((x) => (x.id === 'n' ? agent('n', 'needs') : x));
    const b = plan(a.state, next, T0 + 1_000);
    expect(tierOf(b.state, 'n')).toBe('lounge');
  });

  it('stays in the hallway only when all sixteen seats are working or waiting for the owner', () => {
    const agents = [...many(10, 'working', 'w'), ...many(6, 'needs', 'n'), agent('x', 'own')];
    const a = plan(emptySeatState(), agents, T0);
    expect(tierOf(a.state, 'x')).toBe('hallway');
    const next = agents.map((x) => (x.id === 'x' ? agent('x', 'needs') : x));
    const b = plan(a.state, next, T0 + 1_000);
    expect(tierOf(b.state, 'x')).toBe('hallway');
  });
});

describe('lounge and hallway', () => {
  it('an own idle agent in the hallway takes a lounge spot from an idle terminal session', () => {
    const agents = [
      ...many(12, 'working', 'w'),
      ...many(4, 'terminal', 't'),
      agent('h', 'terminal'),
    ];
    const a = plan(emptySeatState(), agents, T0);
    expect(tierOf(a.state, 'h')).toBe('hallway');
    const next = agents.map((x) => (x.id === 'h' ? agent('h', 'own') : x));
    const b = plan(a.state, next, T0 + SEAT_DWELL_MS);
    // an own idle agent outranks an idle terminal session, so it takes the lounge spot
    expect(tierOf(b.state, 'h')).toBe('lounge');
    expect(b.state.hallway).toHaveLength(1);
    expect(b.state.hallway[0]!.startsWith('t')).toBe(true);
  });

  it('a hallway agent that outranks a desk holder displaces it through the lounge', () => {
    const agents = [...many(12, 'own', 'o'), ...many(4, 'terminal', 't'), agent('h', 'terminal')];
    const a = plan(emptySeatState(), agents, T0);
    expect(tierOf(a.state, 'h')).toBe('hallway');
    const next = agents.map((x) => (x.id === 'h' ? agent('h', 'working') : x));
    const b = plan(a.state, next, T0 + SEAT_DWELL_MS);
    expect(tierOf(b.state, 'h')).toBe('desk');
    // the yielder (own idle) takes a lounge spot and a terminal session goes to the hallway
    const out = b.moves.filter((m) => m.to === 'hallway').map((m) => m.id);
    expect(out).toHaveLength(1);
    expect(out[0]!.startsWith('t')).toBe(true);
    expect(seatCounts(b.state)).toEqual({ desks: 12, lounge: 4, hallway: 1 });
  });
});

describe('bringIn (the owner’s click)', () => {
  const crowded = () => {
    const agents = [...many(12, 'own', 'o'), ...many(4, 'terminal', 't'), agent('h', 'terminal')];
    return { agents, a: plan(emptySeatState(), agents, T0) };
  };

  it('swaps with the most idle agent that may yield, ignoring the dwell', () => {
    const { agents, a } = crowded();
    // the terminal sessions in the lounge were idle longest (lastActive 0..3 -> t0 is 0)
    const r = bringIn(a.state, agents, 'h', T0 + 1_000)!;
    expect(r).not.toBeNull();
    expect(tierOf(r.state, 'h')).not.toBe('hallway');
    expect(r.state.hallway).toHaveLength(1);
    expect(r.state.pinned).toContain('h');
    expect(seatCounts(r.state)).toEqual({ desks: 12, lounge: 4, hallway: 1 });
  });

  it('keeps the brought-in agent where it is when the planner runs again', () => {
    const { agents, a } = crowded();
    const r = bringIn(a.state, agents, 'h', T0 + 1_000)!;
    const later = plan(r.state, agents, T0 + 20 * SEAT_DWELL_MS);
    expect(tierOf(later.state, 'h')).toBe(tierOf(r.state, 'h'));
  });

  it('never bumps an agent that works or needs the owner; says no when everybody is busy', () => {
    const agents = [...many(10, 'working', 'w'), ...many(6, 'needs', 'n'), agent('h', 'own')];
    const a = plan(emptySeatState(), agents, T0);
    expect(bringIn(a.state, agents, 'h', T0 + 1_000)).toBeNull();
  });

  it('refuses an agent that is not in the hallway', () => {
    const { agents, a } = crowded();
    expect(bringIn(a.state, agents, 'o0', T0)).toBeNull();
  });
});

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Sim {
  state: SeatState;
  agents: Map<string, SeatAgent>;
  now: number;
}

describe('property: random event streams', () => {
  const rankOf = (c: SeatClass): number => ['needs', 'working', 'own', 'terminal'].indexOf(c);

  function run(seed: number, opts: { steps: number; agents: number; tick: number; churn: number }) {
    const rand = rng(seed);
    const sim: Sim = { state: emptySeatState(), agents: new Map(), now: T0 };
    let nextId = 0;
    let needsEdges = 0;
    const classes: SeatClass[] = ['needs', 'working', 'own', 'terminal', 'own', 'terminal'];
    const addAgent = () => {
      const id = `x${nextId++}`;
      const cls = classes[Math.floor(rand() * classes.length)]!;
      if (cls === 'needs') needsEdges++;
      sim.agents.set(id, agent(id, cls, sim.now));
    };
    for (let i = 0; i < opts.agents; i++) addAgent();
    const demotions: { id: string; at: number; byNeeds: boolean }[] = [];
    const moveLog: { at: number; move: SeatMove }[] = [];

    for (let step = 0; step < opts.steps; step++) {
      sim.now += opts.tick;
      // a few random events: an agent changes class, one leaves, one arrives
      const ids = [...sim.agents.keys()];
      const changes = Math.floor(rand() * 4);
      for (let c = 0; c < changes && ids.length > 0; c++) {
        const id = ids[Math.floor(rand() * ids.length)]!;
        const cls = classes[Math.floor(rand() * classes.length)]!;
        const was = sim.agents.get(id)!;
        if (cls === 'needs' && was.cls !== 'needs') needsEdges++;
        sim.agents.set(id, {
          id,
          cls,
          lastActive: cls === 'own' || cls === 'terminal' ? was.lastActive : sim.now,
        });
      }
      if (rand() < opts.churn && ids.length > 2)
        sim.agents.delete(ids[Math.floor(rand() * ids.length)]!);
      if (rand() < opts.churn && sim.agents.size < 40) addAgent();

      const list = [...sim.agents.values()];
      const before = sim.state;
      const result = planSeats(sim.state, list, sim.now);
      sim.state = result.state;
      const st = result.state;

      // every agent is in exactly one place; caps hold; the hallway is used only when everything
      // else is full
      const seen = new Set<string>();
      for (const id of [
        ...st.desks,
        ...st.lounge.filter((x): x is string => x !== null),
        ...st.hallway,
      ]) {
        expect(seen.has(id), `${id} placed twice (seed ${seed} step ${step})`).toBe(false);
        seen.add(id);
      }
      expect(seen.size).toBe(sim.agents.size);
      expect(st.desks.length).toBeLessThanOrEqual(DESKS);
      expect(st.lounge).toHaveLength(LOUNGE_SPOTS);
      if (st.hallway.length > 0) {
        expect(st.desks.length).toBe(DESKS);
        expect(st.lounge.every((x) => x !== null)).toBe(true);
      }
      expect(renderedIds(st).length).toBeLessThanOrEqual(MAX_RENDERED_PER_ROOM);

      // who got demoted this step, and why it was allowed
      const promotedNeeds = result.moves.some(
        (m) => (m.to === 'desk' || m.to === 'lounge') && sim.agents.get(m.id)?.cls === 'needs',
      );
      for (const m of result.moves) {
        moveLog.push({ at: sim.now, move: m });
        const tierRank = { desk: 0, lounge: 1, hallway: 2 } as const;
        if (m.from !== null && tierRank[m.to] > tierRank[m.from]) {
          const a = sim.agents.get(m.id)!;
          // never bump an agent that is working or needs you
          expect(
            a.cls === 'own' || a.cls === 'terminal',
            `${m.id} (${a.cls}) bumped (seed ${seed})`,
          ).toBe(true);
          const heldSince = before.since[m.id] ?? sim.now;
          // the dwell applies unless somebody who needs the user took the seat
          if (!promotedNeeds)
            expect(
              sim.now - heldSince,
              `${m.id} bumped early (seed ${seed})`,
            ).toBeGreaterThanOrEqual(SEAT_DWELL_MS);
          demotions.push({ id: m.id, at: sim.now, byNeeds: promotedNeeds });
        }
      }

      // a needs-you agent is seated if any desk is free or an idle agent holds a desk (and the same
      // for the lounge)
      for (const a of list) {
        if (a.cls !== 'needs') continue;
        const tier = tierOf(st, a.id);
        const idleAtDesk = st.desks.some((id) => {
          const o = sim.agents.get(id)!;
          return o.cls === 'own' || o.cls === 'terminal';
        });
        if (tier !== 'desk') {
          expect(
            st.desks.length < DESKS || idleAtDesk,
            `needs-you ${a.id} unseated (seed ${seed} step ${step})`,
          ).toBe(false);
        }
        if (tier === 'hallway') {
          const idleInLounge = st.lounge.some((id) => {
            if (id === null) return true;
            const o = sim.agents.get(id)!;
            return o.cls === 'own' || o.cls === 'terminal';
          });
          expect(idleInLounge, `needs-you ${a.id} in the hallway (seed ${seed} step ${step})`).toBe(
            false,
          );
        }
      }

      // a better-ranked agent never waits behind a worse-ranked one that has served its dwell
      for (const id of [...st.hallway, ...st.lounge.filter((x): x is string => x !== null)]) {
        const waiting = sim.agents.get(id)!;
        for (const holder of st.desks) {
          const h = sim.agents.get(holder)!;
          if (
            (h.cls === 'own' || h.cls === 'terminal') &&
            rankOf(waiting.cls) < rankOf(h.cls) &&
            (waiting.cls === 'needs' || sim.now - (st.since[holder] ?? 0) >= SEAT_DWELL_MS)
          ) {
            throw new Error(
              `${id} (${waiting.cls}) waits behind ${holder} (${h.cls}) (seed ${seed} step ${step})`,
            );
          }
        }
      }
    }
    return { demotions, moveLog, needsEdges };
  }

  it('keeps the invariants over many random streams', () => {
    for (let seed = 1; seed <= 60; seed++) {
      run(seed, { steps: 120, agents: 8 + (seed % 14), tick: 5_000, churn: 0.15 });
    }
  });

  it('bounds the swaps: nobody is bumped more than twice a minute, and only needs-you bumps skip the dwell', () => {
    let total = 0;
    let byNeedsTotal = 0;
    for (let seed = 100; seed < 140; seed++) {
      const { demotions, needsEdges } = run(seed, {
        steps: 240,
        agents: 22,
        tick: 2_000,
        churn: 0.1,
      });
      // an agent is bumped by anyone but a needs-you agent at most once per dwell
      const byAgent = new Map<string, number[]>();
      for (const d of demotions.filter((x) => !x.byNeeds))
        byAgent.set(d.id, [...(byAgent.get(d.id) ?? []), d.at]);
      for (const [id, times] of byAgent) {
        for (let i = 1; i < times.length; i++) {
          expect(
            times[i]! - times[i - 1]!,
            `${id} bumped twice inside the dwell (seed ${seed})`,
          ).toBeGreaterThanOrEqual(SEAT_DWELL_MS);
        }
      }
      // the skipped dwell is only for somebody who needs the user: each such agent causes at most
      // two seat changes
      const needsBumps = demotions.filter((x) => x.byNeeds).length;
      total += demotions.length;
      byNeedsTotal += needsBumps;
      expect(needsBumps, `seed ${seed}`).toBeLessThanOrEqual(2 * needsEdges);
      // seat swaps per minute overall: bounded by what the events can cause (never a runaway)
      const perMinute = new Map<number, number>();
      for (const d of demotions) {
        const bucket = Math.floor(d.at / 60_000);
        perMinute.set(bucket, (perMinute.get(bucket) ?? 0) + 1);
      }
      for (const n of perMinute.values()) expect(n).toBeLessThanOrEqual(2 * 22);
    }
    // not vacuous: the streams really do bump people, some of them for a needs-you agent
    expect(total).toBeGreaterThan(100);
    expect(byNeedsTotal).toBeGreaterThan(10);
  });

  it('does not oscillate when two agents flip between working and idle every few seconds', () => {
    const agents = (flip: boolean): SeatAgent[] => [
      ...many(12, 'own', 'o'),
      agent('p', flip ? 'working' : 'own', 500),
      agent('q', flip ? 'own' : 'working', 600),
    ];
    let state = planSeats(emptySeatState(), agents(false), T0).state;
    let swaps = 0;
    const minutes = 5;
    for (let t = 1; t <= minutes * 30; t++) {
      const now = T0 + t * 2_000;
      const r = planSeats(state, agents(t % 2 === 0), now);
      swaps += r.moves.filter((m) => m.from === 'desk').length;
      state = r.state;
    }
    // one swap a minute at most, however fast they flip (60 s dwell on every seat that was just
    // taken)
    expect(swaps).toBeLessThanOrEqual(minutes + 1);
  });
});
