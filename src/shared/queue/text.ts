// Words and times for the queue, in one place (main writes the reasons, the windows draw the
// countdowns)

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function durationText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total} s`;
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 48) return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
  return `${Math.round(hours / 24)} days`;
}

// "14:30", "Tue 14:30" (within a week) or "24 Nov, 14:30": a moment, in the user's local time.
export function clockText(at: number, now: number): string {
  const d = new Date(at);
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const today = new Date(now);
  const sameDay =
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();
  if (sameDay) return time;
  const days = Math.round((startOfDayMs(at) - startOfDayMs(now)) / 86_400_000);
  if (days === 1) return `tomorrow ${time}`;
  if (days > 1 && days < 7) {
    return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]} ${time}`;
  }
  const month = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ][d.getMonth()];
  return `${d.getDate()} ${month}, ${time}`;
}

function startOfDayMs(at: number): number {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function countdownText(msLeft: number): string {
  const total = Math.max(0, Math.ceil(msLeft / 1000));
  if (total < 60) return `${total} s`;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

export function hoursText(start: number, end: number): string {
  return `${start}:00 to ${end}:00`;
}

export const STATUS_LABEL = {
  queued: 'Queued',
  waiting: 'Waiting',
  scheduled: 'Scheduled',
  running: 'Running',
  paused: 'Paused',
  done: 'Done',
  skipped: 'Skipped',
  expired: 'Expired',
  cancelled: 'Cancelled',
  failed: 'Failed',
} as const;

export function limitResetChipText(resetsAt: number, now: number): string {
  return `When the limit resets (${clockText(resetsAt, now)})`;
}

export function limitContinueText(resetsAt: number, now: number): string {
  return `Continue when the limit resets (${clockText(resetsAt, now)})`;
}

// The line under the button: what will happen, without promising the reset.
export function limitResetHint(resetsAt: number, now: number): string {
  return `The tool says it resets at ${clockText(resetsAt, now)}. Crew sends once, a minute after; if the limit is still on, the message waits. You can cancel it in the queue.`;
}

/** shown once the item is in the line, instead of a second button */
export function limitContinueScheduledText(notBefore: number, now: number): string {
  return `Continues after the limit resets (from ${clockText(notBefore, now)})`;
}

// The note on the agent itself while a limit continue is scheduled
export function limitContinuesNote(notBefore: number, now: number): string {
  const when = clockText(notBefore, now);
  return /^\d\d:\d\d$/.test(when) ? `Continues at ${when}` : `Continues ${when}`;
}

/** Why the item at the front waits: the tool's limit still holds */
export function limitWaitText(until: number | null, now: number): string {
  return until === null
    ? 'Waiting: the usage limit is still on'
    : `Waiting: the tool says the limit resets at ${clockText(until, now)}`;
}

export const RESTART_LINE =
  'Paused after a restart. Nothing starts until you resume: each message waits for your click.';
