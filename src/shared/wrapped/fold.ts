// A recorded turn (the Run view's RunTurn, with its steps) folded to the few numbers Crew Wrapped
// adds up

import { summarizeRun, type RunTurn } from '../runRecord';
import { foldFacts } from '../turnFacts';
import type { WrappedTurnRow } from './types';

export function foldTurn(turn: RunTurn): WrappedTurnRow {
  let approvals = 0;
  let testRuns = 0;
  let failedTestRuns = 0;
  for (const step of turn.steps) {
    if (step.type !== 'tool') continue;
    if (step.ask?.answered !== undefined) approvals += 1;
    const tests = step.facts?.tests;
    if (tests !== undefined) {
      testRuns += 1;
      if (tests === 'failed') failedTestRuns += 1;
    }
  }
  return {
    agentId: turn.agentId,
    agentName: turn.agentName,
    roomId: turn.roomId,
    terminal: turn.terminal,
    startedAt: turn.startedAt,
    ...(turn.endedAt !== undefined ? { endedAt: turn.endedAt } : {}),
    outcome: turn.outcome,
    // a turn that is not running has its own end; summarizeRun only needs `now` for one that is
    durationMs: summarizeRun(turn, turn.startedAt).durationMs,
    ...(turn.usage ? { usage: turn.usage } : {}),
    files: turn.files,
    approvals,
    testRuns,
    failedTestRuns,
    ...(turn.engine ? { engine: turn.engine } : {}),
    ...(turn.model ? { model: turn.model } : {}),
    facts: foldFacts(turn),
  };
}
