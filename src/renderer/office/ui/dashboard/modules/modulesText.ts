// Words for the Modules view's charts: the headings of a tooltip, the names of the histogram's
// edges

import type { Bucket, DurationBin } from '@shared/dashModules/aggregates';
import { DAY_SHORT } from '@shared/dashModules/aggregates';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number): string => String(n).padStart(2, '0');

export function dayTitle(ts: number): string {
  const d = new Date(ts);
  return `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "Today, 14:00 to 15:00" for an hour bucket, "Tue 17 Nov" for a day bucket */
export function bucketTitle(b: Pick<Bucket, 'start' | 'end'>, unit: 'hour' | 'day'): string {
  if (unit === 'day') return dayTitle(b.start);
  const s = new Date(b.start);
  const e = new Date(b.end);
  return `Today, ${two(s.getHours())}:00 to ${two(e.getHours())}:00`;
}

export function edgeText(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.round(m / 60)}h`;
}

export function binTitle(bin: DurationBin): string {
  if (bin.from === 0) return `Under ${edgeText(bin.to)}`;
  if (!Number.isFinite(bin.to)) return `${edgeText(bin.from)} or longer`;
  return `${edgeText(bin.from)} to ${edgeText(bin.to)}`;
}

export function axisUnit(maxMs: number): { div: number; suffix: string } {
  return maxMs >= 120_000 ? { div: 60_000, suffix: 'm' } : { div: 1000, suffix: 's' };
}

export function coverNote(from: number, horizon: number): string | null {
  return horizon > from ? `Counted from ${dayTitle(horizon)}` : null;
}
