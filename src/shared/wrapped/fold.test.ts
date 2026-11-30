import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../events';
import { RunBuilder, type RunMeta, type RunTurn } from '../runRecord';
import { EventScript } from '../runFixture';
import { foldTurn } from './fold';

const META: RunMeta = { agentName: 'Scout', roomId: 'room-1', terminal: false };

function record(script: EventScript, meta = META): RunTurn {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, meta);
  for (const event of script.events.slice(1)) builder.push(event);
  return builder.turn;
}

describe('foldTurn: what a recorded turn adds to Wrapped', () => {
  it('reads usage, files, answered approvals and test runs from the record', () => {
    const s = new EventScript().start('Fix the login bug');
    s.wait(300).tool('Read', 'read', 'src/auth.ts', { ms: 100 });
    s.ask('Edit', 'edit', 'src/auth.ts', 'allow_once');
    s.tool('Edit', 'edit', 'src/auth.ts', { ms: 400, id: 'tool-2' });
    s.push('file_write', { path: 'src/auth.ts' });
    s.push('file_write', { path: 'src/session.ts' });
    s.ask('Bash', 'command', 'rm -rf build', 'deny', { dangerReason: 'deletes files' });
    const failing = s.wait(200).tool('Bash', 'command', 'npm test', {
      ms: 2000,
      ok: false,
      error: 'Exit code 1',
      output: 'FAIL src/auth.test.ts\n1 failed',
    });
    s.push('test_result', { toolUseId: failing, command: 'npm test', passed: false });
    const passing = s
      .wait(200)
      .tool('Bash', 'command', 'npm test', { ms: 2000, output: 'ok\n12 passed' });
    s.push('test_result', { toolUseId: passing, command: 'npm test', passed: true });
    s.wait(100).say('Done.');
    s.push('turn_end', {
      reason: 'done',
      usage: { input: 12, cacheRead: 9000, cacheWrite: 700, output: 340 },
    });

    const row = foldTurn(record(s));
    expect(row).toMatchObject({
      agentId: 'agent-1',
      agentName: 'Scout',
      roomId: 'room-1',
      terminal: false,
      outcome: 'done',
      usage: { input: 12, cacheRead: 9000, cacheWrite: 700, output: 340 },
      approvals: 2, // an allow and a deny are both answers
      testRuns: 2,
      failedTestRuns: 1,
    });
    expect([...row.files].sort()).toEqual(['src/auth.ts', 'src/session.ts']);
    expect(row.durationMs).toBe(300 + 100 + 1500 + 400 + 1500 + 200 + 2000 + 200 + 2000 + 100);
    expect(row.endedAt).toBeGreaterThan(row.startedAt);
  });

  it('a request nobody answered is not an answered approval', () => {
    const s = new EventScript().start('Ask');
    s.ask('Edit', 'edit', 'a.ts', null);
    s.wait(100).end('stopped');
    expect(foldTurn(record(s)).approvals).toBe(0);
  });

  it('a terminal session reports no usage and keeps its flag', () => {
    const s = new EventScript('ext-1').start('From the terminal');
    s.wait(500).say('ok');
    s.end('done');
    const row = foldTurn(record(s, { agentName: 'Terminal . api', roomId: null, terminal: true }));
    expect(row.terminal).toBe(true);
    expect(row.roomId).toBeNull();
    expect(row.usage).toBeUndefined();
  });
});

describe('foldTurn: the metric facts, the engine and the model', () => {
  it('adds them to the row, and the row survives the archive round trip', async () => {
    const { parseArchived, toArchived } = await import('./archive');
    const s = new EventScript().start('Do it');
    s.ask('Edit', 'edit', 'src/a.ts', 'allow_once', { waitMs: 5000 });
    s.tool('Edit', 'edit', 'src/a.ts', { ms: 100 });
    s.push('model_info', { model: 'claude-sonnet-5-5' });
    s.push('turn_end', { reason: 'done' });
    const row = foldTurn(record(s, { ...META, engine: 'claude-cli' }));
    expect(row.engine).toBe('claude-cli');
    expect(row.model).toBe('claude-sonnet-5-5');
    expect(row.facts?.waits).toEqual([5000]);
    expect(row.facts?.tools[1]).toBe(1);
    const back = parseArchived(JSON.stringify(toArchived(row)));
    expect(back?.facts).toEqual(row.facts);
    expect(back?.engine).toBe('claude-cli');
  });

  it('records no engine for a turn that was not told one', () => {
    const s = new EventScript().start('x');
    s.push('turn_end', { reason: 'done' });
    expect(foldTurn(record(s)).engine).toBeUndefined();
  });
});
