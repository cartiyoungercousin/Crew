// Dates and counts as the export writes them.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const two = (n: number): string => String(n).padStart(2, '0');

export function clockLabel(ts: number): string {
  const d = new Date(ts);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function shortDay(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()] ?? ''}`;
}

// "Tue 24 Nov 2026"
export function dayLabel(ts: number): string {
  const d = new Date(ts);
  return `${DAYS[d.getDay()] ?? ''} ${d.getDate()} ${MONTHS[d.getMonth()] ?? ''} ${d.getFullYear()}`;
}

export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function stamp(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()] ?? ''} ${d.getFullYear()}, ${clockLabel(ts)}`;
}

// "24 Nov 2026" for one day, "18 Nov - 24 Nov 2026" for several (the year once, or twice across a
// new year).
export function dateRange(from: number, to: number): string {
  const a = new Date(from);
  const b = new Date(to);
  if (dayKey(from) === dayKey(to)) return `${shortDay(from)} ${a.getFullYear()}`;
  if (a.getFullYear() === b.getFullYear())
    return `${shortDay(from)} – ${shortDay(to)} ${b.getFullYear()}`;
  return `${shortDay(from)} ${a.getFullYear()} – ${shortDay(to)} ${b.getFullYear()}`;
}

export const countOf = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;
