import { describe, expect, it } from 'vitest';
import type { TurnSummary } from '../runRecord';
import {
  fromArchiveTurn,
  fromSummary,
  mergeTurns,
  outcomeClass,
  turnKey,
  type ArchiveTurn,
} from './turns';

const summary = (over: Partial<TurnSummary> = {}): TurnSummary => ({
  agentId: 'a1',
  turnId: 't1',
  agentName: 'Scout',
  roomId: 'r1',
  terminal: false,
  title: 'Fix the login redirect',
  startedAt: 1000,
  endedAt: 61_000,
  outcome: 'done',
  durationMs: 60_000,
  toolCount: 4,
  failedCount: 0,
  helperCount: 0,
  fileCount: 3,
  files: [],
  ...over,
});

describe('outcomeClass', () => {
  it('folds six outcomes into three, and has none for a turn that is running', () => {
    expect(outcomeClass('done')).toBe('ok');
    expect(outcomeClass('error')).toBe('error');
    expect(outcomeClass('interrupted')).toBe('error');
    expect(outcomeClass('stopped')).toBe('stopped');
    expect(outcomeClass('denied')).toBe('stopped');
    expect(outcomeClass('running')).toBeNull();
  });
});

describe('fromSummary', () => {
  it('carries the tokens, the test results, the title and the failure line when the row has them', () => {
    const t = fromSummary(
      summary({
        outcome: 'error',
        extra: {
          usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
          tests: { runs: 3, failedRuns: 1, last: 'failed' },
          error: 'Tests failed',
        },
      }),
    );
    expect(t.key).toBe(turnKey('a1', 't1'));
    expect(t.usage).toEqual({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 });
    expect(t).toMatchObject({
      testRuns: 3,
      failedTestRuns: 1,
      testsLast: 'failed',
      error: 'Tests failed',
      files: 3,
    });
    expect(t.title).toBe('Fix the login redirect');
  });

  it('leaves out what it does not know (no fake zero tokens, no empty title)', () => {
    const t = fromSummary(summary({ title: '' }));
    expect(t.usage).toBeUndefined();
    expect(t.title).toBeUndefined();
    expect(t.testsLast).toBeUndefined();
    expect(t.testRuns).toBe(0);
  });
});

describe('mergeTurns', () => {
  const archive = (over: Partial<ArchiveTurn> = {}): ArchiveTurn => ({
    agentId: 'a1',
    turnId: 't0',
    agentName: 'Scout',
    roomId: 'r1',
    terminal: false,
    startedAt: 500,
    endedAt: 900,
    outcome: 'done',
    durationMs: 400,
    testRuns: 0,
    failedTestRuns: 0,
    files: 2,
    ...over,
  });

  it('lists a turn once, from the history (it has the title), and adds the older archived ones, newest first', () => {
    const history = [fromSummary(summary())];
    const merged = mergeTurns(history, [
      fromArchiveTurn(archive({ turnId: 't1', startedAt: 1000 })),
      fromArchiveTurn(archive()),
    ]);
    expect(merged.map((t) => t.turnId)).toEqual(['t1', 't0']);
    expect(merged[0]!.title).toBe('Fix the login redirect');
    expect(merged[1]!.title).toBeUndefined();
  });

  it('turns an archive row into a turn with no title and no test verdict', () => {
    const t = fromArchiveTurn(
      archive({ usage: { input: 5, output: 1, cacheRead: 0, cacheWrite: 0 } }),
    );
    expect(t.usage?.input).toBe(5);
    expect(t.title).toBeUndefined();
    expect(t.testsLast).toBeUndefined();
    expect(t.files).toBe(2);
  });
});
