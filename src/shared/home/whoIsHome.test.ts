import { describe, expect, it, vi } from 'vitest';
import type { SeatClass } from '../seatPlan';
import {
  HOME_DWELL_MS,
  PIN_MS,
  callHome,
  emptyHomeState,
  homeCounts,
  mustBeHome,
  outLabel,
  outList,
  outPlaceOf,
  planHome,
  type HomeAgent,
  type HomeMove,
  type HomeState,
} from './whoIsHome';

// Heavy under a busy machine (full-suite runs); generous per-test time.
vi.setConfig({ testTimeout: 60_000 });

const T0 = 1_000_000;
const agent = (id: string, cls: SeatClass = 'own', lastActive = 0): HomeAgent => ({
  id,
  cls,
  lastActive,
});
const many = (n: number, cls: SeatClass = 'own', prefix = 'a'): HomeAgent[] =>
  Array.from({ length: n }, (_, i) => agent(`${prefix}${i}`, cls, i));
const plan = (prev: HomeState, agents: HomeAgent[], now: number, cap = 6) =>
  planHome(prev, agents, now, cap);

describe('who is home: first placement', () => {
  it('everybody is home when the house has room', () => {
    const { state, moves } = plan(emptyHomeState(), many(5), T0);
    expect(state.home).toEqual(['a0', 'a1', 'a2', 'a3', 'a4']);
    expect(state.out).toEqual([]);
    expect(moves.every((m) => m.from === null && m.to === 'home')).toBe(true);
  });

  it('over capacity the best stay: needs you, then working, then own idle, then terminal', () => {
    const agents = [
      ...many(4, 'terminal', 't'),
      ...many(4, 'own', 'o'),
      agent('w1', 'working'),
      agent('n1', 'needs'),
    ];
    const { state } = plan(emptyHomeState(), agents, T0, 6);
    expect(state.home).toHaveLength(6);
    expect(state.home).toContain('n1');
    expect(state.home).toContain('w1');
    expect(state.home.filter((id) => id.startsWith('o'))).toHaveLength(4);
    expect(state.out.every((id) => id.startsWith('t'))).toBe(true);
    expect(state.out).toHaveLength(4);
  });

  it('busy agents are home even past the capacity', () => {
    const { state } = plan(
      emptyHomeState(),
      [...many(5, 'working', 'w'), ...many(3, 'needs', 'n')],
      T0,
      6,
    );
    expect(state.home).toHaveLength(8);
    expect(state.out).toEqual([]);
  });

  it('a capacity of zero keeps only the busy ones home', () => {
    const { state } = plan(emptyHomeState(), [agent('a'), agent('w', 'working')], T0, 0);
    expect(state.home).toEqual(['w']);
    expect(state.out).toEqual(['a']);
  });
});

describe('who is home: hysteresis', () => {
  const crowded = (): { state: HomeState; agents: HomeAgent[] } => {
    const agents = many(8);
    return { state: plan(emptyHomeState(), agents, T0).state, agents };
  };

  it('nobody moves while the same ranks are in the same places', () => {
    const { state, agents } = crowded();
    const next = plan(state, agents, T0 + 10 * HOME_DWELL_MS);
    expect(next.moves).toEqual([]);
    expect(next.state.home).toEqual(state.home);
  });

  it('a working agent that is out comes home at once; the longest-idle resident leaves once its dwell is served', () => {
    const { state, agents } = crowded();
    const outId = state.out[0] as string;
    const changed = agents.map((a) => (a.id === outId ? { ...a, cls: 'working' as const } : a));
    const early = plan(state, changed, T0 + 5_000);
    expect(early.state.home).toContain(outId);
    // still within the dwell: the house is over capacity for a while, nobody is thrown out yet
    expect(early.state.home).toHaveLength(7);
    const later = plan(early.state, changed, T0 + HOME_DWELL_MS + 1);
    expect(later.state.home).toHaveLength(6);
    expect(later.state.home).toContain(outId);
    expect(later.moves.filter((m) => m.to === 'out')).toHaveLength(1);
  });

  it('a needs-you agent that is out comes home at once and an idle resident makes room after the dwell', () => {
    const { state, agents } = crowded();
    const outId = state.out[1] as string;
    const changed = agents.map((a) => (a.id === outId ? { ...a, cls: 'needs' as const } : a));
    const p = plan(state, changed, T0 + HOME_DWELL_MS);
    expect(p.state.home).toContain(outId);
    expect(p.state.home).toHaveLength(6);
  });

  it('a resident that is working is never the one sent out', () => {
    const agents = [...many(6, 'own', 'o'), agent('x', 'own', 0)];
    const first = plan(emptyHomeState(), agents, T0).state;
    const home = first.home;
    // everybody at home starts working except one; the out agent is idle too: nobody swaps
    const busy = agents.map((a) =>
      home.includes(a.id) && a.id !== home[0] ? { ...a, cls: 'working' as const } : a,
    );
    const p = plan(first, busy, T0 + 10 * HOME_DWELL_MS);
    for (const a of busy) if (a.cls === 'working') expect(p.state.home).toContain(a.id);
  });

  it('a better-ranked agent replaces a worse one only after the worse one served its dwell', () => {
    const terminals = many(6, 'terminal', 't');
    const first = plan(emptyHomeState(), terminals, T0, 6).state;
    const agents = [...terminals, agent('o', 'own', 0)];
    const start = plan(first, agents, T0 + 1_000, 6);
    expect(start.state.out).toEqual(['o']);
    expect(start.state.home).toHaveLength(6);
    const soon = plan(start.state, agents, T0 + 2_000);
    expect(soon.moves).toEqual([]);
    const later = plan(start.state, agents, T0 + HOME_DWELL_MS + 1_000);
    expect(later.state.home).toContain('o');
    expect(later.state.out).toHaveLength(1);
    expect(later.state.out[0]?.startsWith('t')).toBe(true);
  });

  it('an agent of the same rank never replaces another', () => {
    const agents = many(7);
    const start = plan(emptyHomeState(), agents, T0).state;
    const later = plan(start, agents, T0 + 10 * HOME_DWELL_MS);
    expect(later.moves).toEqual([]);
  });

  it('a free place is taken at once by the best waiting agent', () => {
    const agents = [...many(6, 'own', 'o'), agent('u', 'own', 3), agent('t', 'terminal')];
    const start = plan(emptyHomeState(), agents, T0).state;
    expect([...start.out].sort()).toEqual(['t', 'u']);
    const gone = agents.filter((a) => a.id !== 'o0');
    const p = plan(start, gone, T0 + 1_000);
    expect(p.state.home).toContain('u');
    expect(p.state.out).toEqual(['t']);
  });

  it('forgets agents that were removed', () => {
    const agents = many(8);
    const start = plan(emptyHomeState(), agents, T0).state;
    const p = plan(start, agents.slice(0, 3), T0 + 1_000);
    expect([...p.state.home, ...p.state.out].sort()).toEqual(['a0', 'a1', 'a2']);
    expect(Object.keys(p.state.since).sort()).toEqual(['a0', 'a1', 'a2']);
  });

  it('is deterministic and never mutates its input', () => {
    const agents = many(9);
    const start = plan(emptyHomeState(), agents, T0).state;
    const frozen = JSON.stringify(start);
    const a = plan(start, agents, T0 + HOME_DWELL_MS);
    const b = plan(start, agents, T0 + HOME_DWELL_MS);
    expect(a).toEqual(b);
    expect(JSON.stringify(start)).toBe(frozen);
  });
});

describe('who is home: a place when out', () => {
  it('is deterministic per agent and both places occur', () => {
    const places = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const id = `agent-${i}`;
      expect(outPlaceOf(id)).toBe(outPlaceOf(id));
      places.add(outPlaceOf(id));
    }
    expect(places).toEqual(new Set(['cafe', 'walk']));
  });

  it('has the board words', () => {
    expect(outLabel('cafe')).toBe('Out · café');
    expect(outLabel('walk')).toBe('Out · walk');
    const state = plan(emptyHomeState(), many(8), T0).state;
    expect(outList(state).map((o) => o.id)).toEqual(state.out);
    expect(homeCounts(state)).toEqual({ home: 6, out: 2 });
  });
});

describe('call home', () => {
  const start = (n = 8, cap = 6) => {
    const agents = many(n).map((a, i) => ({ ...a, lastActive: 100 + i }));
    return { agents, state: plan(emptyHomeState(), agents, T0, cap).state };
  };

  it('swaps with the most idle resident and pins the agent', () => {
    const { agents, state } = start();
    const id = state.out[0] as string;
    const r = callHome(state, agents, id, T0 + 5_000, 6);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.state.home).toContain(id);
    expect(r.plan.state.home).toHaveLength(6);
    expect(r.plan.state.pinned[id]).toBe(T0 + 5_000 + PIN_MS);
    // the most idle resident is the one with the smallest lastActive
    const homeIdle = [...state.home].sort(
      (a, b) =>
        (agents.find((x) => x.id === a)?.lastActive ?? 0) -
        (agents.find((x) => x.id === b)?.lastActive ?? 0),
    )[0];
    expect(r.swappedOut).toBe(homeIdle);
    expect(r.plan.moves[0]).toEqual({ id: homeIdle, from: 'home', to: 'out' });
    expect(r.plan.moves[1]).toEqual({ id, from: 'out', to: 'home' });
  });

  it('the dwell does not apply, but busy, waiting and pinned residents never yield', () => {
    const { agents, state } = start(8, 6);
    const id = state.out[0] as string;
    const allBusy = agents.map((a) =>
      state.home.includes(a.id) ? { ...a, cls: 'working' as const } : a,
    );
    expect(callHome(state, allBusy, id, T0 + 1, 6)).toEqual({
      ok: false,
      reason: 'nobody-can-yield',
    });
    const first = callHome(state, agents, id, T0 + 1, 6);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    // pin the others too: call home each remaining out agent until nobody can yield
    let st = first.plan.state;
    for (let i = 0; i < 10; i++) {
      const next = st.out[0];
      if (!next) break;
      const r = callHome(st, agents, next, T0 + 2 + i, 6);
      if (!r.ok) {
        expect(r.reason).toBe('nobody-can-yield');
        break;
      }
      st = r.plan.state;
    }
    expect(Object.keys(st.pinned).length).toBeGreaterThan(1);
  });

  it('a pinned agent is not sent out by the planner until the pin ends', () => {
    const { agents, state } = start(8, 6);
    const id = state.out[0] as string;
    const r = callHome(state, agents, id, T0 + 1, 6);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // a terminal session at home would normally yield to nobody; shrink the house so someone must
    // leave
    const p = planHome(r.plan.state, agents, T0 + HOME_DWELL_MS + 10, 5);
    expect(p.state.home).toContain(id);
    const afterPin = planHome(p.state, agents, T0 + PIN_MS + HOME_DWELL_MS, 3);
    expect(afterPin.state.home).toHaveLength(3);
  });

  it('takes a free place when there is one and refuses an agent that is not out', () => {
    const agents = many(3);
    const state = plan(emptyHomeState(), agents, T0, 6).state;
    expect(callHome(state, agents, 'a0', T0, 6)).toEqual({ ok: false, reason: 'not-out' });
    const small = plan(emptyHomeState(), many(4), T0, 2).state;
    const out = small.out[0] as string;
    const r = callHome(small, many(4), out, T0, 3);
    expect(r.ok && r.swappedOut).toBe(null);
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

const CLASSES: SeatClass[] = ['needs', 'working', 'own', 'terminal'];

describe('who is home: random event streams', () => {
  it('keeps its invariants and never oscillates (300 seeds)', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rand = rng(seed * 7919);
      const cap = 2 + Math.floor(rand() * 12);
      let n = 1 + Math.floor(rand() * 20);
      let nextId = n;
      const agents = new Map<string, HomeAgent>();
      for (let i = 0; i < n; i++)
        agents.set(`a${i}`, agent(`a${i}`, CLASSES[Math.floor(rand() * 4)] as SeatClass, 0));
      let now = T0;
      let state = emptyHomeState();
      const lastMove = new Map<string, { at: number; to: 'home' | 'out'; cls: SeatClass }>();
      for (let step = 0; step < 120; step++) {
        // random events: a state change, an arrival, a removal, a call home
        const events = 1 + Math.floor(rand() * 3);
        for (let e = 0; e < events; e++) {
          const r = rand();
          const ids = [...agents.keys()];
          if (r < 0.6 && ids.length > 0) {
            const id = ids[Math.floor(rand() * ids.length)] as string;
            const cur = agents.get(id) as HomeAgent;
            agents.set(id, {
              ...cur,
              cls: CLASSES[Math.floor(rand() * 4)] as SeatClass,
              lastActive: now,
            });
          } else if (r < 0.75 && agents.size < 40) {
            const id = `a${nextId++}`;
            agents.set(id, agent(id, CLASSES[Math.floor(rand() * 4)] as SeatClass, now));
            n++;
          } else if (r < 0.85 && ids.length > 1) {
            agents.delete(ids[Math.floor(rand() * ids.length)] as string);
          }
        }
        now += Math.floor(rand() * 40_000) + 500;
        const list = [...agents.values()];
        const prev = state;
        const base = planHome(prev, list, now, cap);
        let result = base;
        const waived = new Set<string>();
        if (rand() < 0.15 && base.state.out.length > 0) {
          const target = base.state.out[Math.floor(rand() * base.state.out.length)] as string;
          const called = callHome(base.state, list, target, now, cap);
          if (called.ok) {
            // the dwell is waived for a call: the caller and the swapped-out resident may move
            // early
            for (const m of called.plan.moves) waived.add(m.id);
            result = { state: called.plan.state, moves: [...base.moves, ...called.plan.moves] };
          }
        }
        state = result.state;
        checkInvariants(state, list, now, cap, seed, step);
        checkMoves(prev, result.moves, list, now, cap, lastMove, waived, seed, step);
      }
    }
  });

  it('a stable crowd makes no moves at all, however long it runs (200 seeds)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rand = rng(seed * 104729);
      const cap = 3 + Math.floor(rand() * 8);
      const list = Array.from({ length: cap + 1 + Math.floor(rand() * 10) }, (_, i) =>
        agent(`s${i}`, (['own', 'terminal'] as const)[Math.floor(rand() * 2)] as SeatClass, i),
      );
      let state = planHome(emptyHomeState(), list, T0, cap).state;
      for (let step = 1; step < 60; step++) {
        const p = planHome(state, list, T0 + step * 30_000, cap);
        // after the initial placement only a strictly better rank may move in, and then only once
        for (const m of p.moves) expect(m.from).not.toBeNull();
        state = p.state;
      }
      const settled = planHome(state, list, T0 + 10_000_000, cap);
      expect(settled.moves).toEqual([]);
    }
  });
});

function checkInvariants(
  state: HomeState,
  list: HomeAgent[],
  now: number,
  cap: number,
  seed: number,
  step: number,
): void {
  const where = `seed ${seed} step ${step}`;
  const ids = list.map((a) => a.id).sort();
  expect([...state.home, ...state.out].sort(), where).toEqual(ids);
  expect(new Set([...state.home, ...state.out]).size, where).toBe(ids.length);
  const cls = new Map(list.map((a) => [a.id, a.cls]));
  // busy and waiting agents are never out
  for (const id of state.out)
    expect(mustBeHome(cls.get(id) as SeatClass), `${where} ${id} out`).toBe(false);
  // a place that is free is not left empty while somebody waits
  if (state.home.length < cap) expect(state.out, where).toEqual([]);
  // over capacity only while nobody can be sent out: everyone idle at home is pinned or inside its
  // dwell
  if (state.home.length > cap) {
    for (const id of state.home) {
      if (mustBeHome(cls.get(id) as SeatClass)) continue;
      const protectedNow =
        state.pinned[id] !== undefined || now - (state.since[id] ?? now) < HOME_DWELL_MS;
      expect(protectedNow, `${where} ${id} could have left`).toBe(true);
    }
  }
}

function checkMoves(
  prev: HomeState,
  moves: HomeMove[],
  list: HomeAgent[],
  now: number,
  cap: number,
  lastMove: Map<string, { at: number; to: 'home' | 'out'; cls: SeatClass }>,
  waived: ReadonlySet<string>,
  seed: number,
  step: number,
): void {
  const where = `seed ${seed} step ${step}`;
  const cls = new Map(list.map((a) => [a.id, a.cls]));
  const rank = (c: SeatClass): number => CLASSES.indexOf(c);
  for (const m of moves) {
    if (m.from === 'home' && m.to === 'out') {
      // sent out: it had served the dwell (a call home waives it)
      const stamp = prev.since[m.id];
      if (!waived.has(m.id) && stamp !== undefined)
        expect(now - stamp, `${where} ${m.id} left before its dwell`).toBeGreaterThanOrEqual(
          HOME_DWELL_MS,
        );
      expect(mustBeHome(cls.get(m.id) as SeatClass), `${where} busy ${m.id} sent out`).toBe(false);
    }
    if (m.from === 'out' && m.to === 'home') {
      // came home early only for a reason: busy, a free place, or a strictly worse resident went
      // out in the same plan
      const early = lastMove.get(m.id);
      const quick = early !== undefined && early.to === 'out' && now - early.at < HOME_DWELL_MS;
      if (quick && !waived.has(m.id)) {
        const busy = mustBeHome(cls.get(m.id) as SeatClass);
        const freePlace = prev.home.filter((id) => cls.has(id)).length < cap;
        const swapped = moves.some(
          (o) =>
            o.to === 'out' &&
            o.from === 'home' &&
            rank(cls.get(o.id) as SeatClass) > rank(cls.get(m.id) as SeatClass),
        );
        const reduced = prev.home.length >= cap && moves.some((o) => o.to === 'out');
        expect(busy || freePlace || swapped || reduced, `${where} ${m.id} flapped`).toBe(true);
      }
    }
    lastMove.set(m.id, { at: now, to: m.to, cls: cls.get(m.id) as SeatClass });
  }
}
