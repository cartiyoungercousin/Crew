// The calendar part of Crew Wrapped: local days, the week and the month.

import type { WrappedPeriod } from './types';

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function localMidnight(ts: number, days = 0): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
}

export function dayKeyOf(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

// A calendar day as a whole number (days since 1970-01-01 of that date)
export function dayNumberOf(ts: number): number {
  const d = new Date(ts);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

export function dayNumberOfKey(key: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return Number.NaN;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
}

export function midnightOfKey(key: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return Number.NaN;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

export const dayKeyBack = (now: number, daysBack: number): string =>
  dayKeyOf(localMidnight(now, -daysBack));

export interface PeriodBounds {
  from: number;
  to: number;
}

export function periodBounds(period: WrappedPeriod, now: number, weekStartsOn = 1): PeriodBounds {
  const today = localMidnight(now);
  if (period === 'week') {
    const dow = new Date(now).getDay();
    const back = (dow - (((weekStartsOn % 7) + 7) % 7) + 7) % 7;
    const from = localMidnight(today, -back);
    return { from, to: localMidnight(from, 7) };
  }
  if (period === 'month') {
    const d = new Date(now);
    return {
      from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(),
      to: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(),
    };
  }
  return { from: 0, to: localMidnight(today, 1) };
}

export function dayKeysBetween(from: number, to: number, cap = 400): string[] {
  const keys: string[] = [];
  for (let at = localMidnight(from); at < to && keys.length < 4000; at = localMidnight(at, 1)) {
    keys.push(dayKeyOf(at));
  }
  return keys.length > cap ? keys.slice(keys.length - cap) : keys;
}

export function longestRun(dayNumbers: Iterable<number>): number {
  const sorted = [...new Set(dayNumbers)].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let previous = Number.NaN;
  for (const n of sorted) {
    run = n === previous + 1 ? run + 1 : 1;
    if (run > best) best = run;
    previous = n;
  }
  return best;
}
