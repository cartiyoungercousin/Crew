// The words around the Dashboard's numbers: pure, so the page and its tests say the same thing.

import {
  formatSpan,
  type DashRow,
  type DashStatus,
  type GroupCounts,
  type NeedsItem,
} from '@shared/dashboard';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function groupSummary(counts: GroupCounts): string {
  const parts = [plural(counts.agents, 'agent', 'agents')];
  if ((counts.helpers ?? 0) > 0) parts.push(plural(counts.helpers ?? 0, 'helper', 'helpers'));
  if (counts.working > 0) parts.push(`${counts.working} working`);
  if (counts.needsYou > 0)
    parts.push(`${counts.needsYou} ${counts.needsYou === 1 ? 'needs' : 'need'} you`);
  return parts.join(' · ');
}

// What the timer beside a status counts, for its tooltip ("How long it has waited for you").
export function stateTimeLabel(status: DashStatus): string {
  switch (status) {
    case 'waiting':
      return 'How long it has waited for you';
    case 'working':
      return 'How long it has been working';
    case 'thinking':
      return 'How long it has been thinking';
    case 'error':
      return 'How long since it hit the error';
    case 'blocked':
      return 'How long since it was blocked';
    case 'done':
      return 'How long since it finished';
    default:
      return 'How long it has been idle';
  }
}

export function turnTimeText(row: DashRow, now: number): string | null {
  const { turnStartedAt, turnEndedAt } = row.timing;
  if (turnStartedAt === null) return null;
  if (row.busy) return `Turn ${formatSpan(now - turnStartedAt)}`;
  if (turnEndedAt !== null && turnEndedAt >= turnStartedAt) {
    return `Last turn ${formatSpan(turnEndedAt - turnStartedAt)}`;
  }
  return null;
}

export function filesText(row: DashRow): string {
  const n = row.filesChanged.length;
  return n === 0 ? 'No files changed' : plural(n, 'file changed', 'files changed');
}

export function turnsText(turns: DashRow['turnsToday']): string {
  const word = turns.count === 1 && !turns.atLeast ? 'turn' : 'turns';
  return `${turns.atLeast ? 'At least ' : ''}${turns.count} ${word} today`;
}

export function branchText(isolated: NonNullable<DashRow['isolated']>): string {
  return isolated.baseBranch ? `Own branch from ${isolated.baseBranch}` : 'Own branch';
}

// The row's whole state in one sentence, for screen readers ("Scout, Researcher.
export function rowLabel(row: DashRow): string {
  const who = row.role.trim() !== '' ? `${row.name}, ${row.role}` : row.name;
  return `${who}${row.terminal ? ', terminal session' : ''}. ${row.statusText}. ${row.activity}.`;
}

export function needsHeadline(items: readonly NeedsItem[]): string {
  if (items.length === 0) return 'Nothing is waiting for you';
  const count = (kind: NeedsItem['kind']) => items.filter((i) => i.kind === kind).length;
  const parts: string[] = [];
  const approvals = count('approval');
  const errors = count('error');
  const reviews = count('review');
  const offTrack = count('offtrack');
  if (approvals > 0) parts.push(plural(approvals, 'approval', 'approvals'));
  const terminals = count('terminal');
  if (terminals > 0) parts.push(`${terminals} waiting in a terminal`);
  if (errors > 0) parts.push(plural(errors, 'error', 'errors'));
  if (offTrack > 0) parts.push(`${offTrack} off track`);
  if (reviews > 0) parts.push(plural(reviews, 'review', 'reviews'));
  return parts.join(', ');
}

// The "tool" shown next to an approval's short target ("Bash", "Edit"); a terminal session's
// request says so
export function approvalToolText(item: NeedsItem): string {
  return `${item.tool ?? ''}${item.terminal ? ' · terminal session' : ''}`.trim();
}
