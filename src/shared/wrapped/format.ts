import { localMidnight, midnightOfKey } from './periods';
import type { WrappedStats } from './types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// One decimal under 100 of the unit, none from 100 up; "12.0" is "12".
function scaled(value: number): string {
  if (value >= 100) return String(Math.round(value));
  return value.toFixed(1).replace(/\.0$/, '');
}

const UNITS: readonly { size: number; suffix: string }[] = [
  { size: 1e9, suffix: 'B' },
  { size: 1e6, suffix: 'M' },
  { size: 1e3, suffix: 'k' },
];

export function compactCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1000) return String(Math.round(n));
  for (let i = 0; i < UNITS.length; i++) {
    const unit = UNITS[i]!;
    if (n < unit.size) continue;
    const text = scaled(n / unit.size);
    // 999,960 is "1000k" after rounding: say "1M"
    if (text === '1000' && i > 0) return `1${UNITS[i - 1]!.suffix}`;
    return `${text}${unit.suffix}`;
  }
  return String(Math.round(n));
}

export function exactCount(n: number): string {
  const whole = Math.round(Number.isFinite(n) ? n : 0);
  return String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function agentTimeText(ms: number): string {
  if (!Number.isFinite(ms) || ms < 1000) return '0 min';
  if (ms < 60_000) return 'under a minute';
  const minutes = ms / 60_000;
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  if (hours < 10) return `${hours.toFixed(1).replace(/\.0$/, '')} h`;
  return `${exactCount(Math.round(hours))} h`;
}

export const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);

// 14 -> "2 pm", 0 -> "12 am".
function hourWord(hour: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12} ${hour < 12 ? 'am' : 'pm'}`;
}

// The hour that starts at `hour` as a span
export function hourSpan(hour: number): string {
  const start = ((Math.floor(hour) % 24) + 24) % 24;
  const end = (start + 1) % 24;
  const a = hourWord(start);
  const b = hourWord(end);
  const sameHalf = a.slice(-2) === b.slice(-2);
  return sameHalf ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}

export function dayText(key: string): string {
  const at = midnightOfKey(key);
  if (!Number.isFinite(at)) return key;
  const d = new Date(at);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// "18 Nov".
export function shortDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export const weekdayShort = (ts: number): string => WEEKDAYS[new Date(ts).getDay()]!;

export function rangeText(
  stats: Pick<WrappedStats, 'period' | 'from' | 'to' | 'partial'>,
  now: number,
): string {
  const today = localMidnight(now);
  const first = new Date(stats.from);
  if (stats.period === 'all') {
    return `Since ${first.getDate()} ${MONTHS[first.getMonth()]} ${first.getFullYear()}`;
  }
  if (stats.period === 'month' && !stats.partial) {
    return `${MONTHS_LONG[first.getMonth()]} ${first.getFullYear()}`;
  }
  const lastMidnight = stats.partial ? today : localMidnight(stats.to, -1);
  const last = new Date(Math.min(lastMidnight, localMidnight(stats.to, -1)));
  const sameYear = first.getFullYear() === last.getFullYear();
  const sameMonth = sameYear && first.getMonth() === last.getMonth();
  if (first.getTime() === last.getTime()) {
    return `${last.getDate()} ${MONTHS[last.getMonth()]} ${last.getFullYear()}`;
  }
  if (sameMonth) {
    return `${first.getDate()}–${last.getDate()} ${MONTHS[last.getMonth()]} ${last.getFullYear()}`;
  }
  if (sameYear) {
    return `${first.getDate()} ${MONTHS[first.getMonth()]} – ${last.getDate()} ${MONTHS[last.getMonth()]} ${last.getFullYear()}`;
  }
  return `${first.getDate()} ${MONTHS[first.getMonth()]} ${first.getFullYear()} – ${last.getDate()} ${MONTHS[last.getMonth()]} ${last.getFullYear()}`;
}

export function cardFileName(period: string, now: number, portrait: boolean): string {
  const d = new Date(now);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const slug = period
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `crew-wrapped-${slug}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${portrait ? '-portrait' : ''}.png`;
}
