import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventScript } from '@shared/runFixture';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage/types';
import { RunRecorder } from './RunRecorder';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

const make = () =>
  new RunRecorder({
    db,
    describe: () => ({ agentName: 'Scout', roomId: 'room-1', terminal: false }),
    now: () => 2_000_000,
  });

function turn(
  recorder: RunRecorder,
  agent: string,
  id: string,
  start: number,
  withUsage = true,
): void {
  const s = new EventScript(agent, id, start).start(`Task ${id}`);
  s.push('model_info', { model: 'claude-sonnet-5-5' });
  s.tool('Bash', 'command', 'npm test', { ok: false, error: 'Exit code 1', output: '2 failed' });
  s.push('test_result', { toolUseId: 'tool-1', command: 'npm test', passed: false });
  s.say('Two tests fail.');
  s.push(
    'turn_end',
    withUsage
      ? { reason: 'done', usage: { input: 100, cacheRead: 900, cacheWrite: 50, output: 40 } }
      : { reason: 'done' },
  );
  for (const e of s.events) recorder.handleEvent(e);
}

describe('RunRecorder: extras for the update board', () => {
  it('rows have no extras unless asked for', () => {
    const rec = make();
    turn(rec, 'a1', 't1', 1_000_000);
    expect(rec.list()[0]!.extra).toBeUndefined();
  });

  it('adds tokens, model, tests and the reply to each row when asked', () => {
    const rec = make();
    turn(rec, 'a1', 't1', 1_000_000);
    const [row] = rec.list({ extras: true });
    expect(row!.extra).toMatchObject({
      usage: { input: 100, cacheRead: 900, cacheWrite: 50, output: 40 },
      model: 'claude-sonnet-5-5',
      reply: 'Two tests fail.',
      tests: { last: 'failed', failedTests: 2, command: 'npm test' },
    });
  });

  it('reads stored turns the same way after a restart, and a turn with no usage has none', () => {
    const first = make();
    turn(first, 'a1', 't1', 1_000_000);
    turn(first, 'a1', 't2', 1_100_000, false);
    const second = make(); // a new run of the app over the same database: nothing live
    const rows = second.list({ extras: true });
    expect(rows.map((r) => r.turnId)).toEqual(['t2', 't1']);
    expect(rows[0]!.extra!.usage).toBeUndefined();
    expect(rows[1]!.extra!.usage).toEqual({
      input: 100,
      cacheRead: 900,
      cacheWrite: 50,
      output: 40,
    });
    // the second ask is served from the cache and is the same
    expect(second.list({ extras: true })).toEqual(rows);
  });

  it('a running turn shows its extras as they grow and is not cached', () => {
    const rec = make();
    const s = new EventScript('a1', 'live', 1_000_000).start('Long task');
    for (const e of s.events) rec.handleEvent(e);
    expect(rec.list({ extras: true })[0]!.extra).toMatchObject({
      facts: { tools: [0, 0, 0, 0, 0, 0] },
    });
    s.say('Halfway there.');
    rec.handleEvent(s.events.at(-1)!);
    expect(rec.list({ extras: true })[0]!.extra).toMatchObject({ reply: 'Halfway there.' });
  });

  it('passes the flag through the query parser and no other new field', async () => {
    const { parseRunQuery } = await import('@shared/runSearch');
    expect(parseRunQuery({ extras: true, limit: 5, evil: 1 })).toEqual({ extras: true, limit: 5 });
    expect(parseRunQuery({ extras: 'yes' })).toEqual({});
  });

  it('costs little for a full history: 400 stored turns of 60 steps', () => {
    const first = make();
    for (let i = 0; i < 400; i++) {
      const s = new EventScript('a1', `t${i}`, 1_000_000 + i * 10_000).start(`Task ${i}`);
      for (let k = 0; k < 60; k++)
        s.tool('Read', 'read', `src/file${k}.ts`, { output: '   1→a\n  40→b' });
      s.say('Done.');
      s.push('turn_end', {
        reason: 'done',
        usage: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 },
      });
      for (const e of s.events) first.handleEvent(e);
    }
    const second = make();
    const began = performance.now();
    const rows = second.list({ extras: true, limit: 400 });
    const cold = performance.now() - began;
    const again = performance.now();
    second.list({ extras: true, limit: 400 });
    const warm = performance.now() - again;
    expect(rows).toHaveLength(400);
    expect(rows.every((r) => r.extra?.usage?.output === 4)).toBe(true);
    // generous bounds: this is a smoke check that nothing is quadratic, the live run reports the
    // real numbers
    expect(cold).toBeLessThan(1500);
    expect(warm).toBeLessThan(250);
  });
});
