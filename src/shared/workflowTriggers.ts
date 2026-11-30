export type TriggerKind =
  | 'manual'
  | 'schedule'
  | 'tests'
  | 'folder'
  | 'branch'
  | 'review'
  | 'terminal'
  | 'task'
  | 'github'
  | 'linear';

export type Trigger =
  | { kind: 'manual' }
  | { kind: 'schedule'; cron: string }
  | { kind: 'tests'; on: 'red' | 'green' }
  | { kind: 'folder'; path: string; glob: string }
  /** A local branch moved (refs watcher). Empty branch = any branch. */
  | { kind: 'branch'; repo: string; branch: string }
  /** The review desk got a new item, accepted a turn, or the user sent it back */
  | { kind: 'review'; on: 'new' | 'accepted' | 'sent_back' }
  | { kind: 'terminal' }
  | { kind: 'task'; lane: string; requireNext?: boolean }
  // Needs integration (gh polling, 5 minutes at the least).
  | { kind: 'github'; event: 'issue_labelled' | 'pr_opened' | 'ci_failed'; label: string }
  | { kind: 'linear'; event: string };

export const MANUAL_TRIGGER: Trigger = { kind: 'manual' };

export const NEEDS_INTEGRATION: readonly TriggerKind[] = ['github', 'linear'];

export const triggerNeedsIntegration = (trigger: Trigger): boolean =>
  NEEDS_INTEGRATION.includes(trigger.kind);

export const MIN_SCHEDULE_MINUTES = 5;
export const FOLDER_DEBOUNCE_MS = 30_000;

export interface CronSpec {
  minutes: number[];
  hours: number[];
  /** Day of month 1..31 */
  days: number[];
  months: number[];
  // Day of week 0..6 (0 = Sunday)
  weekdays: number[];
  dayAny: boolean;
  weekdayAny: boolean;
}

const FIELD_LIMITS: readonly [number, number][] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function parseField(text: string, min: number, max: number): number[] | null {
  const values = new Set<number>();
  for (const part of text.split(',')) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) return null;
    const step = m[2] === undefined ? 1 : Number(m[2]);
    if (!Number.isInteger(step) || step < 1) return null;
    let lo: number;
    let hi: number;
    if (m[1] === '*') {
      lo = min;
      hi = max;
    } else if (m[1]?.includes('-')) {
      const [a, b] = (m[1] ?? '').split('-').map(Number);
      lo = a ?? NaN;
      hi = b ?? NaN;
    } else {
      lo = Number(m[1]);
      hi = m[2] === undefined ? lo : max;
    }
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < min || hi > max || lo > hi)
      return null;
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return [...values].sort((a, b) => a - b);
}

export function parseCron(cron: string): CronSpec | null {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const parsed = fields.map((f, i) => parseField(f, FIELD_LIMITS[i]![0], FIELD_LIMITS[i]![1]));
  if (parsed.some((p) => p === null || p.length === 0)) return null;
  const [minutes, hours, days, months, weekdaysRaw] = parsed as number[][];
  const weekdays = [...new Set((weekdaysRaw ?? []).map((d) => d % 7))].sort((a, b) => a - b);
  return {
    minutes: minutes ?? [],
    hours: hours ?? [],
    days: days ?? [],
    months: months ?? [],
    weekdays,
    dayAny: fields[2] === '*',
    weekdayAny: fields[4] === '*',
  };
}

/** Does this local time match the cron? (Vixie rule: day-of-month OR day-of-week when both are set.) */
export function cronMatches(spec: CronSpec, at: Date): boolean {
  if (!spec.minutes.includes(at.getMinutes())) return false;
  if (!spec.hours.includes(at.getHours())) return false;
  if (!spec.months.includes(at.getMonth() + 1)) return false;
  const dayOk = spec.days.includes(at.getDate());
  const weekdayOk = spec.weekdays.includes(at.getDay());
  if (spec.dayAny && spec.weekdayAny) return true;
  if (spec.dayAny) return weekdayOk;
  if (spec.weekdayAny) return dayOk;
  return dayOk || weekdayOk;
}

function isSecondPass(at: Date): boolean {
  // (a local time that happens twice is read as its first occurrence)
  const first = new Date(
    at.getFullYear(),
    at.getMonth(),
    at.getDate(),
    at.getHours(),
    at.getMinutes(),
  );
  return first.getTime() < at.getTime();
}

export function nextCronRun(cron: string, after: number): number | null {
  const spec = parseCron(cron);
  if (!spec) return null;
  const everyHour = spec.hours.length === 24;
  // Stepped in absolute time: moving a local time forward a minute jumps back an hour inside the
  // repeated hour.
  let time = (Math.floor(after / 60_000) + 1) * 60_000;
  const at = new Date(time);
  for (let i = 0; i < 366 * 24 * 60; i++) {
    at.setTime(time);
    if (cronMatches(spec, at) && (everyHour || !isSecondPass(at))) return time;
    time += 60_000;
  }
  return null;
}

export function cronOccurrences(cron: string, from: number, to: number, limit = 50): number[] {
  const out: number[] = [];
  let cursor = from;
  while (out.length < limit) {
    const next = nextCronRun(cron, cursor);
    if (next === null || next > to) break;
    out.push(next);
    cursor = next;
  }
  return out;
}

export function minCronGapMinutes(cron: string, from: number): number | null {
  const spec = parseCron(cron);
  if (!spec) return null;
  let last: number | null = null;
  let best = Infinity;
  let cursor = from;
  for (let i = 0; i < 400; i++) {
    const next = nextCronRun(cron, cursor);
    if (next === null || next - from > 8 * 24 * 3_600_000) break;
    if (last !== null) best = Math.min(best, Math.round((next - last) / 60_000));
    last = next;
    cursor = next;
  }
  return Number.isFinite(best) ? best : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (h: number, m: number) => `${pad(h)}:${pad(m)}`;

function weekdayList(days: number[]): string {
  const names = days.map((d) => WEEKDAY_NAMES[d] ?? '');
  if (names.length === 1) return `${names[0]}s`;
  return names.join(', ');
}

export function describeCron(cron: string): string {
  const spec = parseCron(cron);
  if (!spec) return 'Not a valid schedule';
  const fields = cron.trim().split(/\s+/);
  const everyMonth = fields[3] === '*';
  const single = (list: number[]) => list.length === 1;
  const time =
    single(spec.minutes) && single(spec.hours) ? clock(spec.hours[0]!, spec.minutes[0]!) : null;

  if (
    fields[0]?.startsWith('*/') &&
    fields[1] === '*' &&
    spec.dayAny &&
    spec.weekdayAny &&
    everyMonth
  ) {
    return `Every ${fields[0].slice(2)} minutes`;
  }
  if (
    fields[0] === '0' &&
    /^\*\/\d+$/.test(fields[1] ?? '') &&
    spec.dayAny &&
    spec.weekdayAny &&
    everyMonth
  ) {
    const hours = Number((fields[1] ?? '').slice(2));
    return hours === 1 ? 'Every hour' : `Every ${hours} hours`;
  }
  if (single(spec.minutes) && fields[1] === '*' && spec.dayAny && spec.weekdayAny && everyMonth) {
    return spec.minutes[0] === 0 ? 'Every hour' : `Every hour at :${pad(spec.minutes[0]!)}`;
  }
  if (time && everyMonth && spec.dayAny) {
    if (spec.weekdayAny) return `Every day at ${time}`;
    const set = spec.weekdays.join(',');
    if (set === '1,2,3,4,5') return `Weekdays at ${time}`;
    if (set === '0,6') return `Weekends at ${time}`;
    return `${weekdayList(spec.weekdays)} at ${time}`;
  }
  if (time && everyMonth && spec.weekdayAny && single(spec.days)) {
    return `Day ${spec.days[0]} of every month at ${time}`;
  }
  return `Custom schedule (${cron.trim()})`;
}

export type SchedulePicker =
  | { frequency: 'every_minutes'; minutes: number }
  | { frequency: 'every_hours'; hours: number }
  | { frequency: 'hourly'; minute: number }
  | { frequency: 'daily'; hour: number; minute: number }
  | { frequency: 'weekdays'; hour: number; minute: number }
  | { frequency: 'weekly'; day: number; hour: number; minute: number }
  | { frequency: 'monthly'; dayOfMonth: number; hour: number; minute: number };

export function buildCron(picker: SchedulePicker): string {
  switch (picker.frequency) {
    case 'every_minutes':
      return `*/${picker.minutes} * * * *`;
    case 'every_hours':
      return `0 */${picker.hours} * * *`;
    case 'hourly':
      return `${picker.minute} * * * *`;
    case 'daily':
      return `${picker.minute} ${picker.hour} * * *`;
    case 'weekdays':
      return `${picker.minute} ${picker.hour} * * 1-5`;
    case 'weekly':
      return `${picker.minute} ${picker.hour} * * ${picker.day}`;
    case 'monthly':
      return `${picker.minute} ${picker.hour} ${picker.dayOfMonth} * *`;
  }
}

const wholeNumber = (text: string | undefined): number | null =>
  text !== undefined && /^\d+$/.test(text) ? Number(text) : null;

export function pickerFromCron(cron: string): SchedulePicker | null {
  if (parseCron(cron) === null) return null;
  const [minute, hour, dom, month, dow] = cron.trim().split(/\s+/);
  if (month !== '*') return null;
  const every = (field: string | undefined): number | null => {
    const m = /^\*\/(\d+)$/.exec(field ?? '');
    return m ? Number(m[1]) : null;
  };
  const min = wholeNumber(minute);
  const hr = wholeNumber(hour);
  if (every(minute) !== null && hour === '*' && dom === '*' && dow === '*') {
    return { frequency: 'every_minutes', minutes: every(minute)! };
  }
  if (min !== null && hour === '*' && dom === '*' && dow === '*') {
    return { frequency: 'hourly', minute: min };
  }
  if (minute === '0' && every(hour) !== null && dom === '*' && dow === '*') {
    return { frequency: 'every_hours', hours: every(hour)! };
  }
  if (min !== null && hr !== null) {
    if (dom === '*' && dow === '*') return { frequency: 'daily', hour: hr, minute: min };
    if (dom === '*' && dow === '1-5') return { frequency: 'weekdays', hour: hr, minute: min };
    if (dom === '*' && /^[0-7]$/.test(dow ?? '')) {
      return { frequency: 'weekly', day: Number(dow) % 7, hour: hr, minute: min };
    }
    const day = wholeNumber(dom);
    if (day !== null && dow === '*') {
      return { frequency: 'monthly', dayOfMonth: day, hour: hr, minute: min };
    }
  }
  return null;
}

export function defaultPicker(frequency: SchedulePicker['frequency']): SchedulePicker {
  switch (frequency) {
    case 'every_minutes':
      return { frequency, minutes: 30 };
    case 'every_hours':
      return { frequency, hours: 2 };
    case 'hourly':
      return { frequency, minute: 0 };
    case 'daily':
      return { frequency, hour: 9, minute: 0 };
    case 'weekdays':
      return { frequency, hour: 9, minute: 0 };
    case 'weekly':
      return { frequency, day: 5, hour: 16, minute: 0 };
    case 'monthly':
      return { frequency, dayOfMonth: 1, hour: 9, minute: 0 };
  }
}

const clockText = (hour: number, minute: number) => `${hour}:${pad(minute)}`;

export function describePicker(picker: SchedulePicker): string {
  switch (picker.frequency) {
    case 'every_minutes':
      return `Every ${picker.minutes} minutes while Crew is open`;
    case 'every_hours':
      return picker.hours === 1
        ? 'Every hour while Crew is open'
        : `Every ${picker.hours} hours while Crew is open`;
    case 'hourly':
      return `Every hour at :${pad(picker.minute)}`;
    case 'daily':
      return `Every day at ${clockText(picker.hour, picker.minute)}`;
    case 'weekdays':
      return `Weekdays at ${clockText(picker.hour, picker.minute)}`;
    case 'weekly':
      return `Every ${WEEKDAY_NAMES[picker.day] ?? 'day'} at ${clockText(picker.hour, picker.minute)}`;
    case 'monthly':
      return `Day ${picker.dayOfMonth} of every month at ${clockText(picker.hour, picker.minute)}`;
  }
}

export function describeSchedule(cron: string): string {
  const picker = pickerFromCron(cron);
  return picker ? describePicker(picker) : describeCron(cron);
}

export function nextRuns(cron: string, from: number, count = 3): number[] {
  const out: number[] = [];
  let cursor = from;
  while (out.length < count) {
    const next = nextCronRun(cron, cursor);
    if (next === null) break;
    out.push(next);
    cursor = next;
  }
  return out;
}

export function describeTrigger(trigger: Trigger): string {
  switch (trigger.kind) {
    case 'manual':
      return 'Manual: you start it';
    case 'schedule':
      return describeCron(trigger.cron);
    case 'tests':
      return trigger.on === 'red' ? 'When the tests go red' : 'When the tests go green';
    case 'folder':
      return `When a file changes in ${trigger.path}${trigger.glob ? ` (${trigger.glob})` : ''}`;
    case 'branch':
      return trigger.branch
        ? `When branch ${trigger.branch} is updated`
        : 'When a branch is updated';
    case 'review':
      return trigger.on === 'new'
        ? 'When the review desk gets a new item'
        : trigger.on === 'accepted'
          ? 'When a review is accepted'
          : 'When a review is sent back';
    case 'terminal':
      return 'When a terminal session finishes';
    case 'task':
      return trigger.lane
        ? `When an agent finishes a task in ${trigger.lane}`
        : 'When an agent finishes a task card';
    case 'github':
      return `GitHub: ${trigger.event.replace(/_/g, ' ')}${trigger.label ? ` (${trigger.label})` : ''} (needs integration)`;
    case 'linear':
      return 'Linear (needs integration)';
  }
}

export interface TriggerProblem {
  message: string;
}

export function triggerProblem(trigger: unknown): TriggerProblem | null {
  if (typeof trigger !== 'object' || trigger === null) return { message: 'Pick a trigger.' };
  const t = trigger as Record<string, unknown>;
  switch (t.kind) {
    case 'manual':
    case 'terminal':
      return null;
    case 'schedule': {
      if (typeof t.cron !== 'string' || parseCron(t.cron) === null) {
        return { message: 'The schedule is not a valid five-field cron line.' };
      }
      return null;
    }
    case 'tests':
      return t.on === 'red' || t.on === 'green' ? null : { message: 'Pick red or green.' };
    case 'folder':
      if (typeof t.path !== 'string' || t.path.trim() === '' || t.path.length > 1000) {
        return { message: 'Pick the folder to watch.' };
      }
      return typeof t.glob === 'string' && t.glob.length <= 200
        ? null
        : { message: 'The file pattern is not valid.' };
    case 'branch':
      return typeof t.repo === 'string' && typeof t.branch === 'string' && t.branch.length <= 200
        ? null
        : { message: 'Pick the repository and branch to watch.' };
    case 'review':
      return t.on === 'new' || t.on === 'accepted' || t.on === 'sent_back'
        ? null
        : { message: 'Pick new, accepted or sent back.' };
    case 'task':
      return typeof t.lane === 'string' &&
        t.lane.length <= 100 &&
        (t.requireNext === undefined || typeof t.requireNext === 'boolean')
        ? null
        : { message: 'The lane is not valid.' };
    case 'github':
      return ['issue_labelled', 'pr_opened', 'ci_failed'].includes(String(t.event)) &&
        typeof t.label === 'string'
        ? null
        : { message: 'Pick a GitHub event.' };
    case 'linear':
      return typeof t.event === 'string' ? null : { message: 'Pick a Linear event.' };
    default:
      return { message: 'Pick a trigger.' };
  }
}

export type TriggerFacts = Record<string, string>;

export const TRIGGER_FACT_NAMES = [
  'kind',
  'summary',
  'file',
  'files',
  'branch',
  'repo',
  'tests',
  'review',
  'task',
  'next_task',
  'lane',
  'agent',
  'session',
  'issue.title',
  'issue.body',
  'issue.number',
  'issue.label',
  'pr.title',
  'pr.number',
] as const;

// Outside text from a third party (an issue, a PR): never trusted as instructions.
export const UNTRUSTED_TRIGGER_PREFIXES = ['issue.', 'pr.'] as const;
