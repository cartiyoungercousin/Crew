import type { AgentEventPayloads } from '@shared/events';
import { resetsAtToMs } from '@shared/usageLimit';
import { asNumber, asRecord, asString } from './normalize';

export type LimitReport = AgentEventPayloads['usage_limit'];

export const LIMIT_WARN_PERCENT = 90;

const HIT =
  /hit your (?:usage limit|spend cap)|workspace is out of credits|usage limit (?:has been )?reached/i;

// True for the sentences Codex ends a turn with when a plan limit, a spend cap or the credits
// stopped it.
export function looksLikeCodexLimit(message: string): boolean {
  return HIT.test(message);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function codexResetTime(message: string, now: number): number | undefined {
  const m =
    /try again at (?:([A-Z][a-z]{2}) (\d{1,2})(?:st|nd|rd|th), (\d{4}) )?(\d{1,2}):(\d{2}) ([AP])M/i.exec(
      message,
    );
  if (!m) return undefined;
  const hour = (Number(m[4]) % 12) + (/p/i.test(m[6] ?? '') ? 12 : 0);
  const minute = Number(m[5]);
  if (Number(m[4]) < 1 || Number(m[4]) > 12 || minute > 59) return undefined;
  const at = new Date(now);
  if (m[1] !== undefined) {
    const month = MONTHS.indexOf(m[1].toLowerCase());
    if (month < 0) return undefined;
    at.setFullYear(Number(m[3]), month, Number(m[2]));
  }
  at.setHours(hour, minute, 0, 0);
  return at.getTime();
}

interface Window {
  percent: number;
  resetsAt: number | undefined;
  type: string | undefined;
}

function window(value: unknown): Window | null {
  const w = asRecord(value);
  const percent = asNumber(w?.used_percent);
  if (!w || percent === undefined) return null;
  const minutes = asNumber(w.window_minutes);
  return {
    percent,
    resetsAt: resetsAtToMs(w.resets_at),
    // the two windows Crew has words for; another length is simply "your usage limit"
    type: minutes === 300 ? 'five_hour' : minutes === 10_080 ? 'seven_day' : undefined,
  };
}

const report = (status: LimitReport['status'], w: Window | null): LimitReport => ({
  status,
  ...(w?.resetsAt !== undefined ? { resetsAt: w.resetsAt } : {}),
  ...(w?.type !== undefined ? { limitType: w.type } : {}),
});

export interface LimitSnapshot {
  // The fullest window at or over the warning line, as a warning; null = nothing to say.
  warning: LimitReport | null;
  // The same as a refusal: the full window that resets last (that is when work can go on).
  rejected: LimitReport;
  reached: boolean;
}

export function readRateLimits(value: unknown): LimitSnapshot | null {
  const limits = asRecord(value);
  if (!limits) return null;
  const windows = [window(limits.primary), window(limits.secondary)].filter(
    (w): w is Window => w !== null,
  );
  const reached = limits.rate_limit_reached_type != null;
  if (windows.length === 0 && !reached) return null;
  const fullest = windows.reduce<Window | null>(
    (a, b) => (a && a.percent >= b.percent ? a : b),
    null,
  );
  const full = windows
    .filter((w) => w.percent >= 100)
    .reduce<Window | null>((a, b) => (a && (a.resetsAt ?? 0) >= (b.resetsAt ?? 0) ? a : b), null);
  return {
    warning:
      reached || (fullest !== null && fullest.percent >= LIMIT_WARN_PERCENT)
        ? report('warning', full ?? fullest)
        : null,
    // out of credits or a spend cap: no window is full, so no time is promised
    rejected: report(
      'rejected',
      full ?? (reached && limits.rate_limit_reached_type === 'rate_limit_reached' ? fullest : null),
    ),
    reached,
  };
}

// `codex_error_info` values that mean "no more work until a limit is lifted" (a momentary 429 is
// not one).
export function isLimitError(error: unknown): boolean {
  const e = asRecord(error);
  if (!e) return false;
  const info = asString(e.codex_error_info);
  if (info === 'usage_limit_exceeded' || (info ?? '').endsWith('_spend_limit_exceeded'))
    return true;
  return looksLikeCodexLimit(asString(e.message) ?? '');
}
