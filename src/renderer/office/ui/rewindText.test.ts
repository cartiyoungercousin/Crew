import { describe, expect, it } from 'vitest';
import type { SnapshotInfo } from '@shared/git';
import {
  MAX_LISTED,
  fileCountText,
  isSafetyTurn,
  pointTitle,
  previewGroups,
  previewIsEmpty,
  previewSummary,
  restorePoints,
  resultSummary,
  rewindBlockedReason,
  shortMessage,
} from './rewindText';

const snap = (over: Partial<SnapshotInfo> = {}): SnapshotInfo => ({
  id: 's1',
  agentId: 'a',
  turnId: 't1',
  ref: 'refs/crew/a/t1',
  createdAt: 100,
  fileCount: 12,
  warning: null,
  restorable: true,
  ...over,
});

describe('shortMessage', () => {
  it('uses the first non-empty line', () => {
    expect(shortMessage('\n\n  Fix the login  \nmore text')).toBe('Fix the login');
  });
  it('cuts a long line at a word with an ellipsis', () => {
    const long =
      'Please rewrite the whole settings dialog so that every row lines up and add tests for each one of them';
    const out = shortMessage(long, 40);
    expect(out.length).toBeLessThanOrEqual(40);
    expect(out.endsWith('…')).toBe(true);
  });
  it('is empty for nothing', () => {
    expect(shortMessage('')).toBe('');
  });
});

describe('pointTitle and restorePoints', () => {
  const messages = [
    { id: 't1:user', text: 'Add dark mode' },
    { id: 't1:assistant', text: 'Done' },
    { id: 't3:user', text: '' },
  ];
  it('finds the owner message of the turn', () => {
    expect(pointTitle('t1', messages)).toBe('Add dark mode');
  });
  it('has stand-ins', () => {
    expect(pointTitle('t3', messages)).toBe('A turn without a message');
    expect(pointTitle('t9', messages)).toBe('A turn without a message');
    expect(pointTitle('pre-rewind-abc-1', messages)).toBe('Safety copy from before a rewind');
    expect(isSafetyTurn('pre-rewind-x')).toBe(true);
    expect(isSafetyTurn('t1')).toBe(false);
  });
  it('lists only restorable points, newest first', () => {
    const points = restorePoints(
      [
        snap({ turnId: 'old', createdAt: 10 }),
        snap({ turnId: 't1', createdAt: 300 }),
        snap({ turnId: 'bad', createdAt: 500, restorable: false, ref: '' }),
        snap({ turnId: 'pre-rewind-1', createdAt: 200 }),
      ],
      messages,
    );
    expect(points.map((p) => p.turnId)).toEqual(['t1', 'pre-rewind-1', 'old']);
    expect(points[0]).toMatchObject({ title: 'Add dark mode', safety: false, fileCount: 12 });
    expect(points[1]!.safety).toBe(true);
  });
  it('does not change the input array', () => {
    const input = [snap({ turnId: 'a', createdAt: 1 }), snap({ turnId: 'b', createdAt: 2 })];
    restorePoints(input, []);
    expect(input.map((s) => s.turnId)).toEqual(['a', 'b']);
  });
});

describe('rewindBlockedReason', () => {
  it('explains why, in a fixed order', () => {
    expect(rewindBlockedReason({ busy: true, adapter: 'external', restorable: 0 })).toMatch(
      /Terminal/,
    );
    expect(rewindBlockedReason({ busy: true, adapter: 'claude-cli', restorable: 3 })).toBe(
      'Stop the current turn first.',
    );
    expect(rewindBlockedReason({ busy: false, adapter: 'claude-cli', restorable: 0 })).toMatch(
      /No restore points/,
    );
    expect(rewindBlockedReason({ busy: false, adapter: 'claude-cli', restorable: 2 })).toBeNull();
  });
});

describe('previewGroups', () => {
  it('names the three lists in plain words and skips empty ones', () => {
    const groups = previewGroups({ changed: ['a.ts'], added: [], removed: ['b.ts', 'c.ts'] });
    expect(groups.map((g) => [g.kind, g.heading, g.count])).toEqual([
      ['changed', 'These files get their old content back', 1],
      ['removed', 'These files come back', 2],
    ]);
  });
  it('lists created files as deleted', () => {
    const [g] = previewGroups({ changed: [], added: ['new.txt'], removed: [] });
    expect(g!.heading).toBe('These files get deleted (created since)');
  });
  it('caps a huge list and keeps the count', () => {
    const many = Array.from({ length: MAX_LISTED + 25 }, (_, i) => `f${i}.ts`);
    const [g] = previewGroups({ changed: many, added: [], removed: [] });
    expect(g!.names).toHaveLength(MAX_LISTED);
    expect(g!.more).toBe(25);
    expect(g!.count).toBe(MAX_LISTED + 25);
  });
});

describe('summaries', () => {
  it('counts files', () => {
    expect(fileCountText(1)).toBe('1 file');
    expect(fileCountText(3)).toBe('3 files');
  });
  it('says when nothing would change', () => {
    const empty = { changed: [], added: [], removed: [] };
    expect(previewIsEmpty(empty)).toBe(true);
    expect(previewSummary(empty)).toMatch(/Nothing would change/);
    expect(previewSummary({ changed: ['a'], added: ['b'], removed: [] })).toBe(
      '2 files would change.',
    );
  });
  it('reports the result', () => {
    expect(resultSummary({ changed: ['a', 'b'], added: ['c'], removed: ['d'] })).toBe(
      '2 files restored, 1 file brought back, 1 file deleted.',
    );
    expect(resultSummary({ changed: [], added: [], removed: [] })).toBe(
      'Nothing needed to change.',
    );
  });
});
