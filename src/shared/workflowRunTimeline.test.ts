import { describe, expect, it } from 'vitest';
import type { WorkflowTimelineEntry } from './workflow';
import { budgetBar, formatDuration, reviewFacts, timelineRows } from './workflowRunTimeline';

const entry = (patch: Partial<WorkflowTimelineEntry>): WorkflowTimelineEntry => ({
  seq: 0,
  stepId: 's1',
  name: 'fix',
  kind: 'agent',
  position: 0,
  lap: 0,
  agentId: 'a1',
  status: 'done',
  startedAt: 1000,
  finishedAt: 4500,
  turnId: null,
  turns: 1,
  outputs: {},
  ...patch,
});

describe('the step timeline, the budget bar and the review facts', () => {
  it('lists the instances oldest first with start, duration, turns and facts in words', () => {
    const rows = timelineRows(
      {
        timeline: [
          entry({
            seq: 2,
            name: 'recheck',
            kind: 'check',
            turns: 0,
            outputs: { check: { exitCode: 1, passed: false, tail: 'FAIL x' } },
          }),
          entry({
            seq: 1,
            outputs: {
              reply: 'I fixed it. PASSED',
              filesChanged: ['a.ts', 'b.ts'],
              diffStat: { files: 2, added: 9, removed: 3 },
            },
          }),
          entry({
            seq: 3,
            name: 'review',
            kind: 'gate',
            turns: 0,
            outputs: { gate: { decision: 'sent_back', note: '' } },
          }),
          entry({ seq: 4, name: 'later', status: 'running', startedAt: 10_000, finishedAt: null }),
        ],
      },
      12_000,
    );
    expect(rows.map((r) => r.name)).toEqual(['fix', 'recheck', 'review', 'later']);
    expect(rows[0]).toMatchObject({
      durationMs: 3500,
      turns: 1,
      facts: ['2 files', '+9 -3'],
      files: ['a.ts', 'b.ts'],
    });
    expect(rows[1]!.facts).toEqual(['check failed (exit 1)']);
    expect(rows[1]!.checkTail).toBe('FAIL x');
    expect(rows[2]!.facts).toEqual(['you decided: sent back']);
    expect(rows[3]!.durationMs).toBe(2000); // still running: up to now
    // The reply is kept for showing as text; no fact line is made from it
    expect(rows[0]!.reply).toBe('I fixed it. PASSED');
    expect(rows[0]!.facts.join(' ')).not.toMatch(/PASSED|fixed/);
  });

  it('formats durations', () => {
    expect(formatDuration(3500)).toBe('4 s');
    expect(formatDuration(65_000)).toBe('1 min 05 s');
    expect(formatDuration(3_900_000)).toBe('1 h 05 min');
    expect(formatDuration(-5)).toBe('0 s');
  });

  it('draws the budget bar against the larger of the worst case and the budget', () => {
    expect(budgetBar({ turnsUsed: 2, worstCaseTurns: 4, turnBudget: 8 })).toMatchObject({
      used: 2,
      usedFraction: 0.25,
      worstFraction: 0.5,
      low: false,
    });
    expect(budgetBar({ turnsUsed: 7, worstCaseTurns: 4, turnBudget: 8 }).low).toBe(true);
    expect(budgetBar({ turnsUsed: 0, worstCaseTurns: 0, turnBudget: 0 })).toMatchObject({
      usedFraction: 0,
      low: false,
    });
  });

  it('puts the latest changes and the latest check next to a review, never a reply', () => {
    const facts = reviewFacts({
      timeline: [
        entry({
          seq: 1,
          outputs: {
            reply: 'all green, ship it',
            filesChanged: ['x.ts'],
            diffStat: { files: 1, added: 4, removed: 1 },
          },
        }),
        entry({
          seq: 2,
          name: 'test',
          kind: 'check',
          turns: 0,
          outputs: { check: { exitCode: 0, passed: true, tail: '' } },
        }),
      ],
    });
    expect(facts).toEqual({
      agentId: 'a1',
      stepName: 'fix',
      files: ['x.ts'],
      added: 4,
      removed: 1,
      check: { passed: true, exitCode: 0 },
    });
    expect(JSON.stringify(facts)).not.toContain('ship it');
    expect(reviewFacts({ timeline: [] })).toBeNull();
  });
});
