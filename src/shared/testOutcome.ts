import type { RunExtras, RunOutcome } from './runRecord';

export type TestOutcome = 'passed' | 'failed';

export const TESTS_PASSED = 'tests passed';
export const TESTS_FAILED = 'tests failed';
// The fact on an Updates line whose turn ended as done although its last test run failed.
export const ENDED_AS_DONE = 'ended as done';
export const LAST_TEST_FAILED = 'Last test run failed';
/** The mark's tooltip: where the fact comes from */
export const LAST_TEST_FAILED_HINT =
  'The turn ended as done, but the last test command it ran failed and nothing passed after it';

type TestFacts = Pick<RunExtras, 'tests'> | undefined;

export function testOutcome(extra: TestFacts): TestOutcome | null {
  return extra?.tests?.last ?? null;
}

export function testsFact(outcome: TestOutcome | null): string | null {
  if (outcome === 'passed') return TESTS_PASSED;
  if (outcome === 'failed') return TESTS_FAILED;
  return null;
}

export function endedDoneTestsFailing(turn: { outcome: RunOutcome; extra?: TestFacts }): boolean {
  return turn.outcome === 'done' && testOutcome(turn.extra) === 'failed';
}

/** the recap's tests words for one agent's turns in the window: counts only */
export function testsSummary(failed: number, passed: number): string | null {
  if (failed > 0 && passed > 0) return `${TESTS_FAILED} in ${failed}, passed in ${passed}`;
  if (failed > 0) return TESTS_FAILED;
  if (passed > 0) return TESTS_PASSED;
  return null;
}
