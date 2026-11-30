// The queue's list rules, pure

import type { UsageLimitInfo } from '../agent';
import { splitAttachmentTrailer } from '../attachments';
import type { AfterState, QueueItem, QueueItemOptions, QueueLimits, QueueStatus } from './types';
import { DEFAULT_CONDITIONS, DEFAULT_LIMITS, isLive } from './types';

export function orderItems<
  T extends Pick<QueueItem, 'order' | 'pinned' | 'immediate' | 'createdAt' | 'id'>,
>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) =>
      Number(b.immediate) - Number(a.immediate) ||
      Number(b.pinned) - Number(a.pinned) ||
      a.order - b.order ||
      a.createdAt - b.createdAt ||
      a.id.localeCompare(b.id),
  );
}

export function nextOrder(items: readonly Pick<QueueItem, 'order'>[]): number {
  return items.reduce((max, item) => Math.max(max, item.order), 0) + 1;
}

export function moveItem(
  items: readonly QueueItem[],
  id: string,
  toIndex: number,
): Map<string, number> | null {
  const ordered = orderItems(items);
  const from = ordered.findIndex((item) => item.id === id);
  if (from < 0) return null;
  const moving = ordered[from]!;
  const pinnedCount = ordered.filter((item) => item.pinned).length;
  const min = moving.pinned ? 0 : pinnedCount;
  const max = moving.pinned ? Math.max(0, pinnedCount - 1) : ordered.length - 1;
  const target = Math.max(min, Math.min(max, Math.round(toIndex)));
  if (target === from) return null;
  const next = [...ordered];
  next.splice(from, 1);
  next.splice(target, 0, moving);
  const changes = new Map<string, number>();
  next.forEach((item, index) => {
    const order = index + 1;
    if (item.order !== order) changes.set(item.id, order);
  });
  return changes;
}

export function deadlineOf(
  item: Pick<QueueItem, 'createdAt' | 'conditions' | 'limits'>,
): number | null {
  const base = Math.max(item.createdAt, item.conditions.notBefore ?? 0);
  const relative = item.limits.expireAfterMs !== null ? base + item.limits.expireAfterMs : null;
  const absolute = item.limits.expireAt;
  if (relative === null) return absolute;
  if (absolute === null) return relative;
  return Math.min(relative, absolute);
}

export function expiredByDuration(
  item: Pick<QueueItem, 'createdAt' | 'conditions' | 'limits'>,
): boolean {
  if (item.limits.expireAfterMs === null) return false;
  if (item.limits.expireAt === null) return true;
  const base = Math.max(item.createdAt, item.conditions.notBefore ?? 0);
  return base + item.limits.expireAfterMs <= item.limits.expireAt;
}

/** items that can still be edited, reordered or moved (not running, not over) */
export const canEdit = (item: Pick<QueueItem, 'status'>): boolean => isLive(item.status);

export function makeItem(input: {
  id: string;
  agentId: string;
  text: string;
  now: number;
  order: number;
  options: QueueItemOptions;
  afterTurnId?: string | null;
  immediate?: boolean;
  pinned?: boolean;
}): QueueItem {
  const after: AfterState = { turnId: input.afterTurnId ?? null, ended: null };
  const status: QueueStatus = 'queued';
  return {
    id: input.id,
    agentId: input.agentId,
    text: input.text.trim(),
    createdAt: input.now,
    status,
    reason: '',
    pinned: input.pinned ?? false,
    order: input.order,
    conditions: { ...DEFAULT_CONDITIONS, ...input.options.conditions },
    limits: { ...DEFAULT_LIMITS, ...input.options.limits },
    onFail: input.options.onFail,
    immediate: input.immediate ?? false,
    after,
    startedAt: null,
    endedAt: null,
    turnId: null,
    ranMs: 0,
    outcome: null,
    tests: null,
  };
}

// A copy of an item as a brand-new one (Duplicate): the same text and options, none of the history.
export function duplicateOptions(item: QueueItem): QueueItemOptions {
  const conditions = { ...item.conditions };
  // a schedule in the past would start the copy at once; keep only a future one
  const limits: QueueLimits = { ...item.limits };
  return { conditions, limits, onFail: item.onFail };
}

export type LimitFacts = Pick<UsageLimitInfo, 'status' | 'resetsAt'>;

export const LIMIT_RESET_MARGIN_MS = 60_000;

export const LIMIT_CONTINUE_TEXT = 'Continue where you left off.';

export function limitResetConditions(
  limit: LimitFacts | null | undefined,
  now: number,
): { notBefore: number } | null {
  const resetsAt = limit?.resetsAt;
  if (resetsAt === undefined || !Number.isFinite(resetsAt) || resetsAt <= now) return null;
  return { notBefore: Math.round(resetsAt) + LIMIT_RESET_MARGIN_MS };
}

export function limitResetOptions(
  limit: LimitFacts | null | undefined,
  now: number,
): QueueItemOptions | null {
  const at = limitResetConditions(limit, now);
  if (at === null) return null;
  return {
    conditions: { ...DEFAULT_CONDITIONS, notBefore: at.notBefore, hours: 'outside-quiet' },
    limits: { ...DEFAULT_LIMITS },
    onFail: null,
  };
}

export function offersLimitContinue(
  limit: LimitFacts | null | undefined,
  now: number,
): limit is LimitFacts & { resetsAt: number } {
  return limit?.status === 'rejected' && limitResetConditions(limit, now) !== null;
}

export function limitStillOn(
  limit: LimitFacts | null | undefined,
  now: number,
): { until: number | null } | null {
  if (!limit || limit.status !== 'rejected') return null;
  if (limit.resetsAt === undefined) return null;
  return limit.resetsAt + LIMIT_RESET_MARGIN_MS > now ? { until: limit.resetsAt } : null;
}

export function hasLimitContinue(
  items: readonly Pick<QueueItem, 'status' | 'conditions'>[],
  notBefore: number,
): boolean {
  return items.some((item) => isLive(item.status) && item.conditions.notBefore === notBefore);
}

export function previewText(text: string, max = 80): string {
  // a message carries its attached files in a trailer
  const { body, files } = splitAttachmentTrailer(text);
  const tag =
    files.length === 0 ? '' : ` +${files.length} ${files.length === 1 ? 'file' : 'files'}`;
  const words = body === '' && files.length > 0 ? files.map((f) => f.name).join(', ') : body;
  const line = words.replace(/\s+/g, ' ').trim();
  const room = max - tag.length;
  return (line.length <= room ? line : `${line.slice(0, room - 1).trimEnd()}…`) + tag;
}

export function isLimitContinueItem(item: Pick<QueueItem, 'text' | 'conditions'>): boolean {
  return item.text === LIMIT_CONTINUE_TEXT && item.conditions.notBefore !== null;
}

export function limitContinueAt(
  items: readonly Pick<QueueItem, 'text' | 'conditions' | 'status'>[],
): number | null {
  let at: number | null = null;
  for (const item of items) {
    if (!isLive(item.status) || !isLimitContinueItem(item)) continue;
    const when = item.conditions.notBefore!;
    if (at === null || when < at) at = when;
  }
  return at;
}

export interface LimitResumeFact {
  agentId: string;
  itemId: string;
  turnId: string;
  startedAt: number;
  endedAt: number | null;
  outcome: QueueItem['outcome'];
}

export function limitResumeFacts(items: Iterable<QueueItem>): LimitResumeFact[] {
  const out: LimitResumeFact[] = [];
  for (const item of items) {
    if (!isLimitContinueItem(item) || item.startedAt === null || item.turnId === null) continue;
    out.push({
      agentId: item.agentId,
      itemId: item.id,
      turnId: item.turnId,
      startedAt: item.startedAt,
      endedAt: item.endedAt,
      outcome: item.outcome,
    });
  }
  return out.sort((a, b) => b.startedAt - a.startedAt);
}
