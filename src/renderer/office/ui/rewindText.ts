// Words for the Rewind dialog: the restore point list, the preview in plain sentences and the
// result.

import type { ChatMessage } from '@shared/agent';
import type { RewindPreview, SnapshotInfo } from '@shared/git';

export const SAFETY_LINE = 'A safety copy is saved first, so you can undo the rewind.';
export const REWIND_HELP =
  'Rewind puts your project folder back the way it was just before that message. Files in .gitignore and big generated folders such as node_modules are left alone.';

export const MAX_LISTED = 200;
export const MESSAGE_CHARS = 72;

export interface RestorePoint {
  turnId: string;
  createdAt: number;
  fileCount: number;
  warning: string | null;
  title: string;
  /** The safety copy a rewind took first (rewinding to it undoes that rewind) */
  safety: boolean;
}

export const isSafetyTurn = (turnId: string): boolean => turnId.startsWith('pre-rewind-');

/** The first line of the user's message for a turn, cut at a word boundary */
export function shortMessage(text: string, max: number = MESSAGE_CHARS): string {
  const line = (text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '').replace(/\s+/g, ' ').trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** What to call a restore point: the message that started the turn, or a stand-in when there is none */
export function pointTitle(
  turnId: string,
  messages: readonly Pick<ChatMessage, 'id' | 'text'>[],
): string {
  if (isSafetyTurn(turnId)) return 'Safety copy from before a rewind';
  const text = messages.find((m) => m.id === `${turnId}:user`)?.text ?? '';
  const short = shortMessage(text);
  return short !== '' ? short : 'A turn without a message';
}

/** Only the points a rewind can use, newest first, each with its title */
export function restorePoints(
  snapshots: readonly SnapshotInfo[],
  messages: readonly Pick<ChatMessage, 'id' | 'text'>[],
): RestorePoint[] {
  return snapshots
    .filter((s) => s.restorable)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((s) => ({
      turnId: s.turnId,
      createdAt: s.createdAt,
      fileCount: s.fileCount,
      warning: s.warning,
      title: pointTitle(s.turnId, messages),
      safety: isSafetyTurn(s.turnId),
    }));
}

export const fileCountText = (n: number): string => `${n} file${n === 1 ? '' : 's'}`;

/** Why the Rewind button in the agent's settings is off, or null when it can be used */
export function rewindBlockedReason(agent: {
  busy: boolean;
  adapter: string;
  restorable: number;
}): string | null {
  if (agent.adapter === 'external') return 'Terminal sessions cannot be rewound from here.';
  if (agent.busy) return 'Stop the current turn first.';
  if (agent.restorable === 0) return 'No restore points yet. One is saved before each message.';
  return null;
}

export type PreviewKind = 'changed' | 'added' | 'removed';

export interface PreviewGroup {
  kind: PreviewKind;
  heading: string;
  count: number;
  names: string[];
  /** how many more there are than `names` */
  more: number;
}

const HEADING: Record<PreviewKind, string> = {
  changed: 'These files get their old content back',
  added: 'These files get deleted (created since)',
  removed: 'These files come back',
};

export function previewGroups(preview: RewindPreview): PreviewGroup[] {
  const order: PreviewKind[] = ['changed', 'added', 'removed'];
  return order
    .filter((kind) => preview[kind].length > 0)
    .map((kind) => {
      const all = preview[kind];
      return {
        kind,
        heading: HEADING[kind],
        count: all.length,
        names: all.slice(0, MAX_LISTED),
        more: Math.max(0, all.length - MAX_LISTED),
      };
    });
}

export const previewIsEmpty = (preview: RewindPreview): boolean =>
  preview.changed.length + preview.added.length + preview.removed.length === 0;

export function previewSummary(preview: RewindPreview): string {
  const total = preview.changed.length + preview.added.length + preview.removed.length;
  return total === 0
    ? 'Nothing would change: the folder already matches this point.'
    : `${fileCountText(total)} would change.`;
}

export function resultSummary(result: RewindPreview): string {
  const parts: string[] = [];
  if (result.changed.length > 0) parts.push(`${fileCountText(result.changed.length)} restored`);
  if (result.removed.length > 0) parts.push(`${fileCountText(result.removed.length)} brought back`);
  if (result.added.length > 0) parts.push(`${fileCountText(result.added.length)} deleted`);
  return parts.length === 0 ? 'Nothing needed to change.' : `${parts.join(', ')}.`;
}
