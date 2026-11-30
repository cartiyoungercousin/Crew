import { EARN_REASONS, RULES, type LedgerEntry, type LedgerReason } from '@shared/home/economy';
import { capitalize, ellipsize, signed } from './format';

// One term of a receipt's sum. `label` is short ("files"); `detail` keeps the original ("3 files").
export interface ReceiptPart {
  amount: number;
  label: string;
  detail: string;
}

export type ReceiptKind = 'earn' | 'spend' | 'credit';

export interface Receipt {
  id: string;
  ts: number;
  day: string;
  agentId: string | null;
  reason: LedgerReason;
  kind: ReceiptKind;
  title: string;
  parts: ReceiptPart[];
  total: number;
  note: string | null;
}

export interface ReceiptContext {
  agentName: (agentId: string) => string | null;
  taskTitle: (entry: LedgerEntry) => string | null;
}

export const TITLE_MAX = 48;

const NO_NAME = 'An agent';

function who(entry: LedgerEntry, ctx: ReceiptContext): string | null {
  return entry.agentId ? ctx.agentName(entry.agentId) : null;
}

/** The sentence for a row, by reason */
function titleFor(entry: LedgerEntry, ctx: ReceiptContext): string {
  const name = who(entry, ctx);
  const label = entry.breakdown[0]?.label ?? '';
  switch (entry.reason) {
    case 'turn_done': {
      const task = ctx.taskTitle(entry);
      return `${name ?? NO_NAME} finished ${task ? ellipsize(task, TITLE_MAX) : 'a task'}`;
    }
    case 'daily_first':
      return 'First brew of the day';
    case 'tests_green':
      return `${name ?? NO_NAME} got the tests passing`;
    case 'review_accepted':
      return name ? `You accepted ${name}’s review` : 'You accepted a review';
    case 'approval_quick':
      return name ? `You answered ${name}’s request` : 'You answered a request';
    case 'handoff_delivered':
      return `${name ?? NO_NAME} picked up a handoff`;
    case 'workflow_done':
      return 'A workflow run finished';
    case 'achievement':
      return `Achievement: ${label}`;
    case 'purchase':
      return label ? `Bought ${label}` : 'A purchase';
    case 'tier_upgrade':
    case 'room_expansion':
    case 'refund':
      return label || 'House';
  }
}

function partLabel(label: string, index: number): string {
  const count = /^(\d+) (files?|commands?)$/.exec(label);
  if (count) return count[2]!.replace(/s$/, '') + (count[1] === '1' ? '' : 's');
  if (/^Comfort \+\d+%$/.test(label)) return 'comfort';
  if (label === 'Busy day (half)') return 'busy day';
  if (label === 'First task today') return 'first task';
  if (/^\d+-day streak$/.test(label)) return 'streak';
  // The first line of a one-line receipt is the receipt itself ("Done", "Tests green", "Review
  // accepted")
  if (index === 0) return '';
  return label.toLowerCase();
}

function noteFor(entry: LedgerEntry): string | null {
  if (entry.breakdown.some((l) => l.label === 'Busy day (half)')) {
    return `A busy day: after ${RULES.softCapTurns} finished tasks, task rewards count half until midnight.`;
  }
  return null;
}

export function formatReceipt(entry: LedgerEntry, ctx: ReceiptContext): Receipt {
  const kind: ReceiptKind = EARN_REASONS.includes(entry.reason)
    ? 'earn'
    : entry.reason === 'refund'
      ? 'credit'
      : 'spend';
  const parts: ReceiptPart[] =
    kind === 'spend' || kind === 'credit'
      ? []
      : entry.breakdown.map((line, i) => ({
          amount: line.amount,
          label: partLabel(line.label, i),
          detail: line.label,
        }));
  return {
    id: entry.id,
    ts: entry.ts,
    day: entry.day,
    agentId: entry.agentId,
    reason: entry.reason,
    kind,
    title: titleFor(entry, ctx),
    parts,
    total: entry.amount,
    note: noteFor(entry),
  };
}

export function receiptTerms(receipt: Receipt): string {
  if (receipt.parts.length <= 1) return '';
  return receipt.parts
    .map((p) => (p.label ? `${signed(p.amount)} ${p.label}` : signed(p.amount)))
    .join(' ');
}

/** The sum as text: "+10 +6 files +2 commands = +18" (a lone term is just "+10") */
export function receiptSum(receipt: Receipt): string {
  const terms = receiptTerms(receipt);
  return terms === '' ? signed(receipt.total) : `${terms} = ${signed(receipt.total)}`;
}

// The whole receipt as one line (the tooltip, the screen-reader label and the tests).
export function receiptText(receipt: Receipt): string {
  return `${receipt.title} · ${receiptSum(receipt)}`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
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
] as const;

function utcDay(day: string): Date {
  return new Date(`${day}T12:00:00Z`);
}

export function previousDay(day: string): string {
  const d = utcDay(day);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** "Today", "Yesterday", else "Mon 16 Nov" */
export function dayHeading(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === previousDay(today)) return 'Yesterday';
  const d = utcDay(day);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export interface ReceiptGroup {
  /** The agent id, "office" (earnings without an agent) or "spending" */
  key: string;
  agentId: string | null;
  name: string;
  subtotal: number;
  rows: Receipt[];
}

export interface DayGroup {
  day: string;
  heading: string;
  earned: number;
  spent: number;
  groups: ReceiptGroup[];
}

export function groupReceipts(
  receipts: readonly Receipt[],
  today: string,
  agentName: (agentId: string) => string | null,
): DayGroup[] {
  const days = new Map<string, Receipt[]>();
  for (const r of receipts) {
    const list = days.get(r.day);
    if (list) list.push(r);
    else days.set(r.day, [r]);
  }
  const out: DayGroup[] = [];
  for (const day of [...days.keys()].sort().reverse()) {
    const rows = [...days.get(day)!].sort((a, b) => b.ts - a.ts);
    const groups = new Map<string, ReceiptGroup>();
    let earned = 0;
    let spent = 0;
    for (const r of rows) {
      if (r.kind === 'earn') earned += r.total;
      if (r.kind === 'spend') spent += -r.total;
      const key =
        r.kind !== 'earn'
          ? 'spending'
          : r.agentId && r.reason !== 'achievement'
            ? r.agentId
            : 'office';
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          agentId: key === 'office' || key === 'spending' ? null : key,
          name:
            key === 'spending'
              ? 'Spending'
              : key === 'office'
                ? 'Office'
                : (agentName(key) ?? 'Former agent'),
          subtotal: 0,
          rows: [],
        };
        groups.set(key, group);
      }
      group.subtotal += key === 'spending' ? -r.total : r.total;
      group.rows.push(r);
    }
    const rank = (g: ReceiptGroup): number =>
      g.key === 'spending' ? 2 : g.key === 'office' ? 1 : 0;
    const ordered = [...groups.values()].sort(
      (a, b) => rank(a) - rank(b) || b.rows[0]!.ts - a.rows[0]!.ts,
    );
    out.push({ day, heading: dayHeading(day, today), earned, spent, groups: ordered });
  }
  return out;
}

export function earnedOn(entries: readonly LedgerEntry[], day: string): number {
  let sum = 0;
  for (const e of entries) {
    if (e.day === day && e.currency === 'beans' && e.amount > 0 && EARN_REASONS.includes(e.reason))
      sum += e.amount;
  }
  return sum;
}

export interface StreakInfo {
  days: number;
  /** Today's first brew has been paid */
  doneToday: boolean;
  nextBonus: number;
}

function firstBrewPays(days: number): number {
  return RULES.dailyFirst + Math.min(RULES.streakMaxExtra, (days - 1) * RULES.streakStep);
}

export function streakInfo(entries: readonly LedgerEntry[], today: string): StreakInfo | null {
  let latest: LedgerEntry | null = null;
  for (const e of entries) {
    if (e.reason === 'daily_first' && (!latest || e.ts > latest.ts)) latest = e;
  }
  if (!latest) return null;
  const match = latest.breakdown.map((l) => /^(\d+)-day streak$/.exec(l.label)).find((m) => m);
  const days = match ? Number(match[1]) : 1;
  if (latest.day === today) {
    return { days, doneToday: true, nextBonus: firstBrewPays(days + 1) };
  }
  if (latest.day === previousDay(today)) {
    return { days, doneToday: false, nextBonus: firstBrewPays(days + 1) };
  }
  return { days: 0, doneToday: false, nextBonus: firstBrewPays(1) };
}

export function shortDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// "2:14 pm" in the machine's time zone.
export function clockTime(ts: number): string {
  const d = new Date(ts);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}

export function upkeepSentence(
  upkeep: { day: string; tokens: number; line: string } | null,
  today: string,
): string | null {
  if (!upkeep) return null;
  const when = upkeep.day === today ? 'today' : dayHeading(upkeep.day, today).toLowerCase();
  if (upkeep.tokens <= 0) return `The office hasn’t had any coffee yet ${when}.`;
  return `${capitalize(upkeep.line)} ${when}.`;
}

export function streakText(streak: StreakInfo | null): string | null {
  if (!streak) return null;
  if (streak.doneToday) {
    return streak.days >= 2
      ? `Day ${streak.days} in a row. Tomorrow’s first brew pays ${streak.nextBonus}.`
      : `First brew done. Tomorrow’s pays ${streak.nextBonus}.`;
  }
  return streak.days >= 1
    ? `${streak.days} ${streak.days === 1 ? 'day' : 'days'} in a row. Today’s first brew pays ${streak.nextBonus}.`
    : `Today’s first brew pays ${streak.nextBonus}.`;
}
