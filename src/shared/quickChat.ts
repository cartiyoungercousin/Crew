// The quick-chat bar (a global hotkey opens a small bar anywhere on the desktop)

import { isExternalAgent, type AgentState } from './agent';
import type { Room } from './rooms';

// An agent as the bar lists it.
export interface QuickAgent {
  id: string;
  name: string;
  role: string;
  roomName: string;
  busy: boolean;
  needsYou: boolean;
  lastActive: number;
  color: string;
  characterId: string | null;
}

export const SCRATCH_ROW_ID = 'scratch:new';

export type QuickRow = { kind: 'agent'; agent: QuickAgent } | { kind: 'scratch' };

export const rowId = (row: QuickRow): string =>
  row.kind === 'scratch' ? SCRATCH_ROW_ID : row.agent.id;

export function quickAgents(agents: readonly AgentState[], rooms: readonly Room[]): QuickAgent[] {
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  return agents
    .filter((a) => !isExternalAgent(a))
    .map((a) => ({
      id: a.config.id,
      name: a.config.name,
      role: a.config.role,
      roomName: (a.config.roomId ? roomName.get(a.config.roomId) : undefined) ?? '',
      busy: a.busy,
      needsYou: a.pendingApprovals.length > 0 || a.visual === 'needs_approval',
      lastActive: a.messages?.at(-1)?.ts ?? 0,
      color: a.config.color,
      characterId: a.config.characterId ?? null,
    }));
}

export interface QuickInput {
  query: string | null;
  message: string;
}

export function parseQuickInput(text: string): QuickInput {
  if (!text.startsWith('@')) return { query: null, message: text.trim() };
  const rest = text.slice(1);
  const space = rest.search(/\s/);
  if (space === -1) return { query: rest, message: '' };
  return { query: rest.slice(0, space), message: rest.slice(space).trim() };
}

export function searchChanged(before: string, after: string): boolean {
  return parseQuickInput(before).query !== parseQuickInput(after).query;
}

export function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase().replace(/\s+/g, '');
  const t = text.toLowerCase();
  if (q === '') return 1;
  if (t === q) return 100;
  if (t.startsWith(q)) return 90 - Math.min(20, t.length - q.length);
  const words = t.split(/[^a-z0-9]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(q))) return 70;
  if (t.includes(q)) return 55;
  // letters in order, rewarding runs of neighbours and word starts
  let at = 0;
  let run = 0;
  let bonus = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, at);
    if (found === -1) return 0;
    run = found === at ? run + 1 : 0;
    bonus += run;
    if (found === 0 || /[^a-z0-9]/.test(t[found - 1] ?? '')) bonus += 2;
    at = found + 1;
  }
  return 20 + Math.min(25, bonus);
}

const SCRATCH_WORDS = 'new scratch chat just ask quick question';

// the best of a row's name, role and room (the name counts most). 0 = the row does not match.
export function scoreRow(row: QuickRow, query: string): number {
  if (query.trim() === '') return 1;
  if (row.kind === 'scratch') return fuzzyScore(query, SCRATCH_WORDS) > 0 ? 30 : 0;
  const { name, role, roomName } = row.agent;
  return Math.max(
    fuzzyScore(query, name) * 3,
    fuzzyScore(query, role),
    fuzzyScore(query, roomName),
  );
}

export function rankRows(
  agents: readonly QuickAgent[],
  query: string | null,
  recent: readonly string[] = [],
): QuickRow[] {
  const mru = new Map(recent.map((id, i) => [id, i]));
  // smaller sorts first: the bar's own history by position, then everyone else by how recently they
  // spoke
  const recency = (a: QuickAgent): number => {
    const i = mru.get(a.id);
    return i === undefined ? 1000 + (1 - a.lastActive / 1e13) : i;
  };
  const rows: QuickRow[] = agents.map((agent) => ({ kind: 'agent', agent }));
  rows.push({ kind: 'scratch' });
  const q = query ?? '';
  const scored = rows.map((row) => ({ row, score: scoreRow(row, q) })).filter((s) => s.score > 0);
  scored.sort((a, b) => {
    // the scratch row is always after the agents unless it is the better match
    if (a.row.kind === 'scratch' || b.row.kind === 'scratch') {
      if (q.trim() === '') return a.row.kind === 'scratch' ? 1 : -1;
      if (a.score !== b.score) return b.score - a.score;
      return a.row.kind === 'scratch' ? 1 : -1;
    }
    if (a.score !== b.score) return b.score - a.score;
    const r = recency(a.row.agent) - recency(b.row.agent);
    return r !== 0 ? r : a.row.agent.name.localeCompare(b.row.agent.name);
  });
  return scored.map((s) => s.row);
}

export function cycleIndex(count: number, index: number, backwards = false): number {
  if (count <= 0) return 0;
  return (index + (backwards ? -1 : 1) + count) % count;
}

export function keepSelection(rows: readonly QuickRow[], previousId: string | null): number {
  if (previousId === null) return 0;
  const i = rows.findIndex((r) => rowId(r) === previousId);
  return i === -1 ? 0 : i;
}

export type QuickSubmit =
  | { kind: 'send'; row: QuickRow; message: string }
  | { kind: 'pick'; row: QuickRow }
  | { kind: 'none' };

/** What Enter does with this text and this highlighted row */
export function resolveSubmit(
  text: string,
  rows: readonly QuickRow[],
  selected: number,
): QuickSubmit {
  const row = rows[selected] ?? rows[0];
  if (!row) return { kind: 'none' };
  const input = parseQuickInput(text);
  if (input.message === '') return input.query !== null ? { kind: 'pick', row } : { kind: 'none' };
  return { kind: 'send', row, message: input.message };
}

/** the most recent targets, newest first, no repeats, at most `limit` */
export function pushRecent(recent: readonly string[], id: string, limit = 12): string[] {
  return [id, ...recent.filter((r) => r !== id)].slice(0, limit);
}

export const QUICK_WIDTH = 640;
export const QUICK_INPUT_HEIGHT = 62;
export const QUICK_ROW_HEIGHT = 44;
export const QUICK_FOOTER_HEIGHT = 36;
export const QUICK_BORDER = 2;
export const QUICK_MAX_ROWS = 6;
export const QUICK_REPLY_WIDTH = 380;
export const QUICK_REPLY_HEIGHT = 176;

export function quickBarHeight(rows: number): number {
  const shown = Math.max(0, Math.min(QUICK_MAX_ROWS, Math.round(rows)));
  return (
    QUICK_BORDER +
    QUICK_INPUT_HEIGHT +
    (shown > 0 ? shown * QUICK_ROW_HEIGHT + 8 : 0) +
    QUICK_FOOTER_HEIGHT
  );
}

export interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function placeQuickBar(
  area: WorkArea,
  height: number,
): { x: number; y: number; width: number; height: number } {
  const width = Math.min(QUICK_WIDTH, area.width - 16);
  const x = area.x + Math.round((area.width - width) / 2);
  const y = Math.min(
    area.y + Math.round(area.height * 0.2),
    area.y + Math.max(8, area.height - height - 16),
  );
  return { x, y: Math.max(area.y + 8, y), width, height };
}

export function placeReplyPanel(area: WorkArea): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const width = Math.min(QUICK_REPLY_WIDTH, area.width - 16);
  return {
    x: area.x + area.width - width - 16,
    y: area.y + area.height - QUICK_REPLY_HEIGHT - 16,
    width,
    height: QUICK_REPLY_HEIGHT,
  };
}

export type QuickReplyKind = 'reply' | 'needs_you' | 'error';

export interface QuickReply {
  agentId: string;
  agentName: string;
  kind: QuickReplyKind;
  text: string;
  ts: number;
}

export const REPLY_PREVIEW_MAX = 240;

/** A reply as a short plain preview */
export function replyPreview(text: string, max = REPLY_PREVIEW_MAX): string {
  const plain = text
    .replace(/```[a-z0-9]*\n?/gi, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, '')}…`;
}
