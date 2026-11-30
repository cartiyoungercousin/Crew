export type HandoffKind = 'owner' | 'file' | 'workflow';

export type HandoffStatus =
  'carrying' | 'queued' | 'started' | 'delivered' | 'cancelled' | 'failed';

export const TERMINAL_HANDOFF_STATUSES: readonly HandoffStatus[] = [
  'started',
  'delivered',
  'cancelled',
  'failed',
];

export interface Handoff {
  id: string;
  kind: HandoffKind;
  from: string;
  to: string;
  title: string;
  color: string;
  status: HandoffStatus;
  createdAt: number;
  toTray: boolean;
  error?: string;
  chute?: { roomName: string };
}

export interface StartHandoffInput {
  fromAgentId: string;
  toAgentId: string;
  // The message / result being handed over (may be empty when a file is attached).
  content: string;
  title?: string;
  // The user's own words to add.
  note?: string;
  filePath?: string;
}

export type StartHandoffResult = { ok: true; handoff: Handoff } | { ok: false; error: string };

export const MAX_HANDOFF_TITLE = 60;
export const MAX_HANDOFF_CONTENT = 40_000;
export const MAX_HANDOFF_NOTE = 2_000;
export const MAX_HANDOFF_FILE_BYTES = 25 * 1024 * 1024;
export const HANDOFF_ARRIVAL_FALLBACK_MS = 20_000;

export function defaultHandoffTitle(content: string, fileName?: string): string {
  const first =
    content
      .split(/\r?\n/)
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .find((line) => line !== '') ?? '';
  return clipTitle(first || fileName || 'Handoff');
}

export function clipTitle(text: string, max = MAX_HANDOFF_TITLE): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? line.slice(0, max - 1).trimEnd() + '…' : line;
}

export function composeHandoffMessage(parts: {
  senderName: string;
  senderRole: string;
  content: string;
  note?: string;
  attachment?: string;
}): string {
  const note = parts.note?.trim();
  const body = [parts.content.trim()];
  if (parts.attachment) {
    body.push(`Attached file (in your workspace): ${parts.attachment}`);
  }
  return [
    `Handoff from ${parts.senderName} (${parts.senderRole}):`,
    '',
    body.filter((b) => b !== '').join('\n\n'),
    ...(note ? ['', `Note from the owner: ${note}`] : []),
  ]
    .join('\n')
    .trim();
}
