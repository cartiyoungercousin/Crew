import {
  MAX_FILE_NAME,
  MAX_WHAT,
  isRequestType,
  type RequestList,
  type RequestResult,
  type RequestType,
} from './types';

export const DELIVERABLE_REQUESTS_IPC = {
  list: 'deliverable-requests:list',
  changed: 'deliverable-requests:changed',
  overdue: 'deliverable-requests:overdue',
  create: 'deliverable-requests:create',
  markSent: 'deliverable-requests:mark-sent',
  update: 'deliverable-requests:update',
  reassign: 'deliverable-requests:reassign',
  cancel: 'deliverable-requests:cancel',
  remove: 'deliverable-requests:remove',
  markDelivered: 'deliverable-requests:mark-delivered',
  reopen: 'deliverable-requests:reopen',
} as const;

export interface CreateRequestInput {
  agentId: string;
  type: RequestType;
  what: string;
  // what the user typed for a file name ("" or absent = none). Main cleans it.
  fileName?: string;
  dueAt?: number | null;
}

export interface DeliverableRequestsApi {
  list(): Promise<RequestList>;
  onChanged(listener: (list: RequestList) => void): () => void;
  onOverdue(listener: (ids: string[]) => void): () => void;
  create(input: CreateRequestInput): Promise<RequestResult>;
  markSent(input: { id: string; sent: boolean }): Promise<RequestResult>;
  /** Change the due time (null = none) */
  update(input: { id: string; dueAt: number | null }): Promise<RequestResult>;
  /** Give the request to another agent. The window sends that agent a short note first. */
  reassign(input: { id: string; agentId: string }): Promise<RequestResult>;
  cancel(id: string): Promise<RequestResult>;
  /** Forget a finished or cancelled request */
  remove(id: string): Promise<RequestResult>;
  markDelivered(input: { id: string; itemId?: string }): Promise<RequestResult>;
  reopen(id: string): Promise<RequestResult>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const REQUEST_ID = /^[\w-]{1,64}$/;
const AGENT_ID = /^[\w.:-]{1,80}$/;
const ITEM_ID = /^[0-9a-f]{24}$/;

export const isRequestId = (v: unknown): v is string => typeof v === 'string' && REQUEST_ID.test(v);
const isAgentId = (v: unknown): v is string => typeof v === 'string' && AGENT_ID.test(v);

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = <T>(error = 'Bad request.'): Parsed<T> => ({ ok: false, error });

function parseDue(v: unknown): Parsed<number | null> {
  if (v === undefined || v === null) return { ok: true, value: null };
  if (typeof v !== 'number' || !Number.isFinite(v) || !Number.isInteger(v) || v < 0)
    return bad('That date is not valid.');
  return { ok: true, value: v };
}

export function parseCreate(
  raw: unknown,
): Parsed<Required<Omit<CreateRequestInput, 'dueAt'>> & { dueAt: number | null }> {
  if (!isRecord(raw)) return bad();
  const { agentId, type, what, fileName } = raw;
  if (!isAgentId(agentId)) return bad('Choose who should make it.');
  if (!isRequestType(type)) return bad('Choose what kind of file you want.');
  if (typeof what !== 'string') return bad();
  const text = what.trim();
  if (text === '') return bad('Say what it should cover.');
  if (text.length > MAX_WHAT) return bad(`Keep it under ${MAX_WHAT} characters.`);
  if (
    fileName !== undefined &&
    (typeof fileName !== 'string' || fileName.length > MAX_FILE_NAME * 3)
  ) {
    return bad('That file name is too long.');
  }
  const due = parseDue(raw['dueAt']);
  if (!due.ok) return due;
  return {
    ok: true,
    value: { agentId, type, what: text, fileName: fileName ?? '', dueAt: due.value },
  };
}

export function parseMarkSent(raw: unknown): Parsed<{ id: string; sent: boolean }> {
  if (!isRecord(raw) || !isRequestId(raw['id']) || typeof raw['sent'] !== 'boolean') return bad();
  return { ok: true, value: { id: raw['id'], sent: raw['sent'] } };
}

export function parseUpdate(raw: unknown): Parsed<{ id: string; dueAt: number | null }> {
  if (!isRecord(raw) || !isRequestId(raw['id']) || !('dueAt' in raw)) return bad();
  const due = parseDue(raw['dueAt']);
  if (!due.ok) return due;
  return { ok: true, value: { id: raw['id'], dueAt: due.value } };
}

export function parseReassign(raw: unknown): Parsed<{ id: string; agentId: string }> {
  if (!isRecord(raw) || !isRequestId(raw['id']) || !isAgentId(raw['agentId'])) return bad();
  return { ok: true, value: { id: raw['id'], agentId: raw['agentId'] } };
}

export function parseMarkDelivered(raw: unknown): Parsed<{ id: string; itemId?: string }> {
  if (!isRecord(raw) || !isRequestId(raw['id'])) return bad();
  const itemId = raw['itemId'];
  if (itemId !== undefined && (typeof itemId !== 'string' || !ITEM_ID.test(itemId))) return bad();
  return { ok: true, value: { id: raw['id'], ...(itemId !== undefined ? { itemId } : {}) } };
}
