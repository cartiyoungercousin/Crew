// Reading what a window sent (anything could arrive over IPC): every field is checked, clamped or
// refused.

import {
  DEFAULT_CONDITIONS,
  DEFAULT_LIMITS,
  MAX_EXPIRE_MS,
  MAX_GAP_MS,
  MAX_QUEUE_TEXT,
  MAX_SCHEDULE_AHEAD_MS,
  MAX_TURN_LIMIT_MS,
  type FailMode,
  type HoursCondition,
  type PrevCondition,
  type QueueConditions,
  type QueueConfig,
  type QueueItemOptions,
  type QueueLimits,
} from './types';

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export const MIN_LIMIT_MS = 10_000;
const MAX_ID = 128;
const PREV: readonly PrevCondition[] = ['any', 'succeeded', 'tests-passed', 'failed'];
const FAIL: readonly FailMode[] = ['skip', 'pause', 'wait'];

export const isQueueId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_ID;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isHour = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 23;

// The message: not empty, not too long, trimmed.
export function parseQueueText(raw: unknown): Parsed<string> {
  if (typeof raw !== 'string') return fail('Bad request.');
  const text = raw.trim();
  if (!text) return fail('Message is empty.');
  if (text.length > MAX_QUEUE_TEXT) return fail('Message is too long.');
  return { ok: true, value: text };
}

function parseMs(raw: unknown, min: number, max: number, label: string): Parsed<number | null> {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fail(`${label} is not a number.`);
  if (raw < min) return fail(`${label} is too short.`);
  if (raw > max) return fail(`${label} is too long.`);
  return { ok: true, value: Math.round(raw) };
}

function parseHours(raw: unknown): Parsed<HoursCondition> {
  if (raw === undefined || raw === null || raw === 'any') return { ok: true, value: 'any' };
  if (raw === 'outside-quiet') return { ok: true, value: 'outside-quiet' };
  if (isRecord(raw) && isHour(raw.start) && isHour(raw.end)) {
    return { ok: true, value: { start: raw.start, end: raw.end } };
  }
  return fail('Those hours are not valid.');
}

/** The conditions of an item. `now` bounds the schedule (a time that has passed is refused). */
export function parseConditions(raw: unknown, now: number): Parsed<QueueConditions> {
  if (raw === undefined || raw === null) return { ok: true, value: { ...DEFAULT_CONDITIONS } };
  if (!isRecord(raw)) return fail('Bad request.');
  const prev = raw.prev ?? 'any';
  if (typeof prev !== 'string' || !PREV.includes(prev as PrevCondition)) {
    return fail('That condition is not valid.');
  }
  let after: QueueConditions['after'] = null;
  if (raw.after !== null && raw.after !== undefined) {
    if (!isRecord(raw.after) || !isQueueId(raw.after.agentId)) return fail('Bad request.');
    after = { agentId: raw.after.agentId, requireOk: raw.after.requireOk === true };
  }
  let notBefore: number | null = null;
  if (raw.notBefore !== null && raw.notBefore !== undefined) {
    if (typeof raw.notBefore !== 'number' || !Number.isFinite(raw.notBefore)) {
      return fail('That time is not valid.');
    }
    if (raw.notBefore > now + MAX_SCHEDULE_AHEAD_MS) return fail('That time is too far ahead.');
    // a time that has just passed means "now": it is dropped, not refused (the picker rounds to the
    // minute)
    notBefore = raw.notBefore <= now ? null : Math.round(raw.notBefore);
  }
  const hours = parseHours(raw.hours);
  if (!hours.ok) return hours;
  return {
    ok: true,
    value: {
      prev: prev as PrevCondition,
      after,
      notBefore,
      presence: raw.presence === true,
      hours: hours.value,
    },
  };
}

export function parseLimits(raw: unknown, now: number): Parsed<QueueLimits> {
  if (raw === undefined || raw === null) return { ok: true, value: { ...DEFAULT_LIMITS } };
  if (!isRecord(raw)) return fail('Bad request.');
  const expireAfterMs = parseMs(raw.expireAfterMs, MIN_LIMIT_MS, MAX_EXPIRE_MS, 'The expiry');
  if (!expireAfterMs.ok) return expireAfterMs;
  const maxTurnMs = parseMs(raw.maxTurnMs, MIN_LIMIT_MS, MAX_TURN_LIMIT_MS, 'The turn limit');
  if (!maxTurnMs.ok) return maxTurnMs;
  let expireAt: number | null = null;
  if (raw.expireAt !== null && raw.expireAt !== undefined) {
    if (typeof raw.expireAt !== 'number' || !Number.isFinite(raw.expireAt)) {
      return fail('That time is not valid.');
    }
    if (raw.expireAt <= now) return fail('That expiry has already passed.');
    if (raw.expireAt > now + MAX_SCHEDULE_AHEAD_MS + MAX_EXPIRE_MS)
      return fail('That time is too far ahead.');
    expireAt = Math.round(raw.expireAt);
  }
  return {
    ok: true,
    value: { expireAfterMs: expireAfterMs.value, expireAt, maxTurnMs: maxTurnMs.value },
  };
}

export function parseFailMode(raw: unknown): Parsed<FailMode | null> {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw === 'string' && FAIL.includes(raw as FailMode)) {
    return { ok: true, value: raw as FailMode };
  }
  return fail('That choice is not valid.');
}

export function parseOptions(raw: unknown, now: number): Parsed<QueueItemOptions> {
  if (raw === undefined || raw === null) {
    return {
      ok: true,
      value: { conditions: { ...DEFAULT_CONDITIONS }, limits: { ...DEFAULT_LIMITS }, onFail: null },
    };
  }
  if (!isRecord(raw)) return fail('Bad request.');
  const conditions = parseConditions(raw.conditions, now);
  if (!conditions.ok) return conditions;
  const limits = parseLimits(raw.limits, now);
  if (!limits.ok) return limits;
  const onFail = parseFailMode(raw.onFail);
  if (!onFail.ok) return onFail;
  return {
    ok: true,
    value: { conditions: conditions.value, limits: limits.value, onFail: onFail.value },
  };
}

export function parseConfigPatch(
  raw: unknown,
): Parsed<Partial<Pick<QueueConfig, 'stopOnFailure' | 'onFail' | 'gapMs'>>> {
  if (!isRecord(raw)) return fail('Bad request.');
  const patch: Partial<Pick<QueueConfig, 'stopOnFailure' | 'onFail' | 'gapMs'>> = {};
  if (raw.stopOnFailure !== undefined) {
    if (typeof raw.stopOnFailure !== 'boolean') return fail('Bad request.');
    patch.stopOnFailure = raw.stopOnFailure;
  }
  if (raw.onFail !== undefined) {
    if (typeof raw.onFail !== 'string' || !FAIL.includes(raw.onFail as FailMode)) {
      return fail('That choice is not valid.');
    }
    patch.onFail = raw.onFail as FailMode;
  }
  if (raw.gapMs !== undefined) {
    const gap = parseMs(raw.gapMs, 0, MAX_GAP_MS, 'The gap');
    if (!gap.ok) return gap;
    patch.gapMs = gap.value ?? 0;
  }
  return { ok: true, value: patch };
}
