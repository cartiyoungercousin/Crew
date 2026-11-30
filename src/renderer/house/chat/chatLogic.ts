// The house chat panel's content (Crew House: direct chat from the house).

import type { ChatMessage } from '@shared/agent';
import { outLabel, type OutPlace } from '@shared/home/whoIsHome';
import { clip, type BoardRow, type BoardStatus } from '../board/boardRows';

export const MAX_MESSAGE_CHARS = 8000;
// How many of the latest messages the thread shows.
export const THREAD_LIMIT = 14;
export const MESSAGE_PREVIEW_CHARS = 700;
export const LIST_LINE_CHARS = 34;

export interface ChatListItem {
  id: string;
  name: string;
  color: string;
  status: BoardStatus;
  needsYou: boolean;
  line: string;
  out: OutPlace | null;
}

function upperFirst(s: string): string {
  return s === '' ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

export function statusLine(
  row: Pick<BoardRow, 'status' | 'headline'> & { out?: OutPlace | null },
  max = LIST_LINE_CHARS,
): string {
  // an agent that is out says where, unless it is waiting on the user (that line matters more
  if (row.out && row.status !== 'waiting') return outLabel(row.out);
  switch (row.status) {
    case 'waiting':
      return 'Needs your OK';
    case 'error':
      return 'Ran into a problem';
    case 'finished':
      return clip(upperFirst(row.headline), max);
    case 'working':
      return clip(upperFirst(row.headline.replace(/^working:\s*/i, '') || 'Working'), max);
    case 'idle':
      return 'Idle';
  }
}

export function chatList(rows: readonly BoardRow[]): ChatListItem[] {
  const items = rows.map<ChatListItem>((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    status: r.status,
    needsYou: r.status === 'waiting',
    line: statusLine(r),
    out: r.out,
  }));
  return [...items.filter((i) => i.needsYou), ...items.filter((i) => !i.needsYou)];
}

export function needsYouCount(rows: readonly Pick<BoardRow, 'status'>[]): number {
  return rows.filter((r) => r.status === 'waiting').length;
}

export function pickChatAgent(
  rows: readonly Pick<BoardRow, 'id' | 'status'>[],
  asked: string | null,
  current: string | null,
): string | null {
  const has = (id: string | null): id is string => id !== null && rows.some((r) => r.id === id);
  if (has(asked)) return asked;
  if (has(current)) return current;
  return rows.find((r) => r.status === 'waiting')?.id ?? rows[0]?.id ?? null;
}

export function stepChatAgent(
  items: readonly Pick<ChatListItem, 'id'>[],
  current: string | null,
  by: 1 | -1,
): string | null {
  if (items.length === 0) return null;
  const at = items.findIndex((i) => i.id === current);
  if (at < 0) return items[0]?.id ?? null;
  return items[(at + by + items.length) % items.length]?.id ?? null;
}

export interface ThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** The message was longer than the panel shows */
  clipped: boolean;
  streaming: boolean;
}

export function threadMessages(
  messages: readonly Pick<ChatMessage, 'id' | 'role' | 'text' | 'streaming'>[],
  limit = THREAD_LIMIT,
): ThreadMessage[] {
  const out: ThreadMessage[] = [];
  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const text = m.text.trim();
    if (text === '' && !m.streaming) continue;
    out.push({
      id: m.id,
      role: m.role,
      text:
        text.length > MESSAGE_PREVIEW_CHARS
          ? `${text.slice(0, MESSAGE_PREVIEW_CHARS - 1).trimEnd()}…`
          : text,
      clipped: text.length > MESSAGE_PREVIEW_CHARS,
      streaming: m.streaming === true,
    });
  }
  return out.slice(-Math.max(1, limit));
}

/** What the user typed, ready to send: trimmed and capped, or null when there is nothing to send */
export function cleanMessage(text: string): string | null {
  const t = text.trim();
  if (t === '') return null;
  return t.length > MAX_MESSAGE_CHARS ? t.slice(0, MAX_MESSAGE_CHARS) : t;
}

export interface ComposerState {
  canSend: boolean;
  /** why the box is closed ("Runs in your terminal"), or null when it is open */
  note: string | null;
}

export function composerState(agent: { external: boolean } | null): ComposerState {
  if (!agent) return { canSend: false, note: 'Pick an agent to talk to.' };
  if (agent.external)
    return {
      canSend: false,
      note: 'This session runs in your terminal, so it is read-only here.',
    };
  return { canSend: true, note: null };
}
