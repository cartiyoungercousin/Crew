import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventScript } from '@shared/runFixture';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { countRuns } from '../storage/runs';
import type { Db } from '../storage/types';
import { RunRecorder } from './RunRecorder';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

let clock = 1_000_000;
const make = (options: Partial<ConstructorParameters<typeof RunRecorder>[0]> = {}) =>
  new RunRecorder({
    db,
    describe: (id) => ({
      agentName: id === 'term-1' ? 'Terminal' : 'Scout',
      roomId: 'room-1',
      terminal: id === 'term-1',
    }),
    now: () => clock,
    ...options,
  });

function feed(recorder: RunRecorder, script: EventScript): void {
  for (const e of script.events) recorder.handleEvent(e);
}

function finished(agent = 'a1', turn = 't1', start = 1_000_000): EventScript {
  const s = new EventScript(agent, turn, start).start('Fix the login bug');
  s.tool('Read', 'read', 'src/auth.ts');
  s.tool('Edit', 'edit', 'src/auth.ts');
  s.push('file_write', { path: 'src/auth.ts' });
  s.tool('Bash', 'command', 'npm test', { ok: false, error: 'Exit code 1' });
  s.end();
  return s;
}

describe('RunRecorder', () => {
  it('records a turn from its events and lists and returns it', () => {
    const rec = make();
    feed(rec, finished());
    const [row] = rec.list();
    expect(row).toMatchObject({
      agentId: 'a1',
      turnId: 't1',
      agentName: 'Scout',
      roomId: 'room-1',
      title: 'Fix the login bug',
      outcome: 'done',
      toolCount: 3,
      failedCount: 1,
      fileCount: 1,
    });
    expect(row).not.toHaveProperty('searchText');
    const turn = rec.get('a1', 't1')!;
    expect(turn.steps.map((s) => s.label)).toEqual([
      'Read auth.ts',
      'Edit auth.ts',
      'Run npm test',
    ]);
    expect(rec.get('a1', 'missing')).toBeNull();
  });

  it('is stored: a new recorder (the next app run) reads the finished turn from the database', () => {
    feed(make(), finished());
    const next = make();
    expect(next.list()).toHaveLength(1);
    expect(next.get('a1', 't1')?.steps).toHaveLength(3);
  });

  it('shows a running turn as it grows, and calls it interrupted in the next app run', () => {
    const rec = make();
    const s = new EventScript('a1', 't2', 2_000_000).start('Working');
    s.tool('Read', 'read', 'a.ts');
    s.begin('Bash', 'command', 'npm run build');
    feed(rec, s);
    expect(rec.list()[0]).toMatchObject({ outcome: 'running', toolCount: 2 });
    expect(rec.get('a1', 't2')!.steps).toHaveLength(2);

    clock += 100_000;
    const next = make();
    expect(next.list()[0]).toMatchObject({ outcome: 'interrupted', turnId: 't2' });
  });

  it('saves a running turn every so often, so a crash loses little', () => {
    const rec = make();
    const s = new EventScript('a1', 't3', 3_000_000).start('Long');
    for (let i = 0; i < 30; i++) s.tool('Read', 'read', `f${i}.ts`);
    feed(rec, s);
    const stored = make({ db }).get('a1', 't3'); // a fresh recorder reads only the database
    expect(stored).not.toBeNull();
    expect(stored!.steps.length).toBeGreaterThan(10);
  });

  it('applies a query: text, agent and outcome', () => {
    const rec = make();
    feed(rec, finished('a1', 't1', 1_000_000));
    const s = new EventScript('a2', 't1', 2_000_000).start('Write the release notes');
    s.tool('WebFetch', 'web', 'https://example.com/changelog');
    s.end('stopped');
    feed(rec, s);
    expect(rec.list({ text: 'login' }).map((r) => r.agentId)).toEqual(['a1']);
    expect(rec.list({ text: 'webfetch' }).map((r) => r.agentId)).toEqual(['a2']);
    expect(rec.list({ text: 'src/auth.ts' }).map((r) => r.agentId)).toEqual(['a1']);
    expect(rec.list({ agentId: 'a2' })).toHaveLength(1);
    expect(rec.list({ outcome: 'stopped' }).map((r) => r.agentId)).toEqual(['a2']);
    expect(rec.list({ withFailures: true }).map((r) => r.agentId)).toEqual(['a1']);
    expect(rec.list().map((r) => r.agentId)).toEqual(['a2', 'a1']); // newest first
  });

  it('takes a late event of a finished turn (a terminal transcript reply after the Stop)', () => {
    const rec = make();
    const s = new EventScript('term-1', 'term-1:t1', 5_000_000).start('From the terminal');
    s.tool('Read', 'read', 'a.ts');
    s.end();
    feed(rec, s);
    rec.handleEvent(
      new EventScript('term-1', 'term-1:t1', 5_001_000).say('Here is the late reply').events[0]!,
    );
    expect(rec.get('term-1', 'term-1:t1')!.steps.map((x) => x.type)).toEqual(['tool', 'message']);
    expect(make().get('term-1', 'term-1:t1')!.steps).toHaveLength(2); // stored too
  });

  it('ignores a replay: a turn that only shows what a session last said is no history', () => {
    const rec = make();
    const s = new EventScript('term-1', 'term-1:tx-1', 5_000_000).start('Old prompt');
    s.say('The old answer');
    s.end();
    for (const e of s.events) rec.handleEvent({ ...e, replay: true });
    expect(countRuns(db)).toBe(0);
    expect(rec.list()).toEqual([]);
    expect(rec.wrappedRows().rows).toEqual([]);
  });

  it('ignores an event of a turn it never saw start', () => {
    const rec = make();
    const stray = new EventScript('a1', 'a1:limit').push('usage_limit', { status: 'rejected' });
    rec.handleEvent(stray);
    expect(countRuns(db)).toBe(0);
    expect(rec.list()).toEqual([]);
  });

  it("forgets a removed agent's own turns but not a terminal session's", () => {
    const rec = make();
    feed(rec, finished('a1', 't1', 1_000_000));
    const term = new EventScript('term-1', 'term-1:t1', 2_000_000).start('Terminal task');
    term.tool('Read', 'read', 'a.ts');
    term.end();
    feed(rec, term);
    rec.agentsChanged(['a1', 'term-1']);
    rec.agentsChanged(['x']);
    expect(rec.list().map((r) => r.agentId)).toEqual(['term-1']);
    expect(rec.get('a1', 't1')).toBeNull();
  });

  it('keeps within its caps', () => {
    const rec = make({ keepTurns: 3 });
    for (let i = 0; i < 6; i++) feed(rec, finished('a1', `t${i}`, 1_000_000 + i * 10_000));
    expect(
      make({ keepTurns: 3 })
        .list()
        .map((r) => r.turnId),
    ).toEqual(['t5', 't4', 't3']);
  });

  it('clears the history but keeps a turn that is still running', () => {
    const rec = make();
    feed(rec, finished('a1', 't1', 1_000_000));
    const running = new EventScript('a1', 't2', 2_000_000).start('Now');
    running.tool('Read', 'read', 'a.ts');
    feed(rec, running);
    expect(rec.clear()).toBe(2);
    expect(rec.list().map((r) => r.turnId)).toEqual(['t2']);
    expect(rec.get('a1', 't1')).toBeNull();
  });

  it('never throws when the database is gone (a full disk must not hurt a turn)', () => {
    const rec = make();
    db.close();
    expect(() => feed(rec, finished())).not.toThrow();
    expect(rec.list()).toHaveLength(1); // the live record still answers
    db = openBetterSqlite(':memory:');
  });
});
