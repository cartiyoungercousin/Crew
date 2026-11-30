import { describe, expect, it } from 'vitest';
import type { AgentEvent } from './events';
import { EventScript } from './runFixture';
import { RunBuilder, runExtras, type RunTurn } from './runRecord';
import { failedTestCount } from './runSafe';

const META = { agentName: 'Scout', roomId: 'room-1', terminal: false };

function record(script: EventScript): RunTurn {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, META);
  for (const event of script.events.slice(1)) builder.push(event);
  return builder.turn;
}

describe('failedTestCount: how many tests the runner said failed', () => {
  it('reads vitest, jest, pytest and node summaries', () => {
    expect(
      failedTestCount(
        ' Test Files  1 failed | 3 passed (4)\n      Tests  2 failed | 10 passed (12)',
      ),
    ).toBe(2);
    expect(failedTestCount('Tests:       3 failed, 7 passed, 10 total')).toBe(3);
    expect(failedTestCount('=== 4 failed, 20 passed in 3.2s ===')).toBe(4);
    expect(failedTestCount('# pass 8\n# fail 1\n')).toBe(1);
  });

  it('the last figure wins (a summary comes at the end)', () => {
    expect(failedTestCount('1 failed\nmore output\n5 failed')).toBe(5);
  });

  it('ignores colour codes and says nothing when there is nothing countable', () => {
    expect(failedTestCount('\u001b[31m2 failed\u001b[39m')).toBe(2);
    expect(failedTestCount('all good, 12 passed')).toBeUndefined();
    expect(failedTestCount('0 failed')).toBeUndefined();
    expect(failedTestCount('')).toBeUndefined();
  });
});

describe('runExtras: what the update board and the token totals read from a turn', () => {
  it('carries usage and model', () => {
    const s = new EventScript().start('Do it');
    s.push('model_info', { model: 'claude-opus-4-5' });
    s.say('Done.');
    s.push('turn_end', {
      reason: 'done',
      usage: { input: 10, cacheRead: 20, cacheWrite: 30, output: 40 },
    });
    const extra = runExtras(record(s));
    expect(extra.usage).toEqual({ input: 10, cacheRead: 20, cacheWrite: 30, output: 40 });
    expect(extra.model).toBe('claude-opus-4-5');
    expect(extra.reply).toBe('Done.');
    expect(extra.tests).toBeUndefined();
    expect(extra.error).toBeUndefined();
  });

  it('a failing test run is recorded with the runner count and the command', () => {
    const s = new EventScript().start('Fix auth');
    s.tool('Bash', 'command', 'npx vitest run src/auth.test.ts', {
      ok: false,
      error: 'Exit code 1',
      output: ' FAIL src/auth.test.ts\n      Tests  2 failed | 10 passed (12)',
    });
    s.push('test_result', {
      toolUseId: 'tool-1',
      command: 'npx vitest run src/auth.test.ts',
      passed: false,
    });
    s.say('Two tests still fail.');
    s.end('done');
    const turn = record(s);
    expect(turn.steps[0]!.facts).toMatchObject({ tests: 'failed', failed: 2 });
    expect(runExtras(turn).tests).toEqual({
      runs: 1,
      failedRuns: 1,
      last: 'failed',
      failedTests: 2,
      command: 'npx vitest run src/auth.test.ts',
    });
  });

  it('a turn that fixed its tests ends on "passed", remembering the failed run', () => {
    const s = new EventScript().start('Fix auth');
    s.tool('Bash', 'command', 'npm test', { ok: false, error: 'Exit code 1', output: '3 failed' });
    s.push('test_result', { toolUseId: 'tool-1', command: 'npm test', passed: false });
    s.tool('Bash', 'command', 'npm test', { ok: true, output: '12 passed' });
    s.push('test_result', { toolUseId: 'tool-2', command: 'npm test', passed: true });
    s.end('done');
    const tests = runExtras(record(s)).tests!;
    expect(tests).toMatchObject({ runs: 2, failedRuns: 1, last: 'passed', command: 'npm test' });
    expect(tests.failedTests).toBeUndefined();
  });

  it('only a command can carry a failed count', () => {
    const s = new EventScript().start('Read it');
    s.tool('Read', 'read', 'notes.txt', { output: '   1→5 failed attempts' });
    s.end('done');
    expect(record(s).steps[0]!.facts?.failed).toBeUndefined();
  });

  it('the reply is the last top-level message, not a helper’s', () => {
    const s = new EventScript().start('Do it');
    s.say('First.');
    s.push('message_done', { text: 'From a helper.' }, 'helper-1');
    s.say('Second and last.');
    s.end('done');
    expect(runExtras(record(s)).reply).toBe('Second and last.');
  });

  it('a turn that went wrong keeps the first line of what failed; a finished one does not', () => {
    const bad = new EventScript().start('Build it');
    bad.tool('Bash', 'command', 'npm run build', {
      ok: false,
      error: 'Exit code 2\nTS2304: Cannot find name',
    });
    bad.end('error');
    expect(runExtras(record(bad)).error).toBe('TS2304: Cannot find name');
    const fine = new EventScript().start('Build it');
    fine.tool('Bash', 'command', 'npm run build', { ok: false, error: 'Exit code 2' });
    fine.say('Worked around it.');
    fine.end('done');
    expect(runExtras(record(fine)).error).toBeUndefined();
  });

  it('is small: no steps, no prompt', () => {
    const s = new EventScript().start('Do it');
    for (let i = 0; i < 50; i++) s.tool('Read', 'read', `f${i}.ts`);
    s.end('done');
    // the facts add a few counters (about 170 characters); still nothing per step: 50 reads cost
    // the same as 5
    expect(JSON.stringify(runExtras(record(s))).length).toBeLessThan(300);
  });
});
