// The rules of a deliverable request, all pure

import type { DeliverableItem } from '../deliverables/types';
import {
  MAX_DUE_AHEAD_MS,
  MAX_FILE_NAME,
  REQUEST_INFO,
  type DeliverableRequest,
  type RequestStatus,
  type RequestType,
} from './types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// eslint-disable-next-line no-control-regex
const BAD_NAME_CHARS = /[<>:"|?*\\/]|[\u0000-\u001f]/g;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

export function cleanFileName(raw: string, type: RequestType): string | null {
  const typed = raw.trim();
  if (typed === '') return '';
  const base = typed.slice(Math.max(typed.lastIndexOf('/'), typed.lastIndexOf('\\')) + 1);
  const name = base
    .replace(BAD_NAME_CHARS, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (name === '' || name.startsWith('.') || /^\.+$/.test(name) || RESERVED.test(name)) return null;
  const dot = name.lastIndexOf('.');
  const hasExt = dot > 0 && dot < name.length - 1;
  const ext = REQUEST_INFO[type].defaultExt;
  const full = hasExt || ext === '' ? name : `${name}.${ext}`;
  return full.length > MAX_FILE_NAME ? null : full;
}

// A name to show as the field's hint: the first words of what it should cover, plus the type's
// extension.
export function suggestFileName(what: string, type: RequestType): string {
  const words = what
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .slice(0, 4);
  const stem = words.length > 0 ? words.join('-') : 'request';
  const ext = REQUEST_INFO[type].defaultExt;
  return `${stem.slice(0, 40)}${ext === '' ? '' : `.${ext}`}`;
}

function two(n: number): string {
  return String(n).padStart(2, '0');
}

export function timeWords(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m === 0 ? '' : `:${two(m)}`} ${h < 12 ? 'am' : 'pm'}`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dayDiff(ms: number, now: number): number {
  const a = new Date(startOfDay(ms));
  const b = new Date(startOfDay(now));
  return Math.round(
    (Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) -
      Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) /
      (24 * HOUR),
  );
}

export function dayWords(ms: number, now: number): string {
  const diff = dayDiff(ms, now);
  const d = new Date(ms);
  let day: string;
  if (diff === 0) day = 'today';
  else if (diff === 1) day = 'tomorrow';
  else if (diff === -1) day = 'yesterday';
  else if (diff > 1 && diff < 7) day = DAYS[d.getDay()] ?? '';
  else
    day = `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`}`;
  return `${day}, ${timeWords(ms)}`;
}

export function dueLine(dueAt: number, now: number): { text: string; overdue: boolean } {
  if (dueAt > now) return { text: `Due ${dayWords(dueAt, now)}`, overdue: false };
  return { text: `Was due ${dayWords(dueAt, now)}`, overdue: true };
}

export interface DuePreset {
  id: 'today' | 'tomorrow' | 'two-days';
  label: string;
  at: number;
}

function fivePm(now: number, days: number): number {
  const d = new Date(startOfDay(now));
  d.setDate(d.getDate() + days);
  d.setHours(17, 0, 0, 0);
  return d.getTime();
}

export function duePresets(now: number): DuePreset[] {
  const today = fivePm(now, 0);
  return [
    ...(today - now > 15 * MINUTE
      ? [{ id: 'today' as const, label: 'Today 5 pm', at: today }]
      : []),
    { id: 'tomorrow', label: 'Tomorrow', at: fivePm(now, 1) },
    { id: 'two-days', label: 'In 2 days', at: fivePm(now, 2) },
  ];
}

// The value of an <input type="datetime-local"> for a time ("2026-12-02T17:00"), in local time.
export function toInputValue(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function fromInputValue(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [, y, mo, da, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  const d = new Date(y, mo - 1, da, h, mi, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/** Is a due time acceptable? */
export function dueProblem(dueAt: number, now: number): string | null {
  if (!Number.isFinite(dueAt)) return 'That date is not valid.';
  if (dueAt - now > MAX_DUE_AHEAD_MS) return 'Pick a date within the next year.';
  if (dueAt < now - 366 * 24 * HOUR) return 'That date is long past.';
  return null;
}

export interface InstructionFacts {
  type: RequestType;
  what: string;
  fileName: string;
  dueAt: number | null;
}

export const REQUEST_FOLDER = 'deliverables';

export function buildInstruction(
  facts: InstructionFacts,
  now: number,
  passedFrom?: string,
): string {
  const info = REQUEST_INFO[facts.type];
  const lines: string[] = [];
  lines.push(
    passedFrom
      ? `A deliverable request has been passed to you (it was with ${passedFrom}). Please make ${info.noun}.`
      : `Please make ${info.noun} for me.`,
  );
  lines.push('');
  lines.push(`What it should cover: ${facts.what.trim()}`);
  lines.push('');
  if (facts.fileName !== '') {
    lines.push(
      `Save it as ${REQUEST_FOLDER}/${facts.fileName} in the folder you are working in (create the ${REQUEST_FOLDER} folder if it is missing). Use exactly that name.`,
    );
  } else {
    lines.push(
      `Save it as ${info.formatHint} in a ${REQUEST_FOLDER} folder inside the folder you are working in (create it if it is missing), with a short name that says what it is.`,
    );
  }
  if (facts.dueAt !== null) lines.push(`I would like it by ${dayWords(facts.dueAt, now)}.`);
  lines.push(
    'Please do not change other files for this. When it is saved, tell me where it is in one line.',
  );
  return lines.join('\n');
}

export interface StatusFacts {
  now: number;
  working: boolean;
}

export function isOverdue(request: DeliverableRequest, now: number): boolean {
  return request.status === 'open' && request.dueAt !== null && request.dueAt <= now;
}

export function statusOf(request: DeliverableRequest, facts: StatusFacts): RequestStatus {
  if (request.status === 'delivered') return 'delivered';
  if (request.status === 'cancelled') return 'cancelled';
  if (isOverdue(request, facts.now)) return 'overdue';
  return facts.working ? 'in_progress' : 'requested';
}

/** Open requests first (overdue */
export function sortRequests(
  list: readonly DeliverableRequest[],
  now: number,
): DeliverableRequest[] {
  const rank = (r: DeliverableRequest): number =>
    r.status === 'open' ? (isOverdue(r, now) ? 0 : 1) : r.status === 'delivered' ? 2 : 3;
  return [...list].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra <= 1) {
      const da = a.dueAt ?? Number.POSITIVE_INFINITY;
      const db = b.dueAt ?? Number.POSITIVE_INFINITY;
      if (da !== db) return da - db;
      return a.createdAt - b.createdAt;
    }
    return (b.deliveredAt ?? b.updatedAt) - (a.deliveredAt ?? a.updatedAt);
  });
}

function lowerBase(name: string): string {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot > 0 ? lower.slice(0, dot) : lower;
}

function hasExt(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1;
}

export function nameMatches(
  request: Pick<DeliverableRequest, 'fileName'>,
  item: Pick<DeliverableItem, 'name'>,
): boolean {
  if (request.fileName === '') return false;
  const wanted = request.fileName.toLowerCase();
  return hasExt(wanted) ? item.name.toLowerCase() === wanted : lowerBase(item.name) === wanted;
}

// is this item the right kind of file for the request's type?
export function kindMatches(
  type: RequestType,
  item: Pick<DeliverableItem, 'kind' | 'ext'>,
): boolean {
  const info = REQUEST_INFO[type];
  return info.kinds.includes(item.kind) && (info.exts.length === 0 || info.exts.includes(item.ext));
}

export function fitsRequest(request: DeliverableRequest, item: DeliverableItem): boolean {
  if (request.status !== 'open' || request.sentAt === null) return false;
  if (item.hidden || item.missing) return false;
  if (item.agentId !== request.agentId) return false;
  if (item.updatedAt < request.sentAt) return false;
  if (request.roomId !== null && item.roomId !== null && item.roomId !== request.roomId)
    return false;
  return nameMatches(request, item) || kindMatches(request.type, item);
}

export function matchRequests(
  requests: readonly DeliverableRequest[],
  items: readonly DeliverableItem[],
): Map<string, string> {
  const claimed = new Set(
    requests.flatMap((r) =>
      r.status === 'delivered' && r.deliveredItemId ? [r.deliveredItemId] : [],
    ),
  );
  const found = new Map<string, string>();
  const open = requests
    .filter((r) => r.status === 'open' && r.sentAt !== null)
    .sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0) || a.createdAt - b.createdAt);
  for (const request of open) {
    const candidates = items.filter((i) => !claimed.has(i.id) && fitsRequest(request, i));
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => {
      const na = nameMatches(request, a) ? 1 : 0;
      const nb = nameMatches(request, b) ? 1 : 0;
      return nb - na || b.updatedAt - a.updatedAt;
    });
    const best = candidates[0]!;
    found.set(request.id, best.id);
    claimed.add(best.id);
  }
  return found;
}

export function linkChoices(
  request: DeliverableRequest,
  items: readonly DeliverableItem[],
  taken: ReadonlySet<string>,
): DeliverableItem[] {
  return items
    .filter(
      (i) =>
        !i.hidden &&
        !taken.has(i.id) &&
        (request.roomId === null || i.roomId === null || i.roomId === request.roomId),
    )
    .sort(
      (a, b) =>
        Number(b.agentId === request.agentId) - Number(a.agentId === request.agentId) ||
        b.updatedAt - a.updatedAt,
    )
    .slice(0, 40);
}
