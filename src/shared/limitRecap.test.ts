import { describe, expect, it } from 'vitest';
import { RECAP_MAX_LINES, type AwayRecap, type RecapLine } from './awayRecap';
import { resumeLines, resumeText, withResumeLines } from './limitRecap';
import type { LimitResumeFact } from './queue/model';
import type { TurnSummary } from './runRecord';

const T0 = 10_000_000_000;
const MIN = 60_000;
const agents = [{ id: 'a1', name: 'Scout', color: '#74b9e8' }];
const fact = (over: Partial<LimitResumeFact> = {}): LimitResumeFact => ({
  agentId: 'a1',
  itemId: 'i1',
  turnId: 't1',
  startedAt: T0 + MIN,
  endedAt: T0 + 5 * MIN,
  outcome: 'done',
  ...over,
});
const turn = (total: number): TurnSummary =>
  ({
    agentId: 'a1',
    turnId: 't1',
    extra: { usage: { input: total, output: 0, cacheRead: 0, cacheWrite: 0 } },
  }) as unknown as TurnSummary;

describe('resumeText', () => {
  it('says what ran and what it used, from numbers only', () => {
    expect(resumeText('Scout', 'done', 12_000)).toBe(
      'Scout: resumed after the limit reset · used 12k tokens',
    );
    expect(resumeText('Scout', 'error', null)).toBe(
      'Scout: resumed after the limit reset · failed',
    );
    expect(resumeText('Scout', 'stopped', 0)).toBe(
      'Scout: resumed after the limit reset · stopped',
    );
  });
});

describe('resumeLines', () => {
  it('makes one line for a continue that ended while away, opening that run', () => {
    const [line] = resumeLines([fact()], [turn(12_000)], agents, T0, T0 + 30 * MIN);
    expect(line.text).toBe('Scout: resumed after the limit reset · used 12k tokens');
    expect(line.kind).toBe('done');
    expect(line.target).toEqual({ kind: 'run', agentId: 'a1', turnId: 't1' });
  });
  it('says nothing for one still running, outside the window, or for an agent that is gone', () => {
    expect(resumeLines([fact({ endedAt: null })], [], agents, T0, T0 + 30 * MIN)).toEqual([]);
    expect(resumeLines([fact()], [], agents, T0 + 10 * MIN, T0 + 30 * MIN)).toEqual([]);
    expect(resumeLines([fact({ agentId: 'zz' })], [], agents, T0, T0 + 30 * MIN)).toEqual([]);
  });
  it('a failed turn reads as failed, and a missing token record just leaves the tokens out', () => {
    const [line] = resumeLines([fact({ outcome: 'error' })], [], agents, T0, T0 + 30 * MIN);
    expect(line.kind).toBe('failed');
    expect(line.text).toBe('Scout: resumed after the limit reset · failed');
  });
});

describe('withResumeLines', () => {
  const line = (n: number): RecapLine => ({
    key: `k${n}`,
    agentId: `a${n}`,
    agentName: `A${n}`,
    color: null,
    kind: 'done',
    text: `A${n}: x`,
    target: { kind: 'chat', agentId: `a${n}` },
  });
  it('is the recap itself when there is nothing to add, and a recap of its own when there was none', () => {
    expect(withResumeLines(null, [], T0, T0 + 20 * MIN)).toBeNull();
    const made = withResumeLines(null, [line(1)], T0, T0 + 20 * MIN)!;
    expect(made.lines).toHaveLength(1);
    expect(made.heading).toBe('While you were away (20 m)');
  });
  it('keeps the card to its cap and counts the rest in "more"', () => {
    const base: AwayRecap = {
      from: T0,
      to: T0 + 20 * MIN,
      awayMs: 20 * MIN,
      heading: 'h',
      lines: Array.from({ length: RECAP_MAX_LINES - 1 }, (_, i) => line(i)),
      more: 0,
    };
    const out = withResumeLines(base, [line(90), line(91)], T0, T0 + 20 * MIN)!;
    expect(out.lines).toHaveLength(RECAP_MAX_LINES);
    expect(out.more).toBe(1);
  });
});
