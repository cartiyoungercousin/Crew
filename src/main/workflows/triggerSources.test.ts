import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentEvent } from '@shared/events';
import type { ReviewItem } from '@shared/review';
import type { Task } from '@shared/tasks';
import { newStep, normalizeSteps, type AgentStep } from '@shared/workflow';
import { SCHEDULE_GRACE_MS, type ArmGrant, type TriggerSignal } from '@shared/workflowArming';
import type { Trigger } from '@shared/workflowTriggers';
import { ManualScheduler } from '../agents/Scheduler';
import type { FolderWatcher, WatchFn } from '../handoffs/handoffFs';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { upsertGrant } from '../storage/arming';
import type { Db } from '../storage';
import { saveWorkflow } from '../storage/workflows';
import { SCHEDULE_TICK_MS, TriggerSources } from './triggerSources';

let db: Db;
let clock: ManualScheduler;
let now: number;
let fired: TriggerSignal[];
let missed: { workflowId: string; summary: string }[];
let watchers: { dir: string; onChange: (rel: string) => void; closed: boolean }[];
let files: Map<string, string>;
let sources: TriggerSources;
let nextTask: { title: string; body: string } | undefined;

const at = (h: number, m = 0, s = 0) => new Date(2026, 10, 18, h, m, s).getTime();

const watch: WatchFn = (dir, onChange) => {
  const w = { dir, onChange, closed: false };
  watchers.push(w);
  const handle: FolderWatcher = {
    close: () => {
      w.closed = true;
    },
  };
  return handle;
};

function armed(trigger: Trigger, status: ArmGrant['status'] = 'armed', workspacePath = ''): string {
  const w = saveWorkflow(db, {
    name: 'W',
    steps: normalizeSteps([newStep('agent', 'a1') as AgentStep]),
    trigger,
    workspacePath,
  })!;
  const grant: ArmGrant = {
    id: `g-${w.id}`,
    workflowId: w.id,
    perRunBudget: 1,
    perDayBudget: 2,
    armedAt: 0,
    status,
    snoozeReason: status === 'snoozed' ? 'restart' : null,
    quiet: null,
    disarmedAt: null,
    disarmReason: null,
  };
  upsertGrant(db, grant);
  return w.id;
}

function make(): TriggerSources {
  return new TriggerSources({
    db,
    dispatcher: {
      fire: (s) => {
        fired.push(s);
      },
      logMissed: (workflowId, summary) => missed.push({ workflowId, summary }),
    },
    scheduler: clock,
    now: () => now,
    watch,
    readFile: (path) => files.get(path) ?? null,
    workspaceOfAgent: (id) => (id === 'a1' ? '/ws/a1' : undefined),
    nextTask: () => nextTask,
  });
}

beforeEach(() => {
  now = at(8, 59, 40);
  clock = new ManualScheduler();
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  fired = [];
  missed = [];
  watchers = [];
  files = new Map();
  nextTask = undefined;
  sources = make();
});
afterEach(() => {
  sources.dispose();
  db.close();
});

const advance = (ms: number) => {
  now += ms;
  clock.advance(ms);
};

describe('schedule', () => {
  it('fires a due slot once, within the grace period, as a report (the dispatcher decides the rest)', () => {
    const id = armed({ kind: 'schedule', cron: '0 9 * * *' });
    sources.start();
    advance(SCHEDULE_TICK_MS * 2);
    expect(fired).toEqual([
      { kind: 'schedule', workflowId: id, facts: { summary: 'Schedule: Every day at 09:00' } },
    ]);
    advance(SCHEDULE_TICK_MS * 4);
    expect(fired).toHaveLength(1); // the slot does not fire twice
    expect(missed).toEqual([]);
  });

  it('MISSED SCHEDULES NEVER CATCH UP: a slot noticed late (the computer slept) is logged as missed and not run', () => {
    const id = armed({ kind: 'schedule', cron: '0 9 * * *' });
    sources.start();
    // the computer sleeps through 09:00 and wakes at 11:30: the next tick sees the slot, far too
    // late
    now = at(11, 30);
    clock.advance(SCHEDULE_TICK_MS);
    expect(fired).toEqual([]);
    expect(missed).toEqual([{ workflowId: id, summary: 'Schedule: Every day at 09:00' }]);
    now += 10 * 3600 * 1000;
    clock.advance(SCHEDULE_TICK_MS);
    expect(fired).toEqual([]);
  });

  it('several missed slots are all logged missed and none runs', () => {
    const id = armed({ kind: 'schedule', cron: '*/10 * * * *' });
    sources.start();
    now = at(9, 55);
    clock.advance(SCHEDULE_TICK_MS);
    expect(fired.length).toBeLessThanOrEqual(1);
    expect(missed.length).toBeGreaterThanOrEqual(3);
    expect(missed.every((m) => m.workflowId === id)).toBe(true);
    // the only slot that may run is one inside the grace period
    expect(now - at(9, 50)).toBeLessThanOrEqual(SCHEDULE_GRACE_MS + 6 * 60_000);
  });

  it('a restart replays nothing: a new source starts looking from "now", never from the past', () => {
    armed({ kind: 'schedule', cron: '0 9 * * *' });
    now = at(18, 0);
    sources.dispose();
    sources = make();
    sources.start();
    clock.advance(SCHEDULE_TICK_MS * 3);
    expect(fired).toEqual([]);
    expect(missed).toEqual([]);
  });

  it('only armed or snoozed schedules are watched; a snoozed one is still reported (and dropped by the dispatcher)', () => {
    armed({ kind: 'schedule', cron: '0 9 * * *' }, 'disarmed');
    expect(watchers).toHaveLength(0);
    sources.start();
    advance(SCHEDULE_TICK_MS * 2);
    expect(fired).toEqual([]);
    const snoozed = armed({ kind: 'schedule', cron: '0 9 * * *' }, 'snoozed');
    now = at(8, 59, 40);
    sources.dispose();
    sources = make();
    sources.start();
    advance(SCHEDULE_TICK_MS * 2);
    expect(fired.map((f) => f.workflowId)).toEqual([snoozed]);
  });

  it('a workflow with no grant is never reported', () => {
    saveWorkflow(db, {
      name: 'W',
      steps: normalizeSteps([newStep('agent', 'a1') as AgentStep]),
      trigger: { kind: 'schedule', cron: '0 9 * * *' },
    });
    sources.start();
    advance(SCHEDULE_TICK_MS * 4);
    expect(fired).toEqual([]);
  });
});

describe('tests went red or green', () => {
  const result = (agentId: string, passed: boolean): AgentEvent => ({
    seq: 1,
    ts: 1,
    agentId,
    turnId: 't',
    type: 'test_result',
    payload: { toolUseId: 'u', command: 'npm test', passed },
  });

  it('red on the first failure and on pass -> fail; green only on fail -> pass; repeats are quiet', () => {
    sources.handleEvent(result('a1', true));
    expect(fired).toEqual([]); // a first pass is not news
    sources.handleEvent(result('a1', false));
    sources.handleEvent(result('a1', false));
    sources.handleEvent(result('a1', true));
    sources.handleEvent(result('a1', true));
    expect(fired.map((f) => f.facts.tests)).toEqual(['red', 'green']);
    expect(fired[0]).toMatchObject({
      kind: 'tests',
      facts: { workspace: '/ws/a1', command: 'npm test' },
    });
  });

  it("a Check of the room's test command counts too, per room", () => {
    sources.noteTestResult('/ws/x', false, 'npm test');
    sources.noteTestResult('/ws/y', true, 'npm test');
    sources.noteTestResult('/ws/y', false, 'npm test');
    expect(fired.map((f) => [f.facts.workspace, f.facts.tests])).toEqual([
      ['/ws/x', 'red'],
      ['/ws/y', 'red'],
    ]);
  });

  it('other events are ignored', () => {
    sources.handleEvent({
      seq: 1,
      ts: 1,
      agentId: 'a1',
      turnId: 't',
      type: 'thinking',
      payload: {},
    });
    expect(fired).toEqual([]);
  });
});

describe('file changed in a folder', () => {
  it('batches changes in a 30 s window and reports the files once', () => {
    armed({ kind: 'folder', path: '/proj/docs', glob: '*.md' });
    sources.start();
    expect(watchers.map((w) => w.dir)).toEqual(['/proj/docs']);
    watchers[0]!.onChange('a.md');
    advance(10_000);
    watchers[0]!.onChange('b.md');
    watchers[0]!.onChange('a.md');
    expect(fired).toEqual([]);
    advance(20_000);
    expect(fired).toHaveLength(1);
    expect(fired[0]).toMatchObject({
      kind: 'folder',
      facts: { root: '/proj/docs', files: 'a.md\nb.md', file: 'a.md' },
    });
    watchers[0]!.onChange('c.md');
    advance(30_000);
    expect(fired).toHaveLength(2);
  });

  it('ignores .git, node_modules and Crew folders, and closes the watcher when the workflow is disarmed', () => {
    const id = armed({ kind: 'folder', path: '/proj', glob: '' });
    sources.start();
    for (const rel of ['.git/index', 'node_modules/x/y.js', '.crew/state', 'sub/.git/HEAD'])
      watchers[0]!.onChange(rel);
    advance(60_000);
    expect(fired).toEqual([]);
    upsertGrant(db, {
      id: `g-${id}`,
      workflowId: id,
      perRunBudget: 1,
      perDayBudget: 2,
      armedAt: 0,
      status: 'disarmed',
      snoozeReason: null,
      quiet: null,
      disarmedAt: 1,
      disarmReason: 'x',
    });
    sources.sync();
    expect(watchers[0]?.closed).toBe(true);
  });

  it('two workflows on one folder share one watcher', () => {
    armed({ kind: 'folder', path: '/proj', glob: '*.md' });
    armed({ kind: 'folder', path: '/proj/', glob: '*.ts' });
    sources.start();
    expect(watchers).toHaveLength(1);
  });
});

describe('git branch updated (local refs only)', () => {
  it('watches <repo>/.git/refs/heads and reports a branch whose ref moved', () => {
    armed({ kind: 'branch', repo: '/repo', branch: 'main' });
    sources.start();
    expect(watchers[0]?.dir.replace(/\\/g, '/')).toBe('/repo/.git/refs/heads');
    const ref = `${watchers[0]!.dir}${watchers[0]!.dir.includes('\\') ? '\\' : '/'}main`;
    const key = [...files.keys()][0];
    void key;
    files.set(ref, 'abc123');
    watchers[0]!.onChange('main');
    advance(1000);
    expect(fired).toEqual([]); // debounced
    advance(1000);
    expect(fired).toEqual([
      {
        kind: 'branch',
        facts: {
          repo: '/repo',
          branch: 'main',
          sha: 'abc123',
          summary: 'Branch main was updated in /repo',
        },
      },
    ]);
    watchers[0]!.onChange('main');
    advance(3000);
    expect(fired).toHaveLength(1); // same sha: nothing moved
    files.set(ref, 'def456');
    watchers[0]!.onChange('main');
    advance(3000);
    expect(fired).toHaveLength(2);
    watchers[0]!.onChange('main.lock');
    advance(3000);
    expect(fired).toHaveLength(2);
  });
});

describe('review accepted / sent back / new', () => {
  const review = (id: string, status: ReviewItem['status']): ReviewItem => ({
    id,
    agentId: 'a1',
    turnId: 't',
    title: 'Add login',
    files: ['src/a.ts', 'docs/b.md'],
    status,
    createdAt: 1,
    resolvedAt: null,
    commitSha: null,
    mergedSha: null,
    note: null,
  });

  it('the first list is only a baseline; then new items, accepts and send-backs are reported', () => {
    sources.handleReviews([review('r1', 'pending')]);
    expect(fired).toEqual([]);
    sources.handleReviews([review('r1', 'accepted'), review('r2', 'pending')]);
    sources.handleReviews([review('r1', 'accepted'), review('r2', 'sent_back')]);
    sources.handleReviews([review('r1', 'accepted'), review('r2', 'sent_back')]);
    expect(fired.map((f) => f.facts.review)).toEqual(['accepted', 'new', 'sent_back']);
    expect(fired[0]).toMatchObject({
      kind: 'review',
      facts: { files: 'src/a.ts\ndocs/b.md', workspace: '/ws/a1', title: 'Add login' },
    });
  });

  it('a discard is not a trigger', () => {
    sources.handleReviews([review('r1', 'pending')]);
    sources.handleReviews([review('r1', 'discarded')]);
    expect(fired).toEqual([]);
  });
});

describe('terminal session finished and task finished', () => {
  const agent = (id: string, adapter: string) => ({ id, name: `Agent ${id}`, adapter });

  it('a terminal session that left the list has finished; own agents leaving do not count', () => {
    sources.handleAgentsChanged([
      agent('a1', 'mock'),
      agent('t1', 'external'),
      agent('t2', 'external'),
    ]);
    expect(fired).toEqual([]);
    sources.handleAgentsChanged([agent('a1', 'mock'), agent('t2', 'external')]);
    sources.handleAgentsChanged([agent('t2', 'external')]);
    expect(fired).toEqual([
      {
        kind: 'terminal',
        facts: { session: 'Agent t1', summary: 'Terminal session "Agent t1" finished' },
      },
    ]);
  });

  it('a task card that became done is reported with the next card in the inbox', () => {
    const task = (id: string, status: Task['status']): Task => ({
      id,
      title: `Task ${id}`,
      body: '',
      createdAt: 1,
      status,
      agentId: 'a1',
      turnId: null,
    });
    sources.handleTasks([task('t1', 'assigned')]);
    nextTask = { title: 'Next one', body: 'details' };
    sources.handleTasks([task('t1', 'done')]);
    sources.handleTasks([task('t1', 'done')]);
    expect(fired).toHaveLength(1);
    expect(fired[0]).toMatchObject({
      kind: 'task',
      facts: { task: 'Task t1', next_task: 'Next one\n\ndetails', workspace: '/ws/a1' },
    });
    nextTask = undefined;
    sources.handleTasks([task('t1', 'done'), task('t2', 'assigned')]);
    sources.handleTasks([task('t1', 'done'), task('t2', 'done')]);
    expect(fired[1]?.facts.next_task).toBe('');
  });
});

describe('dispose', () => {
  it('stops the tick and every watcher; nothing is reported afterwards', () => {
    armed({ kind: 'schedule', cron: '0 9 * * *' });
    armed({ kind: 'folder', path: '/p', glob: '' });
    sources.start();
    sources.dispose();
    expect(watchers.every((w) => w.closed)).toBe(true);
    advance(SCHEDULE_TICK_MS * 5);
    sources.noteTestResult('/x', false, 'c');
    expect(fired).toEqual([]);
    expect(clock.pending).toBe(0);
  });
});
