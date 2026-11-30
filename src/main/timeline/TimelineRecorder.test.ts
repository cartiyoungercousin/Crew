import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentEvent, AgentEventPayloads, AgentEventType } from '@shared/events';
import { TimelineLog } from '@shared/timeline';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { latestVersion, migrations, runMigrations } from '../storage/migrations';
import { countTimelineRows, listTimelineRows } from '../storage/timeline';
import type { Db } from '../storage/types';
import { TimelineRecorder } from './TimelineRecorder';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

let seq = 0;
function ev<K extends AgentEventType>(
  type: K,
  payload: AgentEventPayloads[K],
  ts: number,
  agentId = 'a',
): AgentEvent {
  return { seq: ++seq, agentId, turnId: 't', ts, type, payload } as AgentEvent;
}
const note = (text: string, ts: number, agentId = 'a') => ev('note', { text }, ts, agentId);

describe('migration 18: the timeline table', () => {
  it('is the newest version and makes timeline_events', () => {
    expect(latestVersion()).toBeGreaterThanOrEqual(18);
    expect(migrations.some((m) => m.version === 18)).toBe(true);
    const cols = db.all<{ name: string }>('PRAGMA table_info(timeline_events)').map((c) => c.name);
    expect(cols).toEqual(['agent_id', 'id', 'ts', 'kind', 'tone', 'text']);
  });

  it('has no reserved range any more: the versions are contiguous from 1 (12 to 15 are Crew House, 19 the character source)', () => {
    expect(migrations.map((m) => m.version)).toEqual(
      Array.from({ length: migrations.length }, (_, i) => i + 1),
    );
  });
});

describe('TimelineRecorder: a replay', () => {
  it('writes no line for a turn that only shows what a session last said', () => {
    const rec = new TimelineRecorder({ db, now: () => 1000 });
    rec.handleEvent({ ...ev('turn_start', { userMessage: 'old' }, 100), replay: true });
    rec.handleEvent({ ...ev('turn_end', { reason: 'done' }, 300), replay: true });
    expect(rec.list()).toEqual([]);
  });
});

describe('TimelineRecorder', () => {
  it('stores the same lines the window would show, newest first', () => {
    const rec = new TimelineRecorder({ db, now: () => 1000 });
    rec.handleEvent(ev('turn_start', { userMessage: 'Fix the bug' }, 100));
    rec.handleEvent(ev('file_write', { path: 'C:/w/src/app.ts' }, 200));
    rec.handleEvent(ev('turn_end', { reason: 'done' }, 300));
    // events without a line (streamed text and the like) store nothing
    rec.handleEvent(ev('message_delta', { text: 'hi' }, 400));
    expect(rec.list().map((e) => e.text)).toEqual([
      'Finished the turn',
      'Changed app.ts',
      'Started: Fix the bug',
    ]);
  });

  it('remembers what a request asked, so "You allowed" says what', () => {
    const rec = new TimelineRecorder({ db, now: () => 1000 });
    rec.handleEvent(
      ev(
        'tool_request',
        {
          requestId: 'r1',
          toolUseId: 'u1',
          tool: 'Bash',
          kind: 'command',
          target: 'npm test',
          workspace: 'C:/w',
          alwaysAllowKey: null,
        },
        100,
      ),
    );
    rec.handleEvent(ev('approval_resolved', { requestId: 'r1', decision: 'allow_once' }, 200));
    expect(rec.list()[0]!.text).toContain('You allowed');
    expect(rec.list()[0]!.text).toContain('npm test');
  });

  it('survives a restart: a new recorder (and a new window log) reads the same lines back', () => {
    const first = new TimelineRecorder({ db, now: () => 1000 });
    first.handleEvent(note('before the reload', 500));
    const second = new TimelineRecorder({ db, now: () => 2000 });
    const log = new TimelineLog();
    log.load(second.list());
    expect(log.entries().map((e) => e.text)).toEqual(['before the reload']);
  });

  it('does not repeat a line the window already has when the history is merged in', () => {
    const rec = new TimelineRecorder({ db, now: () => 1000 });
    const event = note('same', 500);
    rec.handleEvent(event);
    const log = new TimelineLog();
    expect(log.push(event)).not.toBeNull(); // the live event
    log.load(rec.list());
    expect(log.entries()).toHaveLength(1);
    // a new app run restarts seq at 1: the same seq at another time is another line
    log.push({ ...note('next run', 9000), seq: event.seq } as AgentEvent);
    expect(log.entries().map((e) => e.text)).toEqual(['next run', 'same']);
  });

  it('keeps at most 500 rows', () => {
    const rec = new TimelineRecorder({ db, now: () => 10_000 });
    for (let i = 0; i < 530; i++) rec.handleEvent(note(`n${i}`, 5000 + i));
    expect(rec.list()).toHaveLength(500);
    expect(countTimelineRows(db)).toBeLessThanOrEqual(530);
    rec.list();
    expect(countTimelineRows(db)).toBe(500); // ...and always before it is read
    expect(rec.list()[0]!.text).toBe('n529');
    expect(rec.list().at(-1)!.text).toBe('n30');
  });

  it('drops lines older than 7 days', () => {
    const day = 24 * 60 * 60 * 1000;
    const now = 30 * day;
    const rec = new TimelineRecorder({ db, now: () => now });
    rec.handleEvent(note('eight days ago', now - 8 * day));
    rec.handleEvent(note('six days ago', now - 6 * day));
    expect(rec.list().map((e) => e.text)).toEqual(['six days ago']);
    expect(listTimelineRows(db).map((e) => e.text)).toEqual(['six days ago']);
  });

  it('forgets the lines of an agent that was removed, but not at the first agent list', () => {
    const rec = new TimelineRecorder({ db, now: () => 1000 });
    rec.handleEvent(note('mine', 100, 'a'));
    rec.handleEvent(note('theirs', 200, 'b'));
    rec.agentsChanged([]); // the first list (maybe empty while loading) deletes nothing
    expect(rec.list()).toHaveLength(2);
    rec.agentsChanged(['a', 'b']);
    rec.agentsChanged(['a']);
    expect(rec.list().map((e) => e.text)).toEqual(['mine']);
  });

  it('never throws, even when the database is closed', () => {
    const rec = new TimelineRecorder({ db, now: () => 1000 });
    db.close();
    expect(() => rec.handleEvent(note('x', 1))).not.toThrow();
    db = openBetterSqlite(':memory:'); // for afterEach
  });

  it('records a call line (kind call) with a unique id, next to the event lines', () => {
    const rec = new TimelineRecorder({ db, now: () => 5000 });
    rec.handleEvent(note('hello', 4000));
    rec.record({ agentId: 'a', kind: 'call', tone: 'warn', text: 'Called you: usage limit' });
    rec.record({
      agentId: 'a',
      kind: 'call',
      tone: 'neutral',
      text: 'You answered the call: usage limit',
    });
    const lines = rec.list();
    expect(lines.map((e) => e.text)).toEqual([
      'You answered the call: usage limit',
      'Called you: usage limit',
      'hello',
    ]);
    expect(lines.filter((e) => e.kind === 'call')).toHaveLength(2);
    expect(new Set(lines.map((e) => e.id)).size).toBe(3);
  });
});
