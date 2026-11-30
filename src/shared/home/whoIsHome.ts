import { SEAT_DWELL_MS, seatRank, type SeatClass } from '../seatPlan';

// A resident must have been home this long before it can be sent out (the seat planner's dwell).
export const HOME_DWELL_MS = SEAT_DWELL_MS;
/** how long a resident the user called home is safe from being sent out again */
export const PIN_MS = 10 * 60 * 1000;

export type OutPlace = 'cafe' | 'walk';

export interface HomeAgent {
  id: string;
  cls: SeatClass;
  lastActive: number;
}

export interface HomeState {
  home: string[];
  /** Agents that are out, in the order they left */
  out: string[];
  /** When each agent got the place it holds now (ms): the dwell clock */
  since: Record<string, number>;
  // Agents the user called home: id -> when the pin ends (ms).
  pinned: Record<string, number>;
}

export interface HomeMove {
  id: string;
  // null = the agent was not known before.
  from: 'home' | 'out' | null;
  to: 'home' | 'out';
}

export interface HomePlan {
  state: HomeState;
  // What changed, in order. A swap is two moves.
  moves: HomeMove[];
}

export function emptyHomeState(): HomeState {
  return { home: [], out: [], since: {}, pinned: {} };
}

export const mustBeHome = (cls: SeatClass): boolean => cls === 'needs' || cls === 'working';

export function outPlaceOf(id: string): OutPlace {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) & 1) === 0 ? 'cafe' : 'walk';
}

export function outLabel(place: OutPlace): string {
  return place === 'cafe' ? 'Out · café' : 'Out · walk';
}

export function outList(state: HomeState): { id: string; place: OutPlace }[] {
  return state.out.map((id) => ({ id, place: outPlaceOf(id) }));
}

export const isHome = (state: HomeState, id: string): boolean => state.home.includes(id);
export const isOut = (state: HomeState, id: string): boolean => state.out.includes(id);

export function planHome(
  prev: HomeState,
  agents: readonly HomeAgent[],
  now: number,
  capacity: number,
): HomePlan {
  const cap = Math.max(0, Math.floor(capacity));
  const byId = new Map(agents.map((a) => [a.id, a]));
  const order = new Map(agents.map((a, i) => [a.id, i]));
  const moves: HomeMove[] = [];

  const home = prev.home.filter((id) => byId.has(id));
  const out = prev.out.filter((id) => byId.has(id) && !home.includes(id));
  const since: Record<string, number> = {};
  for (const id of [...home, ...out]) since[id] = prev.since[id] ?? now;
  const pinned: Record<string, number> = {};
  for (const [id, until] of Object.entries(prev.pinned)) {
    if (byId.has(id) && until > now && home.includes(id)) pinned[id] = until;
  }

  const get = (id: string): HomeAgent => byId.get(id) as HomeAgent;
  const rank = (id: string): number => seatRank(get(id).cls);
  const yieldable = (id: string): boolean => {
    const cls = get(id).cls;
    return !mustBeHome(cls) && pinned[id] === undefined;
  };
  const served = (id: string): boolean => now - (since[id] ?? now) >= HOME_DWELL_MS;
  const goOut = (id: string, from: 'home' | null): void => {
    const at = home.indexOf(id);
    if (at >= 0) home.splice(at, 1);
    out.push(id);
    since[id] = now;
    delete pinned[id];
    moves.push({ id, from, to: 'out' });
  };
  const goHome = (id: string, from: 'out' | null): void => {
    const at = out.indexOf(id);
    if (at >= 0) out.splice(at, 1);
    home.push(id);
    since[id] = now;
    moves.push({ id, from, to: 'home' });
  };
  /** Best first; among equals the usual order (the user's agents first, then creation order) */
  const betterNew = (a: string, b: string): number =>
    rank(a) - rank(b) || (order.get(a) ?? 0) - (order.get(b) ?? 0);
  // Who yields first: the lowest priority, then the one idle longest, then the one at home longest.
  const yieldFirst = (a: string, b: string): number =>
    rank(b) - rank(a) ||
    get(a).lastActive - get(b).lastActive ||
    (since[a] ?? 0) - (since[b] ?? 0) ||
    (a < b ? -1 : a > b ? 1 : 0);

  const known = new Set([...home, ...out]);
  const arrivals = agents.filter((a) => !known.has(a.id)).map((a) => a.id);
  arrivals.sort(betterNew);
  for (const id of arrivals) {
    since[id] = now;
    if (home.length < cap || mustBeHome(get(id).cls)) {
      home.push(id);
      moves.push({ id, from: null, to: 'home' });
    } else {
      out.push(id);
      moves.push({ id, from: null, to: 'out' });
    }
  }

  for (const id of [...out].sort(betterNew)) if (mustBeHome(get(id).cls)) goHome(id, 'out');

  // ---- too many at home
  while (home.length > cap) {
    const candidates = home.filter((id) => yieldable(id) && served(id)).sort(yieldFirst);
    const victim = candidates[0];
    if (victim === undefined) break;
    goOut(victim, 'home');
  }

  while (home.length < cap && out.length > 0) {
    const next = [...out].sort(
      (a, b) => rank(a) - rank(b) || (since[a] ?? 0) - (since[b] ?? 0) || betterNew(a, b),
    )[0] as string;
    goHome(next, 'out');
  }

  for (let guard = 0; guard < 128; guard++) {
    let changed = false;
    for (const c of [...out].sort(betterNew)) {
      const victim = home
        .filter((h) => yieldable(h) && served(h) && rank(h) > rank(c))
        .sort(yieldFirst)[0];
      if (victim === undefined) continue;
      goOut(victim, 'home');
      goHome(c, 'out');
      changed = true;
      break;
    }
    if (!changed) break;
  }

  return { state: { home, out, since, pinned }, moves };
}

export type CallHomeRefusal = 'not-out' | 'nobody-can-yield';

export type CallHomeResult =
  { ok: true; plan: HomePlan; swappedOut: string | null } | { ok: false; reason: CallHomeRefusal };

export function callHome(
  prev: HomeState,
  agents: readonly HomeAgent[],
  id: string,
  now: number,
  capacity: number,
): CallHomeResult {
  if (!prev.out.includes(id)) return { ok: false, reason: 'not-out' };
  const byId = new Map(agents.map((a) => [a.id, a]));
  if (!byId.has(id)) return { ok: false, reason: 'not-out' };
  const home = prev.home.filter((h) => byId.has(h));
  const out = prev.out.filter((o) => o !== id && byId.has(o));
  const since = { ...prev.since, [id]: now };
  const pinned = { ...prev.pinned };
  const moves: HomeMove[] = [];
  let swappedOut: string | null = null;
  if (home.length >= Math.max(0, Math.floor(capacity))) {
    // the most idle resident that may yield; one that only just came home is the last choice,
    // whoever it is
    const servedDwell = (h: string): boolean => now - (since[h] ?? now) >= HOME_DWELL_MS;
    const victim =
      home
        .filter((h) => {
          const a = byId.get(h);
          return a !== undefined && !mustBeHome(a.cls) && pinned[h] === undefined;
        })
        .sort((x, y) => {
          const a = byId.get(x) as HomeAgent;
          const b = byId.get(y) as HomeAgent;
          return (
            Number(servedDwell(y)) - Number(servedDwell(x)) ||
            a.lastActive - b.lastActive ||
            seatRank(b.cls) - seatRank(a.cls) ||
            (x < y ? -1 : x > y ? 1 : 0)
          );
        })[0] ?? null;
    if (victim === null) return { ok: false, reason: 'nobody-can-yield' };
    home.splice(home.indexOf(victim), 1);
    out.push(victim);
    since[victim] = now;
    delete pinned[victim];
    moves.push({ id: victim, from: 'home', to: 'out' });
    swappedOut = victim;
  }
  home.push(id);
  pinned[id] = now + PIN_MS;
  moves.push({ id, from: 'out', to: 'home' });
  // the swap puts the agent that leaves first (a walk out, then a walk in), as the seat planner
  // does
  moves.sort((a, b) => (a.to === 'out' ? 0 : 1) - (b.to === 'out' ? 0 : 1));
  return { ok: true, plan: { state: { home, out, since, pinned }, moves }, swappedOut };
}

export function homeCounts(state: HomeState): { home: number; out: number } {
  return { home: state.home.length, out: state.out.length };
}
