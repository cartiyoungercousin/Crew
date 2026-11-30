import { CAST_VERSION, LEGACY_VROID_SAMPLES, type CharacterSource } from '@shared/character';
import { assignCharacters, drawPool, type PoolCharacter } from './assign';

export interface CastAgent {
  id: string;
  characterId: string | null | undefined;
  source: CharacterSource | null | undefined;
}

export function effectiveSource(agent: CastAgent): CharacterSource {
  if (agent.source === 'random' || agent.source === 'owner') return agent.source;
  return agent.characterId &&
    (LEGACY_VROID_SAMPLES as readonly string[]).includes(agent.characterId)
    ? 'random'
    : 'owner';
}

// Is this character left out of the random draw by default (and not opted back in by the user)?
export function outOfDefaultPool(
  character: PoolCharacter | undefined,
  included: readonly string[],
): boolean {
  return !!character && character.inRandomPool === false && !included.includes(character.id);
}

export function inOlderSet(characterId: string | null | undefined): boolean {
  return !!characterId && (LEGACY_VROID_SAMPLES as readonly string[]).includes(characterId);
}

// The agents that would be offered a new look, in desk order.
export function castRefreshCandidates(input: {
  agents: readonly CastAgent[];
  roster: readonly PoolCharacter[];
  included: readonly string[];
}): string[] {
  const byId = new Map(input.roster.map((c) => [c.id, c]));
  return input.agents
    .filter(
      (a) =>
        inOlderSet(a.characterId) &&
        outOfDefaultPool(byId.get(a.characterId!), input.included) &&
        effectiveSource(a) === 'random',
    )
    .map((a) => a.id);
}

export function planCastRefresh(input: {
  agents: readonly CastAgent[];
  roster: readonly PoolCharacter[];
  excluded: readonly string[];
  favorites: readonly string[];
  accepted: readonly string[];
  included: readonly string[];
  reserved: readonly string[];
  random?: () => number;
}): Map<string, string> {
  const candidates = new Set(castRefreshCandidates(input));
  if (candidates.size === 0) return new Map();
  return assignCharacters({
    agents: input.agents.map((a) => ({
      id: a.id,
      characterId: candidates.has(a.id) ? null : a.characterId,
    })),
    roster: input.roster,
    excluded: input.excluded,
    favorites: input.favorites,
    accepted: input.accepted,
    included: input.included,
    reserved: input.reserved,
    ...(input.random ? { random: input.random } : {}),
  });
}

// The characters the version-3 cast update added: the card names the ones the roster actually has.
export const NEW_FACES: readonly string[] = ['jonah', 'priya', 'gus', 'mei', 'dog'];

export function answeredCastVersion(settings: { refreshed: boolean; version: number }): number {
  return settings.version > 0 ? settings.version : settings.refreshed ? 2 : 0;
}

export function repeatCandidates(input: {
  agents: readonly CastAgent[];
  roster: readonly PoolCharacter[];
  reserved?: readonly string[];
}): string[] {
  const known = new Set(input.roster.map((c) => c.id));
  const reserved = input.reserved ?? [];
  const byCharacter = new Map<string, CastAgent[]>();
  for (const a of input.agents) {
    if (!a.characterId || !known.has(a.characterId)) continue;
    const group = byCharacter.get(a.characterId) ?? [];
    group.push(a);
    byCharacter.set(a.characterId, group);
  }
  const movable = new Set<string>();
  for (const [characterId, group] of byCharacter) {
    const worn = reserved.includes(characterId); // the avatar already has this face
    if (group.length < 2 && !worn) continue;
    const keeper = worn ? null : (group.find((a) => effectiveSource(a) === 'owner') ?? group[0]);
    for (const a of group) if (a !== keeper && effectiveSource(a) === 'random') movable.add(a.id);
  }
  return input.agents.filter((a) => movable.has(a.id)).map((a) => a.id);
}

export function planShuffleRepeats(input: {
  agents: readonly CastAgent[];
  roster: readonly PoolCharacter[];
  excluded: readonly string[];
  favorites: readonly string[];
  accepted: readonly string[];
  included: readonly string[];
  reserved: readonly string[];
  random?: () => number;
}): Map<string, string> {
  const candidates = repeatCandidates(input);
  if (candidates.length === 0) return new Map();
  const taken = new Set<string>(input.reserved);
  for (const a of input.agents) if (a.characterId) taken.add(a.characterId);
  const free = drawPool(input.roster, input.excluded, input.accepted, input.included).filter(
    (id) => !taken.has(id),
  ).length;
  const moving = new Set(candidates.slice(0, free));
  if (moving.size === 0) return new Map();
  const picks = assignCharacters({
    agents: input.agents.map((a) => ({
      id: a.id,
      characterId: moving.has(a.id) ? null : a.characterId,
    })),
    roster: input.roster,
    excluded: input.excluded,
    favorites: input.favorites,
    accepted: input.accepted,
    included: input.included,
    reserved: input.reserved,
    ...(input.random ? { random: input.random } : {}),
  });
  // only moves onto a face nobody has (a pick next to an anime character may have had to be a
  // repeat
  const out = new Map<string, string>();
  for (const [id, characterId] of picks) {
    if (moving.has(id) && !taken.has(characterId)) {
      taken.add(characterId);
      out.set(id, characterId);
    }
  }
  return out;
}

export type CastCard =
  | { kind: 'older'; agentIds: string[] }
  | { kind: 'newFaces'; agentIds: string[]; joined: string[] };

export function castCard(input: {
  answered: number;
  agents: readonly CastAgent[];
  roster: readonly PoolCharacter[];
  excluded: readonly string[];
  favorites: readonly string[];
  accepted: readonly string[];
  included: readonly string[];
  reserved: readonly string[];
}): CastCard | null {
  if (input.answered >= CAST_VERSION || input.agents.length === 0) return null;
  if (input.answered < 2) {
    const older = castRefreshCandidates(input);
    if (older.length > 0) return { kind: 'older', agentIds: older };
  }
  const pool = new Set(drawPool(input.roster, input.excluded, input.accepted, input.included));
  const joined = NEW_FACES.filter((id) => pool.has(id));
  if (joined.length === 0) return null;
  const shuffle = [...planShuffleRepeats(input).keys()];
  if (input.answered === 2 || shuffle.length > 0) {
    return { kind: 'newFaces', agentIds: shuffle, joined };
  }
  return null;
}
