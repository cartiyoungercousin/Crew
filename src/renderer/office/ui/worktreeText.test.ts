import { describe, expect, it } from 'vitest';
import type { ProjectInfo, RemoveWorktreeResult, WorktreeInfo } from '@shared/git';
import {
  DIRTY_TEXT,
  findWorktree,
  ownBranchRow,
  removeBlockedReason,
  removeCopy,
  removeOutcomeText,
} from './worktreeText';

const wt = (path: string, over: Partial<WorktreeInfo> = {}): WorktreeInfo => ({
  path,
  branch: 'crew/scout',
  head: 'abc',
  isMain: false,
  detached: false,
  locked: false,
  prunable: false,
  crewManaged: true,
  ...over,
});

describe('findWorktree', () => {
  const list = [
    wt('C:/p/app', { isMain: true, crewManaged: false, branch: 'main' }),
    wt('C:/p/app.crew/scout'),
    wt('C:/p/app.crew/mira', { branch: 'crew/mira' }),
  ];
  it('matches the agent folder with either slash and any letter case', () => {
    expect(findWorktree(list, 'c:\\P\\App.crew\\Scout')?.branch).toBe('crew/scout');
    expect(findWorktree(list, 'C:/p/app.crew/mira/')?.branch).toBe('crew/mira');
  });
  it('matches a monorepo subfolder inside the worktree', () => {
    expect(findWorktree(list, 'C:\\p\\app.crew\\scout\\packages\\web')?.path).toBe(
      'C:/p/app.crew/scout',
    );
  });
  it('never matches a sibling that merely starts the same way, or the main checkout', () => {
    expect(findWorktree(list, 'C:/p/app.crew/scout-2')).toBeNull();
    expect(findWorktree(list, 'C:/p/app')).toBeNull();
    expect(findWorktree([], 'C:/p/app.crew/scout')).toBeNull();
  });
});

describe('removeCopy', () => {
  it('names the folder, the branch and the agent', () => {
    const copy = removeCopy({
      agentName: 'Scout',
      path: 'C:/p/app.crew/scout',
      branch: 'crew/scout',
      deleteBranch: false,
    });
    expect(copy.folder).toContain('C:/p/app.crew/scout');
    expect(copy.branch).toContain('stays');
    expect(copy.agent).toContain('Scout');
  });
  it('says the branch is deleted only when merged', () => {
    const copy = removeCopy({ agentName: 'S', path: 'p', branch: 'crew/s', deleteBranch: true });
    expect(copy.branch).toMatch(/only if everything on it is merged/);
  });
  it('copes with a detached worktree', () => {
    expect(
      removeCopy({ agentName: 'S', path: 'p', branch: null, deleteBranch: true }).branch,
    ).toMatch(/no branch/);
  });
});

describe('removeOutcomeText', () => {
  const fail = (code: Extract<RemoveWorktreeResult, { ok: false }>['code'], error = 'x') =>
    removeOutcomeText({ ok: false, code, error });
  it('says something plain for every refusal', () => {
    for (const code of [
      'bad-request',
      'needs-confirm',
      'not-found',
      'not-crew',
      'dirty',
      'locked',
      'failed',
    ] as const) {
      const text = fail(code);
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toMatch(/not-found|not-crew|needs-confirm|bad-request/);
    }
    expect(fail('dirty')).toBe(DIRTY_TEXT);
    expect(fail('failed', 'permission denied')).toContain('permission denied');
    expect(fail('locked')).toMatch(/unlock/);
  });
  it('reports success with and without the branch', () => {
    expect(removeOutcomeText({ ok: true, branchDeleted: true })).toMatch(/branch were removed/);
    expect(removeOutcomeText({ ok: true, branchDeleted: false })).toMatch(/still there/);
    expect(
      removeOutcomeText({
        ok: true,
        branchDeleted: false,
        branchNote: 'The branch was kept: not merged.',
      }),
    ).toBe('The folder was removed. The branch was kept: not merged.');
  });
});

describe('removeBlockedReason', () => {
  const ok = { busy: false, found: true, crewManaged: true, locked: false };
  it('allows a normal removal', () => {
    expect(removeBlockedReason(ok)).toBeNull();
  });
  it('explains each block', () => {
    expect(removeBlockedReason({ ...ok, busy: true })).toMatch(/Stop/);
    expect(removeBlockedReason({ ...ok, found: false })).toMatch(/could not find/);
    expect(removeBlockedReason({ ...ok, crewManaged: false })).toMatch(/Only folders Crew made/);
    expect(removeBlockedReason({ ...ok, locked: true })).toMatch(/locked/);
  });
});

describe('ownBranchRow', () => {
  const repo: ProjectInfo = {
    gitAvailable: true,
    isRepo: true,
    hasCommits: true,
    clean: true,
    plan: { path: 'C:/p/app.crew/scout', branch: 'crew/scout' },
  };
  it('is hidden for the practice engine, no answer yet, and non-repositories', () => {
    expect(ownBranchRow(false, repo).show).toBe(false);
    expect(ownBranchRow(true, null).show).toBe(false);
    expect(ownBranchRow(true, { gitAvailable: true, isRepo: false }).show).toBe(false);
    expect(ownBranchRow(true, { gitAvailable: false, isRepo: false }).show).toBe(false);
  });
  it('shows the branch and folder for a repository', () => {
    const row = ownBranchRow(true, repo);
    expect(row.show).toBe(true);
    expect(row.disabledReason).toBeNull();
    expect(row.details).toContain('crew/scout');
    expect(row.details).toContain('C:/p/app.crew/scout');
    expect(row.details).not.toMatch(/Uncommitted/);
  });
  it('warns that uncommitted work is not copied', () => {
    expect(ownBranchRow(true, { ...repo, clean: false }).details).toMatch(
      /Uncommitted work in your project is not copied/,
    );
  });
  it('is disabled for a repository with no commits', () => {
    const row = ownBranchRow(true, { gitAvailable: true, isRepo: true, hasCommits: false });
    expect(row.show).toBe(true);
    expect(row.disabledReason).toMatch(/no commits/);
  });
});
