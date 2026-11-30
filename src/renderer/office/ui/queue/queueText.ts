// Plain words and small conversions for the queue UI (pure, tested)

import { clockText, durationText, hoursText } from '@shared/queue/text';
import {
  DEFAULT_OPTIONS,
  isLive,
  type FailMode,
  type PrevCondition,
  type QueueItemOptions,
  type QueueItemView,
} from '@shared/queue/types';

export const PREV_CHOICES: readonly { value: PrevCondition; label: string }[] = [
  { value: 'any', label: 'Whatever the last turn did' },
  { value: 'succeeded', label: 'Only if the last turn succeeded' },
  { value: 'tests-passed', label: 'Only if its tests passed' },
  { value: 'failed', label: 'Only if the last turn failed (a fix-up)' },
];

export const FAIL_CHOICES: readonly { value: FailMode | 'default'; label: string }[] = [
  { value: 'default', label: 'Use the queue’s choice' },
  { value: 'skip', label: 'Skip this message' },
  { value: 'pause', label: 'Pause the queue' },
  { value: 'wait', label: 'Keep waiting' },
];

export const EXPIRE_CHOICES: readonly { ms: number | null; label: string }[] = [
  { ms: null, label: 'Never' },
  { ms: 5 * 60_000, label: '5 min' },
  { ms: 15 * 60_000, label: '15 min' },
  { ms: 30 * 60_000, label: '30 min' },
  { ms: 60 * 60_000, label: '1 h' },
  { ms: 4 * 60 * 60_000, label: '4 h' },
  { ms: 12 * 60 * 60_000, label: '12 h' },
];

export const TURN_LIMIT_CHOICES: readonly { ms: number | null; label: string }[] = [
  { ms: null, label: 'No limit' },
  { ms: 5 * 60_000, label: '5 min' },
  { ms: 10 * 60_000, label: '10 min' },
  { ms: 20 * 60_000, label: '20 min' },
  { ms: 30 * 60_000, label: '30 min' },
  { ms: 60 * 60_000, label: '1 h' },
  { ms: 2 * 60 * 60_000, label: '2 h' },
];

export const GAP_CHOICES: readonly { ms: number; label: string }[] = [
  { ms: 0, label: 'No gap' },
  { ms: 10_000, label: '10 s' },
  { ms: 30_000, label: '30 s' },
  { ms: 60_000, label: '1 min' },
  { ms: 5 * 60_000, label: '5 min' },
  { ms: 15 * 60_000, label: '15 min' },
];

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** A moment as the value of <input type="datetime-local"> (local time, minutes) */
export function toLocalInput(ms: number | null): string {
  if (ms === null) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function fromLocalInput(value: string): number | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number) as [number, number, number, number, number, number];
  const ms = new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
  return Number.isNaN(ms) ? null : ms;
}

// True when the options are the plain defaults ("start when the agent is idle").
export function isDefaultOptions(options: QueueItemOptions): boolean {
  return summaryOf(options, () => null, Date.now()).length === 0;
}

export function summaryOf(
  options: QueueItemOptions,
  nameOf: (agentId: string) => string | null,
  now: number,
): string[] {
  const out: string[] = [];
  const c = options.conditions;
  if (c.after)
    out.push(
      `after ${nameOf(c.after.agentId) ?? 'another agent'}${c.after.requireOk ? ' (if OK)' : ''}`,
    );
  if (c.prev === 'succeeded') out.push('only if it succeeded');
  if (c.prev === 'tests-passed') out.push('only if tests passed');
  if (c.prev === 'failed') out.push('only if it failed');
  if (c.notBefore !== null) out.push(`from ${clockText(c.notBefore, now)}`);
  if (c.presence) out.push('while you are here');
  if (c.hours === 'outside-quiet') out.push('outside quiet hours');
  else if (c.hours !== 'any') out.push(hoursText(c.hours.start, c.hours.end));
  if (options.limits.expireAfterMs !== null)
    out.push(`expires after ${durationText(options.limits.expireAfterMs)}`);
  if (options.limits.expireAt !== null)
    out.push(`expires ${clockText(options.limits.expireAt, now)}`);
  if (options.limits.maxTurnMs !== null)
    out.push(`stops after ${durationText(options.limits.maxTurnMs)}`);
  if (options.onFail !== null) {
    out.push(
      { skip: 'skips if unmet', pause: 'pauses if unmet', wait: 'waits if unmet' }[options.onFail],
    );
  }
  return out;
}

export function optionsOf(
  item: Pick<QueueItemView, 'conditions' | 'limits' | 'onFail'>,
): QueueItemOptions {
  return { conditions: { ...item.conditions }, limits: { ...item.limits }, onFail: item.onFail };
}

export const defaultOptions = (): QueueItemOptions => ({
  conditions: { ...DEFAULT_OPTIONS.conditions },
  limits: { ...DEFAULT_OPTIONS.limits },
  onFail: null,
});

export function composerMode(agentBusy: boolean, waiting: number): 'send' | 'queue' {
  return agentBusy || waiting > 0 ? 'queue' : 'send';
}

export function lastEditable(items: readonly QueueItemView[]): QueueItemView | null {
  const waiting = items.filter((i) => isLive(i.status));
  if (waiting.length === 0) return null;
  return waiting.reduce((last, i) => (i.createdAt >= last.createdAt ? i : last));
}

// the countdown an item shows: to its start (schedule or gap) or to its expiry, whichever is next.
export function countdownTarget(item: Pick<QueueItemView, 'startsAt' | 'expiresAt' | 'status'>): {
  label: 'starts' | 'expires';
  at: number;
} | null {
  if (item.startsAt !== null && (item.status === 'scheduled' || item.status === 'waiting')) {
    return { label: 'starts', at: item.startsAt };
  }
  if (item.expiresAt !== null) return { label: 'expires', at: item.expiresAt };
  return null;
}

export function keyboardMoveTarget(
  waitingIndex: number,
  waitingCount: number,
  up: boolean,
): number | null {
  if (waitingIndex < 0) return null;
  const to = waitingIndex + (up ? -1 : 1);
  return to >= 0 && to < waitingCount ? to : null;
}
