import type { AgentState } from '@shared/agent';
import {
  RESTART_TO_ANSWER_NOTE,
  type DiscoveryFolder,
  type ExternalDiscoverySummary,
} from '@shared/external';
import { comparablePath } from '@shared/paths';
import { folderName, roomOfAgent, type Room } from '@shared/rooms';

export interface AttachCard {
  kind: 'card';
  folder: string;
  title: string;
  /** "Checkout rewrite, Fix tests and 1 more" */
  names: string;
  body: string;
  /** The hooks still need installing for prompts to be answerable here (shown as a second step) */
  needsHooks: boolean;
}

export interface AttachHint {
  kind: 'hint';
  text: string;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function namesLine(names: readonly string[], count: number): string {
  const shown = names.slice(0, 3);
  const more = count - shown.length;
  if (shown.length === 0) return '';
  const head =
    shown.length === 1
      ? (shown[0] as string)
      : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1] as string}`;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : head;
}

export function folderEntryFor(
  summary: ExternalDiscoverySummary,
  room: Pick<Room, 'folder'> | null,
): DiscoveryFolder | undefined {
  if (!room) return undefined;
  const key = comparablePath(room.folder);
  return summary.folders.find((f) => comparablePath(f.folder) === key);
}

export function attachCard(
  summary: ExternalDiscoverySummary,
  room: Pick<Room, 'folder'> | null,
  dismissedFolders: readonly string[],
): AttachCard | null {
  if (summary.mode !== 'ask' || !room) return null;
  const entry = folderEntryFor(summary, room);
  if (!entry) return null;
  const fresh = entry.count - entry.hooked; // sessions that are not characters yet
  if (fresh <= 0) return null;
  const key = comparablePath(room.folder);
  if (dismissedFolders.some((d) => comparablePath(d) === key)) return null;
  const name = folderName(room.folder);
  return {
    kind: 'card',
    folder: room.folder,
    title: `${fresh} Claude Code ${plural(fresh, 'session', 'sessions')} found in ${name}`,
    names: namesLine(entry.names, entry.count),
    body: summary.hooksInstalled
      ? 'Crew can show them from their transcripts (read-only). It never sends them anything.'
      : 'Crew can show them from their transcripts (read-only). To also answer their prompts from Crew, you can add Crew’s hooks next; you see the exact change first.',
    needsHooks: !summary.hooksInstalled,
  };
}

export function transcriptOnlyIn(
  agents: readonly AgentState[],
  rooms: readonly Pick<Room, 'id' | 'folder'>[],
  roomId: string | null,
): AgentState[] {
  return agents.filter(
    (a) =>
      a.config.external?.seen === 'transcript' &&
      (a.config.external.engine ?? 'claude-cli') === 'claude-cli' &&
      roomOfAgent(a, rooms) === roomId,
  );
}

// the quiet line for a room whose sessions are shown from transcripts while the hooks are not
// installed
export function attachHint(
  summary: ExternalDiscoverySummary,
  seenOnly: readonly AgentState[],
): AttachHint | null {
  if (summary.mode !== 'on' || summary.hooksInstalled || seenOnly.length === 0) return null;
  const n = seenOnly.length;
  return {
    kind: 'hint',
    text: `${n} ${plural(n, 'session is', 'sessions are')} shown from ${plural(n, 'its transcript', 'their transcripts')} only. ${RESTART_TO_ANSWER_NOTE} after setting up Crew’s hooks.`,
  };
}
