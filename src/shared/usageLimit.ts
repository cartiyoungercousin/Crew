const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatResetTime(resetsAt: number, now: number): string {
  const at = new Date(resetsAt);
  const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const today = new Date(now);
  const sameDay =
    at.getFullYear() === today.getFullYear() &&
    at.getMonth() === today.getMonth() &&
    at.getDate() === today.getDate();
  return sameDay ? clock : `${DAYS[at.getDay()] ?? ''} ${clock}`;
}

export function usageLimitLabel(resetsAt: number | undefined, now: number): string {
  return resetsAt === undefined
    ? 'Usage limit reached'
    : `Usage limit reached · resets ${formatResetTime(resetsAt, now)}`;
}

export function isModelLimit(limitType: string | undefined): boolean {
  return limitType !== undefined && /(^|[_\-\s])(opus|sonnet|haiku)($|[_\-\s])/i.test(limitType);
}

// The chat note shown when a turn ends on a usage limit. Crew never retries on its own.
export function usageLimitNote(resetsAt: number | undefined, now: number): string {
  const when = resetsAt === undefined ? '' : ` It resets ${formatResetTime(resetsAt, now)}.`;
  return `Usage limit reached.${when} Crew will not retry on its own; send a message when you want to continue.`;
}

export function resetsAtToMs(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return value < 1e11 ? Math.round(value * 1000) : Math.round(value);
}
