import { describe, expect, it } from 'vitest';
import type { DashRow, NeedsItem } from '@shared/dashboard';
import {
  approvalToolText,
  branchText,
  filesText,
  groupSummary,
  needsHeadline,
  rowLabel,
  stateTimeLabel,
  turnsText,
  turnTimeText,
} from './dashboardText';

const row = (over: Partial<DashRow> = {}): DashRow =>
  ({
    name: 'Scout',
    role: 'Researcher',
    terminal: false,
    statusText: 'Working',
    activity: 'Editing src/auth.ts',
    busy: true,
    filesChanged: [],
    timing: { stateSince: null, turnStartedAt: null, turnEndedAt: null },
    ...over,
  }) as DashRow;

const need = (kind: NeedsItem['kind'], over: Partial<NeedsItem> = {}): NeedsItem => ({
  id: `${kind}:${Math.random()}`,
  kind,
  agentId: 'a',
  name: 'Scout',
  color: '#fff',
  terminal: false,
  roomName: 'Site',
  since: 1,
  summary: 's',
  ...over,
});

describe('dashboard wording', () => {
  it('groupSummary leaves out what is zero and says "need" for more than one', () => {
    expect(groupSummary({ agents: 1, working: 0, needsYou: 0, resting: 1 })).toBe('1 agent');
    expect(groupSummary({ agents: 4, working: 2, needsYou: 1, resting: 1 })).toBe(
      '4 agents · 2 working · 1 needs you',
    );
    expect(groupSummary({ agents: 5, working: 0, needsYou: 3, resting: 2 })).toBe(
      '5 agents · 3 need you',
    );
  });

  it('the timer tooltip says what it counts, for every status', () => {
    for (const s of [
      'waiting',
      'working',
      'thinking',
      'error',
      'blocked',
      'done',
      'idle',
    ] as const) {
      expect(stateTimeLabel(s).length).toBeGreaterThan(10);
    }
    expect(stateTimeLabel('waiting')).toBe('How long it has waited for you');
  });

  it('turn time: live while it runs, the length of the last turn after, nothing when unknown', () => {
    const timing = { stateSince: null, turnStartedAt: 1000, turnEndedAt: null };
    expect(turnTimeText(row({ busy: true, timing }), 1000 + 125_000)).toBe('Turn 2:05');
    const ended = { stateSince: null, turnStartedAt: 1000, turnEndedAt: 1000 + 252_000 };
    expect(turnTimeText(row({ busy: false, timing: ended }), 9_999_999)).toBe('Last turn 4:12');
    expect(turnTimeText(row({ busy: false, timing }), 5000)).toBeNull();
    expect(
      turnTimeText(row({ timing: { stateSince: 1, turnStartedAt: null, turnEndedAt: null } }), 5),
    ).toBeNull();
  });

  it('files, turns and branch', () => {
    expect(filesText(row())).toBe('No files changed');
    expect(filesText(row({ filesChanged: ['a'] }))).toBe('1 file changed');
    expect(filesText(row({ filesChanged: ['a', 'b', 'c'] }))).toBe('3 files changed');
    expect(turnsText({ count: 1, atLeast: false })).toBe('1 turn today');
    expect(turnsText({ count: 0, atLeast: false })).toBe('0 turns today');
    expect(turnsText({ count: 40, atLeast: true })).toBe('At least 40 turns today');
    expect(branchText({ baseBranch: 'main', folder: 'x' })).toBe('Own branch from main');
    expect(branchText({ baseBranch: null, folder: 'x' })).toBe('Own branch');
  });

  it('the row label carries status and activity in words, and names a terminal session', () => {
    expect(rowLabel(row())).toBe('Scout, Researcher. Working. Editing src/auth.ts.');
    expect(rowLabel(row({ terminal: true, role: '' }))).toBe(
      'Scout, terminal session. Working. Editing src/auth.ts.',
    );
  });

  it('the Needs you note counts each kind (the badge carries the total)', () => {
    expect(needsHeadline([])).toBe('Nothing is waiting for you');
    expect(needsHeadline([need('approval')])).toBe('1 approval');
    expect(needsHeadline([need('approval'), need('approval'), need('error'), need('review')])).toBe(
      '2 approvals, 1 error, 1 review',
    );
  });

  it('an approval says its tool, and that it came from a terminal session', () => {
    expect(approvalToolText(need('approval', { tool: 'Bash' }))).toBe('Bash');
    expect(approvalToolText(need('approval', { tool: 'Edit', terminal: true }))).toBe(
      'Edit · terminal session',
    );
  });
});
