// Who gets which character.

export interface PoolCharacter {
  id: string;
  source: 'bundled' | 'user';
  inRandomPool?: boolean;
  /** The picker group, when known: it decides "no two anime characters in a row" */
  group?: 'anime' | 'people' | 'animals' | 'buddies' | 'own';
}

export const DEFAULT_CAST_ORDER: readonly string[] = [
  'fumiriya',
  'pug',
  'maya',
  'theo',
  'cat',
  'priya',
  'gus',
  'dog',
  'mei',
  'jonah',
];

export interface AssignInput {
  agents: readonly { id: string; characterId: string | null | undefined }[];
  roster: readonly PoolCharacter[];
  excluded: readonly string[];
  favorites: readonly string[];
  // User drop-ins the user has picked or imported.
  accepted: readonly string[];
  /** Characters that are out of the pool by default which the user opted in */
  included?: readonly string[];
  reserved?: readonly string[];
  reshuffle?: boolean;
  castOrder?: readonly string[];
  random?: () => number;
}

export function drawPool(
  roster: readonly PoolCharacter[],
  excluded: readonly string[],
  accepted: readonly string[],
  included: readonly string[] = [],
): string[] {
  return roster
    .filter(
      (c) =>
        !excluded.includes(c.id) &&
        (c.source === 'bundled' || accepted.includes(c.id)) &&
        (c.inRandomPool !== false || included.includes(c.id)),
    )
    .map((c) => c.id);
}

/** the assignments to make: agent id -> character id, only for agents that need one */
export function assignCharacters(input: AssignInput): Map<string, string> {
  const random = input.random ?? Math.random;
  const known = new Set(input.roster.map((c) => c.id));
  const pool = drawPool(input.roster, input.excluded, input.accepted, input.included);
  const out = new Map<string, string>();
  if (pool.length === 0) return out;

  const groupOf = new Map(input.roster.map((c) => [c.id, c.group]));
  const isAnime = (id: string): boolean => groupOf.get(id) === 'anime';

  const used = new Map<string, number>();
  for (const id of input.reserved ?? []) used.set(id, (used.get(id) ?? 0) + 1);
  const kept = new Set<string>();
  for (const agent of input.agents) {
    const keep = !input.reshuffle && agent.characterId && known.has(agent.characterId);
    if (keep) {
      kept.add(agent.id);
      used.set(agent.characterId!, (used.get(agent.characterId!) ?? 0) + 1);
    }
  }

  const favorites = input.favorites.filter((id) => pool.includes(id));
  const order = (input.castOrder ?? DEFAULT_CAST_ORDER).filter((id) => pool.includes(id));
  // Desk order: the one before an agent decides whether an anime character may stand next to it.
  let lastAnime = false;
  for (const agent of input.agents) {
    if (kept.has(agent.id)) {
      lastAnime = isAnime(agent.characterId!);
      continue;
    }
    const free = pool.filter((id) => !used.has(id));
    const leastUsed = (ids: readonly string[]): string[] => {
      const least = Math.min(...ids.map((id) => used.get(id) ?? 0));
      return ids.filter((id) => (used.get(id) ?? 0) === least);
    };
    let choice: string;
    const favoriteFree = favorites.find((id) => !used.has(id));
    const curated = order.find((id) => !used.has(id) && !(lastAnime && isAnime(id)));
    if (favoriteFree) {
      choice = favoriteFree; // the user's own taste is never reordered
    } else if (curated) {
      choice = curated;
    } else {
      const elsewhere = pool.filter((id) => !isAnime(id));
      const tiers: string[][] = lastAnime
        ? [free.filter((id) => !isAnime(id)), leastUsed(elsewhere), free, leastUsed(pool)]
        : [free, leastUsed(pool)];
      const from = tiers.find((t) => t.length > 0) ?? pool;
      choice = from[Math.floor(random() * from.length)] ?? from[0]!;
    }
    used.set(choice, (used.get(choice) ?? 0) + 1);
    out.set(agent.id, choice);
    lastAnime = isAnime(choice);
  }
  return out;
}

// A different character for a reroll: unused first, never the current one when any other exists.
export function rerollCharacter(
  currentId: string | null | undefined,
  othersInUse: readonly string[],
  roster: readonly PoolCharacter[],
  excluded: readonly string[],
  accepted: readonly string[],
  included: readonly string[] = [],
  random: () => number = Math.random,
): string | null {
  const pool = drawPool(roster, excluded, accepted, included);
  if (pool.length === 0) return null;
  const notCurrent = pool.filter((id) => id !== currentId);
  const base = notCurrent.length > 0 ? notCurrent : pool;
  const free = base.filter((id) => !othersInUse.includes(id));
  const from = free.length > 0 ? free : base;
  return from[Math.floor(random() * from.length)] ?? from[0] ?? null;
}

export function togglePool(
  character: PoolCharacter,
  inPool: boolean,
  excluded: readonly string[],
  included: readonly string[],
): { excluded: string[]; included: string[] } {
  const without = (list: readonly string[]) => list.filter((id) => id !== character.id);
  const withId = (list: readonly string[]) => [...without(list), character.id];
  const defaultIn = character.inRandomPool !== false;
  if (inPool) {
    // Turn off.
    return defaultIn
      ? { excluded: withId(excluded), included: without(included) }
      : { excluded: without(excluded), included: without(included) };
  }
  // Turn on.
  return defaultIn
    ? { excluded: without(excluded), included: without(included) }
    : { excluded: without(excluded), included: withId(included) };
}

export function stableSessionPicks(
  sessions: readonly { id: string; sessionId: string; characterId: string | null | undefined }[],
  pool: readonly string[],
  known: ReadonlySet<string>,
  used: ReadonlyMap<string, number>,
): { picks: Map<string, string>; worn: string[] } {
  const taken = new Map(used);
  const take = (id: string) => taken.set(id, (taken.get(id) ?? 0) + 1);
  const picks = new Map<string, string>();
  const worn: string[] = [];
  for (const s of [...sessions].sort((a, b) => a.sessionId.localeCompare(b.sessionId))) {
    if (s.characterId && known.has(s.characterId)) {
      take(s.characterId);
      worn.push(s.characterId);
      continue;
    }
    const pick = stableCharacterFor(s.sessionId, pool, taken);
    if (pick === null) continue;
    take(pick);
    picks.set(s.id, pick);
    worn.push(pick);
  }
  return { picks, worn };
}

export function stableHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function stableCharacterFor(
  sessionId: string,
  pool: readonly string[],
  used: ReadonlyMap<string, number>,
): string | null {
  if (pool.length === 0) return null;
  const ordered = [...pool].sort(
    (a, b) =>
      stableHash(`${sessionId}:${a}`) - stableHash(`${sessionId}:${b}`) || a.localeCompare(b),
  );
  const free = ordered.find((id) => !used.has(id));
  if (free) return free;
  const least = Math.min(...ordered.map((id) => used.get(id) ?? 0));
  return ordered.find((id) => (used.get(id) ?? 0) === least) ?? ordered[0] ?? null;
}
