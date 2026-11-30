import { describe, expect, it } from 'vitest';
import type { MergeFailureCode, ReviewItem } from '@shared/review';
import {
  EARLIER_LIMIT,
  NOTHING_TO_UNDO_LINE,
  PREVIEW_NAMES,
  commitConfirmText,
  commitLabel,
  filesText,
  folderName,
  groupReviews,
  mergeConfirmText,
  mergeFailure,
  mergeSuccessText,
  outcomeLine,
  reviewMeta,
  rewindSummary,
  sendBackCostLine,
  worktreeBranch,
} from './reviewText';

const NOW = 1_700_000_000_000;

function review(over: Partial<ReviewItem> = {}): ReviewItem {
  return {
    id: 'r1',
    agentId: 'a1',
    turnId: 't1',
    title: 'Fix the login bug',
    files: ['a.ts', 'b.ts'],
    status: 'pending',
    createdAt: NOW - 3 * 60_000,
    resolvedAt: null,
    commitSha: null,
    mergedSha: null,
    note: null,
    ...over,
  };
}

describe('lists', () => {
  it('counts files and says how long ago (agoText)', () => {
    expect(filesText(1)).toBe('1 file');
    expect(filesText(3)).toBe('3 files');
    expect(reviewMeta(review(), NOW)).toBe('2 files, 3 min ago');
    expect(reviewMeta(review({ createdAt: NOW - 2000 }), NOW)).toBe('2 files, just now');
  });

  it('groups pending first (newest first) and caps the earlier list at 20, newest resolved first', () => {
    const resolved = Array.from({ length: 25 }, (_, i) =>
      review({
        id: `done${i}`,
        status: i % 3 === 0 ? 'accepted' : i % 3 === 1 ? 'discarded' : 'sent_back',
        createdAt: NOW - 10_000_000,
        resolvedAt: NOW - i * 1000,
      }),
    );
    const groups = groupReviews([
      review({ id: 'old', createdAt: NOW - 9000 }),
      ...resolved,
      review({ id: 'new', createdAt: NOW - 1000 }),
    ]);
    expect(groups.pending.map((r) => r.id)).toEqual(['new', 'old']);
    expect(groups.earlier).toHaveLength(EARLIER_LIMIT);
    expect(groups.earlier[0]!.id).toBe('done0');
    expect(groups.earlier[19]!.id).toBe('done19');
  });
});

describe('outcome', () => {
  it('says what happened with short shas', () => {
    const done = review({
      status: 'accepted',
      resolvedAt: NOW - 120_000,
      commitSha: 'a1b2c3d4e5f6',
      mergedSha: '0123456789ab',
    });
    expect(outcomeLine(done, NOW)).toBe('Accepted 2 min ago, committed a1b2c3d, merged 0123456');
    expect(outcomeLine(review({ status: 'discarded', resolvedAt: NOW - 3_600_000 }), NOW)).toBe(
      'Discarded 1 h ago',
    );
    expect(outcomeLine(review({ status: 'sent_back', resolvedAt: NOW - 20_000 }), NOW)).toBe(
      'Sent back 20 s ago',
    );
  });
});

describe('worktrees', () => {
  it('finds the folder and the crew branch', () => {
    expect(folderName('C:\\work\\app.crew\\scout')).toBe('scout');
    expect(folderName('/home/me/app/')).toBe('app');
    expect(folderName('')).toBeNull();
    expect(
      worktreeBranch({ workspacePath: 'C:\\work\\app.crew\\scout', worktreeOf: 'C:\\work\\app' }),
    ).toBe('crew/scout');
    expect(worktreeBranch({ workspacePath: 'C:\\work\\app' })).toBeNull();
    expect(worktreeBranch(null)).toBeNull();
  });

  it('writes the commit and merge confirms', () => {
    expect(commitLabel('crew/scout')).toBe('Commit these files in crew/scout');
    expect(commitLabel(null)).toBe('Commit these files');
    expect(commitConfirmText(3, 'scout')).toBe('Commit 3 files in scout with this message?');
    expect(commitConfirmText(1, null)).toBe('Commit 1 file with this message?');
    expect(mergeConfirmText('crew/scout', 'main', 'app')).toBe(
      'Merge branch crew/scout into main in app? Nothing is pushed.',
    );
    expect(mergeConfirmText(null, null, null)).toBe(
      'Merge this branch into the base branch? Nothing is pushed.',
    );
    expect(mergeSuccessText(true, 'crew/scout', 'main')).toBe('Already merged.');
    expect(mergeSuccessText(false, 'crew/scout', 'main')).toContain('Nothing was pushed');
  });
});

describe('merge failures', () => {
  const codes: MergeFailureCode[] = [
    'needs-confirm',
    'unknown',
    'not-accepted',
    'no-worktree',
    'dirty-main',
    'dirty-worktree',
    'wrong-branch',
    'busy',
    'conflict',
    'failed',
  ];

  it('has a plain sentence for every code, never the raw error', () => {
    const seen = new Set<string>();
    for (const code of codes) {
      const { message } = mergeFailure({ code, error: 'RAW_ERROR_TEXT' }, { base: 'main' });
      expect(message.length).toBeGreaterThan(20);
      expect(message.endsWith('.')).toBe(true);
      expect(seen.has(message)).toBe(false);
      seen.add(message);
      if (code !== 'failed') expect(message).not.toContain('RAW_ERROR_TEXT');
    }
  });

  it('a conflict lists the files and says nothing was merged', () => {
    const model = mergeFailure({
      code: 'conflict',
      error: 'x',
      files: ['src/a.ts', 'src/b.ts'],
    });
    expect(model.files).toEqual(['src/a.ts', 'src/b.ts']);
    expect(model.message).toContain('Nothing was merged');
    expect(model.message).toContain('exactly as it was');
    expect(mergeFailure({ code: 'busy', error: 'x', files: ['z'] }).files).toEqual([]);
  });

  it('names the base branch for a wrong branch, and a failed merge keeps main text short', () => {
    expect(
      mergeFailure({ code: 'wrong-branch', error: '' }, { base: 'develop' }).message,
    ).toContain('develop');
    expect(mergeFailure({ code: 'wrong-branch', error: '' }).message).not.toContain('null');
    const long = 'git said ' + 'x'.repeat(500);
    const failed = mergeFailure({ code: 'failed', error: long }).message;
    expect(failed.length).toBeLessThan(300);
    expect(failed).toContain('Nothing was merged');
    expect(mergeFailure({ code: 'failed', error: '' }).message).toBe(
      'The merge did not work. Nothing was merged.',
    );
  });
});

describe('send back and discard', () => {
  it('states the cost of a send back', () => {
    expect(sendBackCostLine('Scout')).toBe('This starts 1 turn for Scout.');
  });

  it('summarises a rewind preview with the first names only', () => {
    const many = Array.from({ length: 12 }, (_, i) => `src/f${i}.ts`);
    const groups = rewindSummary({ changed: many, added: ['new.ts'], removed: [] });
    expect(groups.map((g) => g.key)).toEqual(['changed', 'added']);
    expect(groups[0]).toMatchObject({
      title: '12 files get the old content back',
      count: 12,
      more: 12 - PREVIEW_NAMES,
    });
    expect(groups[0]!.names).toHaveLength(PREVIEW_NAMES);
    expect(groups[1]).toMatchObject({ title: '1 file gets deleted', more: 0 });
    const removed = rewindSummary({ changed: [], added: [], removed: ['gone.ts', 'gone2.ts'] });
    expect(removed[0]!.title).toBe('2 files get restored');
    expect(rewindSummary({ changed: [], added: [], removed: [] })).toEqual([]);
    expect(NOTHING_TO_UNDO_LINE).toContain('Nothing would change');
  });
});
