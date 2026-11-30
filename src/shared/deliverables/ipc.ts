import type { DeliverableItem, DeliverableList, DeliverableResult, DeliverableView } from './types';

export const DELIVERABLES_IPC = {
  list: 'deliverables:list',
  // main -> window: the whole list, after any change.
  changed: 'deliverables:changed',
  /** main -> window: items an agent just produced (a small, calm notice) */
  fresh: 'deliverables:new',
  view: 'deliverables:view',
  thumbnail: 'deliverables:thumbnail',
  open: 'deliverables:open',
  reveal: 'deliverables:reveal',
  copyPath: 'deliverables:copy-path',
  copyText: 'deliverables:copy-text',
  setPinned: 'deliverables:set-pinned',
  setViewed: 'deliverables:set-viewed',
  setHidden: 'deliverables:set-hidden',
  markFile: 'deliverables:mark-file',
  pickFile: 'deliverables:pick-file',
  saveReply: 'deliverables:save-reply',
  candidates: 'deliverables:candidates',
} as const;

export const DELIVERABLE_SCHEME = 'crew-deliverable';

export function deliverableUrl(id: string, name: string, version?: number): string {
  const tail = version === undefined ? '' : `?v=${Math.floor(version)}`;
  return `${DELIVERABLE_SCHEME}://${id}/${encodeURIComponent(name)}${tail}`;
}

/** An id as main makes them: 24 lower-case hex digits */
export function isDeliverableId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{24}$/.test(value);
}

export interface MarkFileInput {
  path: string;
  agentId?: string;
  // the turn it came from, when known (the Run view's file list knows).
  turnId?: string;
}

export interface SaveReplyInput {
  agentId: string;
  /** The chat message to keep (its id, "<turn>:a<n>") */
  messageId?: string;
  /** Else: the last reply of this turn */
  turnId?: string;
}

export interface MarkCandidate {
  path: string;
  relPath: string;
  agentId: string;
  agentName: string;
  turnId: string;
  at: number;
  viewable: boolean;
}

export interface DeliverablesApi {
  list(): Promise<DeliverableList>;
  onChanged(listener: (list: DeliverableList) => void): () => void;
  onNew(listener: (items: DeliverableItem[]) => void): () => void;
  view(id: string): Promise<DeliverableView>;
  thumbnail(id: string): Promise<string | null>;
  open(id: string): Promise<DeliverableResult>;
  reveal(id: string): Promise<DeliverableResult>;
  copyPath(id: string): Promise<DeliverableResult>;
  copyText(id: string): Promise<DeliverableResult>;
  setPinned(input: { id: string; pinned: boolean }): Promise<DeliverableResult>;
  setViewed(input: { id: string; viewed: boolean }): Promise<DeliverableResult>;
  setHidden(input: { id: string; hidden: boolean }): Promise<DeliverableResult>;
  markFile(input: MarkFileInput): Promise<DeliverableResult>;
  // the native file picker, opened in the project's folder; the chosen file is marked.
  pickFile(input: { roomId?: string | null }): Promise<DeliverableResult>;
  saveReply(input: SaveReplyInput): Promise<DeliverableResult>;
  candidates(): Promise<MarkCandidate[]>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const ID_TEXT = /^[\w.:-]{1,80}$/;

export function parseSaveReply(raw: unknown): SaveReplyInput | null {
  if (!isRecord(raw)) return null;
  const { agentId, messageId, turnId } = raw;
  if (typeof agentId !== 'string' || !ID_TEXT.test(agentId)) return null;
  if (messageId !== undefined && (typeof messageId !== 'string' || messageId.length > 160))
    return null;
  if (turnId !== undefined && (typeof turnId !== 'string' || turnId.length > 160)) return null;
  if (messageId === undefined && turnId === undefined) return null;
  return {
    agentId,
    ...(messageId !== undefined ? { messageId } : {}),
    ...(turnId !== undefined ? { turnId } : {}),
  };
}

export function parseMarkFile(raw: unknown): MarkFileInput | null {
  if (!isRecord(raw)) return null;
  const { path, agentId, turnId } = raw;
  if (typeof path !== 'string' || path.length === 0 || path.length > 1024) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(path)) return null;
  if (agentId !== undefined && (typeof agentId !== 'string' || !ID_TEXT.test(agentId))) return null;
  if (turnId !== undefined && (typeof turnId !== 'string' || turnId.length > 160)) return null;
  return {
    path,
    ...(agentId !== undefined ? { agentId } : {}),
    ...(turnId !== undefined ? { turnId } : {}),
  };
}

export function parseFlag(
  raw: unknown,
  key: 'pinned' | 'viewed' | 'hidden',
): { id: string; value: boolean } | null {
  if (!isRecord(raw)) return null;
  const value = raw[key];
  if (!isDeliverableId(raw['id']) || typeof value !== 'boolean') return null;
  return { id: raw['id'], value };
}
