import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildAwayRecap, recapText } from './awayRecap';
import type { AgentEvent, TurnEndReason } from './events';
import { EventScript } from './runFixture';
import { RunBuilder, runExtras, summarizeRun, type TurnSummary } from './runRecord';
import { isTestCommand } from './testCommand';
import {
  ENDED_AS_DONE,
  LAST_TEST_FAILED,
  TESTS_FAILED,
  TESTS_PASSED,
  endedDoneTestsFailing,
  testOutcome,
  testsFact,
  testsSummary,
} from './testOutcome';
import { buildUpdateLines, turnLine } from './updateBoard';

const META = { agentName: 'Scout', roomId: null, terminal: false };
const WHO = { name: 'Scout', color: null, groupId: 'other' };

function run(s: EventScript, command: string, ok: boolean): void {
  const id = s.tool('Bash', 'command', command, ok ? {} : { ok: false, error: 'Exit code 1' });
  if (isTestCommand(command)) s.push('test_result', { toolUseId: id, command, passed: ok });
  s.wait(1000);
}

function turnOf(
  commands: readonly (readonly [string, boolean])[],
  options: { reply?: string; end?: TurnEndReason; id?: string } = {},
): TurnSummary {
  const s = new EventScript('agent-1', options.id ?? 'turn-1').start('Fix the login bug');
  for (const [command, ok] of commands) run(s, command, ok);
  if (options.reply !== undefined) s.say(options.reply);
  s.end(options.end ?? 'done');
  const first = s.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, META);
  for (const event of s.events.slice(1)) builder.push(event);
  return { ...summarizeRun(builder.turn, s.now), extra: runExtras(builder.turn) };
}

describe('the test outcome of a recorded turn', () => {
  it('passed: the last test command exited 0', () => {
    const t = turnOf([['npm test', true]]);
    expect(t.outcome).toBe('done');
    expect(testOutcome(t.extra)).toBe('passed');
    expect(endedDoneTestsFailing(t)).toBe(false);
  });

  it('failed: the last test command exited non-zero and the turn still ended as done', () => {
    const t = turnOf([
      ['npx vitest run src/auth.test.ts', false],
      ['git status', true],
    ]);
    expect(t.outcome).toBe('done');
    expect(testOutcome(t.extra)).toBe('failed');
    expect(endedDoneTestsFailing(t)).toBe(true);
  });

  it('fail then pass: a turn that fixed its tests is not flagged', () => {
    const t = turnOf([
      ['npm test', false],
      ['npm test', true],
    ]);
    expect(testOutcome(t.extra)).toBe('passed');
    expect(endedDoneTestsFailing(t)).toBe(false);
  });

  it('pass then fail: the LAST run decides', () => {
    const t = turnOf([
      ['pytest -q', true],
      ['pytest -q', false],
    ]);
    expect(endedDoneTestsFailing(t)).toBe(true);
  });

  it('no tests: nothing to say', () => {
    const t = turnOf([['git diff', true]]);
    expect(testOutcome(t.extra)).toBeNull();
    expect(endedDoneTestsFailing(t)).toBe(false);
  });

  it('a non-test command failing is not a test failure (alone, or after passing tests)', () => {
    expect(endedDoneTestsFailing(turnOf([['npm run lint', false]]))).toBe(false);
    const after = turnOf([
      ['go test ./...', true],
      ['npm run build', false],
    ]);
    expect(testOutcome(after.extra)).toBe('passed');
    expect(endedDoneTestsFailing(after)).toBe(false);
  });

  it('only a turn that ended as done is flagged: an errored or stopped turn is a plain failure', () => {
    const failing: [string, boolean][] = [['cargo test', false]];
    expect(endedDoneTestsFailing(turnOf(failing, { end: 'error' }))).toBe(false);
    expect(endedDoneTestsFailing(turnOf(failing, { end: 'stopped' }))).toBe(false);
  });
});

describe('it never reads what the agent wrote', () => {
  it('a reply that says the tests pass does not clear a failed run', () => {
    const t = turnOf([['npm test', false]], { reply: 'Done! All tests pass.' });
    expect(t.extra?.reply).toBe('Done! All tests pass.');
    expect(endedDoneTestsFailing(t)).toBe(true);
  });

  it('a reply that says the tests failed does not flag a turn whose run passed, or that ran none', () => {
    expect(endedDoneTestsFailing(turnOf([['npm test', true]], { reply: 'Tests failed (3)' }))).toBe(
      false,
    );
    expect(endedDoneTestsFailing(turnOf([], { reply: 'npm test exited 1, tests failed' }))).toBe(
      false,
    );
  });

  it('the helper reads only the test fact: no reply, preview, label or message in its source', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const code = readFileSync(join(here, 'testOutcome.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/\.(reply|preview|label|text|prompt|title|error)\b/);
    expect(code).not.toMatch(/\b(fetch|spawn|child_process|anthropic)\b/i);
    expect(code).toMatch(/Pick<RunExtras, 'tests'>/);
  });
});

describe('the same words everywhere', () => {
  it('the fact words', () => {
    expect(testsFact('passed')).toBe(TESTS_PASSED);
    expect(testsFact('failed')).toBe(TESTS_FAILED);
    expect(testsFact(null)).toBeNull();
    expect(LAST_TEST_FAILED).toBe('Last test run failed');
  });

  it('the Updates line: a done turn with failing tests says it ended as done; a fixed one says tests passed', () => {
    const failing = turnLine(turnOf([['npm test', false]]), WHO);
    expect(failing.kind).toBe('failed');
    expect(failing.text).toBe('Tests failed');
    expect(failing.facts[0]).toBe(ENDED_AS_DONE);
    expect(failing.tests).toBe('failed');
    const fixed = turnLine(
      turnOf([
        ['npm test', false],
        ['npm test', true],
      ]),
      WHO,
    );
    expect(fixed.kind).toBe('done');
    expect(fixed.facts).toContain(TESTS_PASSED);
    const errored = turnLine(turnOf([['npm test', false]], { end: 'error' }), WHO);
    expect(errored.facts).not.toContain(ENDED_AS_DONE);
    const none = turnLine(turnOf([['npm run lint', false]]), WHO);
    expect(none.tests).toBeUndefined();
  });

  it('the away recap says "tests failed" next to "tests passed", from the typed outcome', () => {
    const turns = [
      turnOf([['npm test', false]], { id: 'a' }),
      turnOf([['npm test', true]], { id: 'b' }),
      turnOf([['npm test', true]], { id: 'c' }),
    ];
    const lines = buildUpdateLines({ turns, reviews: [], agents: [], rooms: [] });
    const recap = buildAwayRecap(lines, 0, Number.MAX_SAFE_INTEGER)!;
    expect(recap.lines[0]!.kind).toBe('failed');
    expect(recap.lines[0]!.text).toBe(
      'Scout: 1 failed · finished 2 turns · tests failed in 1, passed in 2',
    );
  });

  it('the recap words from counts', () => {
    expect(testsSummary(0, 0)).toBeNull();
    expect(testsSummary(2, 0)).toBe('tests failed');
    expect(testsSummary(0, 3)).toBe('tests passed');
    const base = { agentName: 'Pip', done: 0, stopped: 0, files: 0, waitingMs: null, needs: 0 };
    expect(recapText({ ...base, failed: 1, testsFailed: 1, testsPassed: 0 })).toBe(
      'Pip: 1 failed · tests failed',
    );
  });
});
