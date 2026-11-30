import { describe, expect, it } from 'vitest';
import type { ReviewDiffResult, ReviewItem } from '@shared/review';
import { makeFactsProvider } from './runFacts';

const item = (id: string, agentId: string, turnId: string): ReviewItem => ({
  id,
  agentId,
  turnId,
  title: 't',
  files: [],
  status: 'pending',
  createdAt: 1,
  resolvedAt: null,
  commitSha: null,
  mergedSha: null,
  note: null,
});

const diff: ReviewDiffResult = {
  ok: true,
  text: '--- a\n+++ b',
  files: [
    { path: 'a.ts', status: 'modified', binary: false, additions: 10, deletions: 2 },
    { path: 'b.png', status: 'added', binary: true, additions: null, deletions: null },
  ],
  truncated: false,
  omitted: [],
  live: false,
};

describe('the run-context facts from the review desk and git', () => {
  it("reads the stat of the turn's diff once its review item exists (waiting a moment for it)", async () => {
    let list: ReviewItem[] = [];
    let sleeps = 0;
    const provider = makeFactsProvider({
      reviews: { list: () => list, getDiff: () => Promise.resolve(diff) },
      branchOf: () => Promise.resolve('feat/x'),
      sleep: () => {
        sleeps++;
        if (sleeps === 2) list = [item('r1', 'a1', 't1')];
        return Promise.resolve();
      },
    });
    expect(await provider.diff?.('a1', 't1', ['a.ts'])).toEqual({
      diff: '--- a\n+++ b',
      files: 2,
      added: 10,
      removed: 2,
    });
    expect(sleeps).toBe(2);
    expect(await provider.branch?.('/ws')).toBe('feat/x');
  });

  it('gives up with null when no review item shows up or the diff is unavailable', async () => {
    const none = makeFactsProvider({
      reviews: { list: () => [], getDiff: () => Promise.resolve(diff) },
      branchOf: () => Promise.resolve(null),
      sleep: () => Promise.resolve(),
    });
    expect(await none.diff?.('a1', 't1', [])).toBeNull();
    expect(await none.branch?.('/ws')).toBeNull();
    const failed = makeFactsProvider({
      reviews: {
        list: () => [item('r1', 'a1', 't1')],
        getDiff: () => Promise.resolve({ ok: false, error: 'no snapshot' }),
      },
      branchOf: () => Promise.resolve(null),
      sleep: () => Promise.resolve(),
    });
    expect(await failed.diff?.('a1', 't1', [])).toBeNull();
  });

  it('matches the review by agent AND turn', async () => {
    const provider = makeFactsProvider({
      reviews: {
        list: () => [item('r1', 'a1', 't9'), item('r2', 'a2', 't1')],
        getDiff: () => Promise.resolve(diff),
      },
      branchOf: () => Promise.resolve(null),
      sleep: () => Promise.resolve(),
    });
    expect(await provider.diff?.('a1', 't1', [])).toBeNull();
  });
});
