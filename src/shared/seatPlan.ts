// Who sits where when one room has more agents than desks.

import { LOUNGE_SPOTS, MAX_AGENTS_PER_ROOM, type VisualState } from './agent';

export const SEAT_DWELL_MS = 60_000;

export type SeatClass = 'needs' | 'working' | 'own' | 'terminal';
export type SeatTier = 'desk' | 'lounge' | 'hallway';

const RANK: Record<SeatClass, number> = { needs: 0, working: 1, own: 2, terminal: 3 };
export const seatRank = (cls: SeatClass): number => RANK[cls];

export interface SeatAgent {
  id: string;
  cls: SeatClass;
  lastActive: number;
}

export interface SeatCaps {
  desks: number;
  lounge: number;
}
export const DEFAULT_SEAT_CAPS: SeatCaps = { desks: MAX_AGENTS_PER_ROOM, lounge: LOUNGE_SPOTS };

export interface SeatState {
  desks: string[];
  lounge: (string | null)[];
  /** Everyone else, in the order they arrived */
  hallway: string[];
  since: Record<string, number>;
  pinned: string[];
}

export interface SeatMove {
  id: string;
  // null = the agent was not in the room before.
  from: SeatTier | null;
  to: SeatTier;
}

export interface SeatPlan {
  state: SeatState;
  moves: SeatMove[];
}

export function emptySeatState(caps: SeatCaps = DEFAULT_SEAT_CAPS): SeatState {
  return {
    desks: [],
    lounge: Array.from({ length: caps.lounge }, () => null),
    hallway: [],
    since: {},
    pinned: [],
  };
}

const WORKING_VISUALS: readonly VisualState[] = [
  'thinking',
  'reading',
  'editing',
  'running',
  'web',
  'subagent',
];

export const isWorkingVisual = (visual: VisualState): boolean => WORKING_VISUALS.includes(visual);

export function seatClassOf(input: {
  needsYou: boolean;
  working: boolean;
  external: boolean;
}): SeatClass {
  if (input.needsYou) return 'needs';
  if (input.working) return 'working';
  return input.external ? 'terminal' : 'own';
}

export function tierOf(state: SeatState, id: string): SeatTier | null {
  if (state.desks.includes(id)) return 'desk';
  if (state.lounge.includes(id)) return 'lounge';
  if (state.hallway.includes(id)) return 'hallway';
  return null;
}

/** Everyone the room draws, desks first then the lounge */
export const renderedIds = (state: SeatState): string[] => [
  ...state.desks,
  ...state.lounge.filter((id): id is string => id !== null),
];

/** Can a seat holder with this class be bumped by anyone at all? */
const yieldableClass = (cls: SeatClass): boolean => cls === 'own' || cls === 'terminal';

export function planSeats(
  prev: SeatState,
  agents: readonly SeatAgent[],
  now: number,
  caps: SeatCaps = DEFAULT_SEAT_CAPS,
): SeatPlan {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const order = new Map(agents.map((a, i) => [a.id, i]));
  const moves: SeatMove[] = [];

  // A leaver leaves a hole
  const desks: (string | null)[] = prev.desks
    .slice(0, caps.desks)
    .map((id) => (byId.has(id) ? id : null));
  const deskIds = (): string[] => desks.filter((x): x is string => x !== null);
  // index of a desk a new holder can take, or -1.
  const freeDesk = (): number => {
    const hole = desks.indexOf(null);
    if (hole >= 0) return hole;
    return desks.length < caps.desks ? desks.length : -1;
  };
  const placeDesk = (at: number, id: string): void => {
    if (at === desks.length) desks.push(id);
    else desks[at] = id;
  };
  const lounge: (string | null)[] = Array.from({ length: caps.lounge }, (_, i) => {
    const id = prev.lounge[i] ?? null;
    return id !== null && byId.has(id) && !desks.includes(id) ? id : null;
  });
  const hallway = prev.hallway.filter(
    (id) => byId.has(id) && !desks.includes(id) && !lounge.includes(id),
  );
  const since: Record<string, number> = {};
  for (const id of [...deskIds(), ...lounge.filter((x): x is string => x !== null), ...hallway]) {
    since[id] = prev.since[id] ?? now;
  }
  const pinned = new Set(prev.pinned.filter((id) => byId.has(id)));

  const get = (id: string): SeatAgent => byId.get(id)!;
  const rank = (id: string): number => RANK[get(id).cls];
  const better = (a: string, b: string): number =>
    rank(a) - rank(b) ||
    (since[a] ?? now) - (since[b] ?? now) ||
    (order.get(a) ?? 0) - (order.get(b) ?? 0);

  const placed = new Set([
    ...deskIds(),
    ...lounge.filter((x): x is string => x !== null),
    ...hallway,
  ]);
  const arrivals = agents.filter((a) => !placed.has(a.id)).map((a) => a.id);
  arrivals.sort(better);
  for (const id of arrivals) {
    since[id] = now;
    const free = freeDesk();
    if (free >= 0) {
      placeDesk(free, id);
      moves.push({ id, from: null, to: 'desk' });
      continue;
    }
    const freeSpot = lounge.indexOf(null);
    if (freeSpot >= 0) {
      lounge[freeSpot] = id;
      moves.push({ id, from: null, to: 'lounge' });
    } else {
      hallway.push(id);
      moves.push({ id, from: null, to: 'hallway' });
    }
  }

  const canYield = (holder: string, challenger: string): boolean => {
    const h = get(holder);
    if (!yieldableClass(h.cls) || pinned.has(holder)) return false;
    if (rank(challenger) >= RANK[h.cls]) return false;
    if (get(challenger).cls !== 'needs' && now - (since[holder] ?? now) < SEAT_DWELL_MS)
      return false;
    return true;
  };
  const pickYielder = (holders: readonly string[], challenger: string): string | null => {
    let best: string | null = null;
    for (const h of holders) {
      if (!canYield(h, challenger)) continue;
      if (best === null) {
        best = h;
        continue;
      }
      const a = get(h);
      const b = get(best);
      if (
        RANK[a.cls] > RANK[b.cls] ||
        (RANK[a.cls] === RANK[b.cls] &&
          (a.lastActive < b.lastActive ||
            (a.lastActive === b.lastActive &&
              ((since[h] ?? 0) < (since[best] ?? 0) ||
                ((since[h] ?? 0) === (since[best] ?? 0) && h < best)))))
      ) {
        best = h;
      }
    }
    return best;
  };
  const loungeIds = (): string[] => lounge.filter((x): x is string => x !== null);
  const dropFromLounge = (id: string): number => {
    const at = lounge.indexOf(id);
    if (at >= 0) lounge[at] = null;
    return at;
  };
  const dropFromHallway = (id: string): void => {
    const at = hallway.indexOf(id);
    if (at >= 0) hallway.splice(at, 1);
  };
  const move = (id: string, from: SeatTier, to: SeatTier): void => {
    since[id] = now;
    moves.push({ id, from, to });
  };

  // ---- promotions, best first, until nothing changes.
  for (let guard = 0; guard < 128; guard++) {
    let changed = false;

    // a desk: for a lounge or hallway agent, a free one, or the desk of the idle agent that yields
    const wanting = [...loungeIds(), ...hallway].sort(better);
    for (const c of wanting) {
      const fromTier: SeatTier = lounge.includes(c) ? 'lounge' : 'hallway';
      const open = freeDesk();
      if (open >= 0) {
        dropFromLounge(c);
        dropFromHallway(c);
        placeDesk(open, c);
        move(c, fromTier, 'desk');
        changed = true;
        break;
      }
      const y = pickYielder(deskIds(), c);
      if (y === null) continue;
      const at = desks.indexOf(y);
      desks[at] = c;
      const spot = dropFromLounge(c);
      dropFromHallway(c);
      move(c, fromTier, 'desk');
      pinned.delete(y);
      if (spot >= 0) {
        lounge[spot] = y;
        move(y, 'desk', 'lounge');
      } else {
        // the challenger came from the hallway: the yielder needs a lounge spot of its own
        const free = lounge.indexOf(null);
        if (free >= 0) {
          lounge[free] = y;
          move(y, 'desk', 'lounge');
        } else {
          const z = pickYielder(loungeIds(), y);
          if (z !== null) {
            const zAt = lounge.indexOf(z);
            lounge[zAt] = y;
            move(y, 'desk', 'lounge');
            hallway.push(z);
            pinned.delete(z);
            move(z, 'lounge', 'hallway');
          } else {
            hallway.push(y);
            move(y, 'desk', 'hallway');
          }
        }
      }
      changed = true;
      break;
    }
    if (changed) continue;

    // a lounge spot: for a hallway agent, a free one, or the spot of the idle agent that yields
    for (const c of [...hallway].sort(better)) {
      const free = lounge.indexOf(null);
      if (free >= 0) {
        dropFromHallway(c);
        lounge[free] = c;
        move(c, 'hallway', 'lounge');
        changed = true;
        break;
      }
      const z = pickYielder(loungeIds(), c);
      if (z === null) continue;
      const zAt = lounge.indexOf(z);
      dropFromHallway(c);
      lounge[zAt] = c;
      move(c, 'hallway', 'lounge');
      hallway.push(z);
      pinned.delete(z);
      move(z, 'lounge', 'hallway');
      changed = true;
      break;
    }
    if (!changed) break;
  }

  // Close the holes nobody filled
  for (;;) {
    while (desks.length > 0 && desks[desks.length - 1] === null) desks.pop();
    const hole = desks.indexOf(null);
    if (hole < 0) break;
    desks[hole] = desks.pop() ?? null;
  }

  return {
    state: { desks: deskIds(), lounge, hallway, since, pinned: [...pinned] },
    moves,
  };
}

export function bringIn(
  prev: SeatState,
  agents: readonly SeatAgent[],
  id: string,
  now: number,
): SeatPlan | null {
  if (!prev.hallway.includes(id)) return null;
  const byId = new Map(agents.map((a) => [a.id, a]));
  if (!byId.has(id)) return null;
  const holders = [...prev.desks, ...prev.lounge.filter((x): x is string => x !== null)];
  let victim: string | null = null;
  for (const h of holders) {
    const a = byId.get(h);
    if (!a || !yieldableClass(a.cls) || prev.pinned.includes(h)) continue;
    const b = victim === null ? null : byId.get(victim)!;
    if (
      b === null ||
      a.lastActive < b.lastActive ||
      (a.lastActive === b.lastActive && RANK[a.cls] > RANK[b.cls])
    )
      victim = h;
  }
  if (victim === null) return null;
  const desks = [...prev.desks];
  const lounge = [...prev.lounge];
  const hallway = prev.hallway.filter((h) => h !== id);
  hallway.push(victim);
  const since = { ...prev.since, [id]: now, [victim]: now };
  const moves: SeatMove[] = [];
  const dAt = desks.indexOf(victim);
  if (dAt >= 0) {
    desks[dAt] = id;
    moves.push({ id, from: 'hallway', to: 'desk' }, { id: victim, from: 'desk', to: 'hallway' });
  } else {
    lounge[lounge.indexOf(victim)] = id;
    moves.push(
      { id, from: 'hallway', to: 'lounge' },
      { id: victim, from: 'lounge', to: 'hallway' },
    );
  }
  const pinned = [...prev.pinned.filter((p) => p !== victim), id];
  return { state: { desks, lounge, hallway, since, pinned }, moves };
}

/** Counts for the chip and the tests */
export function seatCounts(state: SeatState): { desks: number; lounge: number; hallway: number } {
  return {
    desks: state.desks.length,
    lounge: state.lounge.filter((x) => x !== null).length,
    hallway: state.hallway.length,
  };
}
