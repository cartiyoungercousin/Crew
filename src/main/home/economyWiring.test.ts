// Beans are paid for facts the office already has events for.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const mainRoot = resolve(__dirname, '..');
const strip = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const read = (name: string): string => strip(readFileSync(resolve(mainRoot, name), 'utf8'));
const count = (code: string, needle: RegExp): number => [...code.matchAll(needle)].length;
/** The text between two markers (the first start, then the first end after it) */
const between = (code: string, start: string, end: string): string => {
  const from = code.indexOf(start);
  expect(from, `${start} is in the file`).toBeGreaterThanOrEqual(0);
  const to = code.indexOf(end, from + start.length);
  return code.slice(from, to === -1 ? undefined : to);
};

describe('Beans wiring in main (index.ts, ipc.ts)', () => {
  const index = read('index.ts');
  const ipc = read('ipc.ts');

  it('the agent event feed reaches the economy once (turn_end, test_result and the tool events)', () => {
    expect(count(index, /economy\?\.handleEvent\(message\.event\)/g)).toBe(1);
    expect(between(index, 'onEvent: (message) => {', 'onAgentUpdated')).toContain(
      'economy?.handleEvent(message.event)',
    );
  });

  it('the review desk reports its whole list on every change (an accepted review pays once, in the economy)', () => {
    expect(count(index, /economy\?\.reviewsChanged\(/g)).toBe(1);
    const reviewsBlock = between(index, 'new ReviewService(', 'new TaskService(');
    expect(reviewsBlock).toContain('broadcastReviews(items)');
    expect(reviewsBlock).toContain('economy?.reviewsChanged(items)');
  });

  it('handoffs and workflow runs (v2 runner) report their whole lists once each', () => {
    expect(count(index, /economy\?\.handoffsChanged\(/g)).toBe(1);
    expect(between(index, 'new HandoffEngine(', 'new Narrator(')).toContain(
      'economy?.handoffsChanged(list)',
    );
    expect(count(index, /economy\?\.workflowRunsChanged\(/g)).toBe(1);
    expect(between(index, 'new WorkflowRunner(', 'rooms: () =>')).toContain(
      'economy?.workflowRunsChanged(runs)',
    );
  });

  it('what already happened is the baseline (prime) before anything is wired, so upgrade day pays nothing', () => {
    expect(count(index, /economy\?\.prime\(/g)).toBe(1);
    const prime = between(index, 'economy?.prime({', '});');
    expect(prime).toMatch(/reviews: reviews\.list\(\)/);
    expect(prime).toMatch(/handoffs: handoffs\.list\(\)/);
    expect(prime).toMatch(/runs: workflows\.list\(\)/);
  });

  it('the roster feeds the achievements (own agents only, terminal sessions have no desk)', () => {
    expect(count(index, /economy\?\.agentsChanged\(/g)).toBeGreaterThanOrEqual(2);
    expect(index).toContain("a.config.adapter !== 'external'");
  });

  it('only index.ts creates the service, once', () => {
    expect(count(index, /new EconomyService\(/g)).toBe(1);
    expect(count(ipc, /new EconomyService\(/g)).toBe(0);
  });

  it('an approval pays only after the manager accepted the answer, in the one IPC that answers it', () => {
    expect(count(ipc, /ownerAnsweredApproval\(/g)).toBe(1);
    const handler = between(ipc, 'IPC.answerApproval,', 'IPC.stopAgent');
    expect(handler).toMatch(/manager\.answerApproval\(/);
    expect(handler).toMatch(
      /if \(!result\.ok\)[\s\S]*else deps\.getEconomy\(\)\?\.ownerAnsweredApproval\(/,
    );
    // no other main file answers an approval for the user
    expect(count(index, /\.answerApproval\(/g)).toBe(0);
  });
});
