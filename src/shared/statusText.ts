// "Copy status": a plain-text snapshot of every agent right now, to paste into a chat or a standup

import { formatSpan, type DashRow, type Dashboard } from './dashboard';

export const STATUS_TEXT_MAX = 4000;

const oneLine = (s: string): string =>
  s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.\s]+$/, '');

function rowLine(row: DashRow, now: number): string {
  const parts = [`${oneLine(row.statusText)}.`];
  const activity = oneLine(row.activity);
  if (activity && activity.toLowerCase() !== oneLine(row.statusText).toLowerCase()) {
    parts.push(`${activity}.`);
  }
  if (row.steps && row.steps.total > 0) parts.push(`${row.steps.done}/${row.steps.total} steps.`);
  if ((row.status === 'waiting' || row.approvals.length > 0) && row.timing.stateSince !== null) {
    parts.push(`Waiting for ${formatSpan(now - row.timing.stateSince)}.`);
  }
  const n = row.filesChanged.length;
  if (n > 0) parts.push(`${n} file${n === 1 ? '' : 's'} changed.`);
  return `- ${oneLine(row.name)} (${oneLine(row.engine)}): ${parts.join(' ')}`;
}

export function statusText(dashboard: Pick<Dashboard, 'groups'>, now: number): string {
  const blocks: string[] = [];
  for (const group of dashboard.groups) {
    if (group.rows.length === 0) continue;
    const n = group.rows.length;
    const head = `${oneLine(group.name)} - ${n} agent${n === 1 ? '' : 's'}`;
    blocks.push([head, ...group.rows.map((r) => rowLine(r, now))].join('\n'));
  }
  if (blocks.length === 0) return 'No agents right now.';
  const text = blocks.join('\n\n');
  if (text.length <= STATUS_TEXT_MAX) return text;
  const note = '\n... (shortened)';
  return text.slice(0, STATUS_TEXT_MAX - note.length).replace(/\s+\S*$/, '') + note;
}
