// Words and ordering for the "two agents are editing the same file" cards

import type { Collision, CollisionChoice } from '@shared/collisions';

export function fileName(path: string): string {
  const parts = path.split(/[\\/]+/).filter((p) => p !== '');
  return parts.at(-1) ?? path;
}

export const collisionTitle = (file: string): string => `Two agents are editing ${fileName(file)}`;

// A path shortened from the left ("…/src/app/index.ts") so the file name and its nearest folders
// stay visible.
export function shortPath(path: string, segments = 3): string {
  const slashed = path.replace(/\\/g, '/');
  const parts = slashed.split('/').filter((p) => p !== '');
  if (parts.length <= segments) return slashed;
  return `…/${parts.slice(-segments).join('/')}`;
}

export function orderCollisions(collisions: readonly Collision[]): Collision[] {
  return [...collisions].sort((a, b) => b.lastTs - a.lastTs);
}

// The collisions in `next` whose id was not in `previous` (a collision is reported once per file
// and pair).
export function newCollisions(
  previous: ReadonlySet<string>,
  next: readonly Collision[],
): Collision[] {
  return next.filter((c) => !previous.has(c.id));
}

export const collisionIds = (collisions: readonly Collision[]): Set<string> =>
  new Set(collisions.map((c) => c.id));

// "Stop Scout’s current turn?"
export const confirmPause = (name: string): string => `Stop ${name}’s current turn?`;

export const PAUSE_TIP =
  'Stops what this agent is doing right now, like the Stop button. It does not start anything.';
export const HAND_TIP =
  'Only makes a note that this agent owns the file. Nobody is told and nothing changes.';
export const DISMISS_TIP = 'Hide this warning. It stays quiet while they keep editing the file.';

// How long the "X owns the file" note stays up.
export const CHOICE_NOTE_MS = 60_000;

export interface ChoiceNote {
  key: string;
  ts: number;
  text: string;
}

export function latestChoiceNote(
  choices: readonly CollisionChoice[],
  nameOf: (agentId: string) => string | undefined,
  now: number,
  maxAgeMs: number = CHOICE_NOTE_MS,
): ChoiceNote | null {
  let newest: CollisionChoice | null = null;
  for (const choice of choices) {
    if (!newest || choice.ts >= newest.ts) newest = choice;
  }
  if (!newest || now - newest.ts >= maxAgeMs || newest.ts > now + maxAgeMs) return null;
  const name = nameOf(newest.agentId) ?? 'An agent';
  return {
    key: `${newest.collisionId}@${newest.ts}`,
    ts: newest.ts,
    text: `${name} owns ${fileName(newest.file)}`,
  };
}

/** Who wrote first and who second, as ids */
export const firstAndSecond = (c: Collision): { first: string; second: string } => ({
  first: c.agents[0],
  second: c.agents[1],
});

export interface CollisionGroup {
  id: string;
  collisions: Collision[];
  // [wrote first, wrote second] on the newest file (used for the labels of a single file).
  agents: [string, string];
  lastTs: number;
}

const pairKey = (c: Collision): string => [...c.agents].sort().join('|');

export function groupCollisions(collisions: readonly Collision[]): CollisionGroup[] {
  const groups = new Map<string, CollisionGroup>();
  for (const c of orderCollisions(collisions)) {
    const key = pairKey(c);
    const hit = groups.get(key);
    if (hit) hit.collisions.push(c);
    else groups.set(key, { id: key, collisions: [c], agents: c.agents, lastTs: c.lastTs });
  }
  return [...groups.values()];
}

// "Two agents are editing app.ts", or "Scout and Mika are editing 3 files" when the pair has
// several
export function collisionGroupTitle(
  group: CollisionGroup,
  nameOf: (agentId: string) => string | undefined,
): string {
  const [first] = group.collisions;
  if (!first) return '';
  if (group.collisions.length === 1) return collisionTitle(first.file);
  const [a, b] = [...group.agents].sort();
  return `${nameOf(a!) ?? 'An agent'} and ${nameOf(b!) ?? 'an agent'} are editing ${group.collisions.length} files`;
}

/** "Give all to Scout" for a pair with several files, "Give to Scout" for one */
export const giveLabel = (count: number, name: string): string =>
  count > 1 ? `Give all to ${name}` : `Give to ${name}`;

export const HAND_ALL_TIP =
  'Only makes a note that this agent owns these files. Nobody is told and nothing changes.';
export const DISMISS_ALL_TIP =
  'Hide these warnings. They stay quiet while they keep editing the files.';
