import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GithubFact, GithubState } from '@shared/github';
import { ManualScheduler } from '../agents/Scheduler';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { TaskService } from '../tasks/tasks';
import { GithubIntake, type RoomRef } from './GithubIntake';
import { FakeRunner, failResult, issue, missingResult, okResult, readyRunner } from './ghTestKit';
import { POLL_INTERVAL_MS } from './pollSchedule';
import { GithubStore } from './store';

const MIN = 60_000;
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};

// Move the fake clock in small steps, letting the async work after each timer finish (like real
// time does)
async function advance(ms: number, step = 60_000): Promise<void> {
  for (let left = ms; left > 0; left -= step) {
    scheduler.advance(Math.min(step, left));
    await flush();
  }
}

let db: Db;
let store: GithubStore;
let tasks: TaskService;
let scheduler: ManualScheduler;
let runner: FakeRunner;
let intake: GithubIntake;
let issues: unknown[];
let rooms: RoomRef[];
let states: GithubState[];
const startTurn = vi.fn();

function build(r: FakeRunner = readyRunner(() => issues)): void {
  runner = r;
  scheduler = new ManualScheduler();
  states = [];
  store = new GithubStore(db);
  tasks = new TaskService({
    db,
    getAgent: () => ({ adapter: 'claude-cli', busy: false }),
    agents: { startTurn },
    onChanged: () => {},
    github: {
      cardOf: (id) => store.view(id),
      edited: (id) => store.markEdited(id),
      removed: (id) => store.dismiss(id),
    },
  });
  intake = new GithubIntake({
    runner,
    store,
    rooms: () => rooms,
    tasks,
    scheduler,
    now: () => scheduler.now,
    cwd: '/tmp',
    onChanged: (s) => states.push(s),
  });
}

beforeEach(() => {
  startTurn.mockReset();
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  issues = [];
  rooms = [{ id: 'r1', name: 'Widgets', folder: '/proj/widgets' }];
  build();
});
afterEach(() => {
  intake.dispose();
  db.close();
});

const listCalls = () => runner.callsOf('gh', 'issue', 'list');
const cards = () => tasks.list().filter((t) => t.github);

async function turnOn(): Promise<void> {
  intake.start();
  await flush();
  const result = await intake.setIntake('r1', true);
  expect(result).toEqual({ ok: true });
  await flush();
}

describe('intake is off until the owner turns it on', () => {
  it('start checks gh and the remote, and asks GitHub for nothing, however long it runs', async () => {
    issues = [issue(1)];
    intake.start();
    await flush();
    await advance(3 * 60 * MIN, 10 * MIN);
    expect(runner.callsOf('gh', '--version')).toHaveLength(1);
    expect(runner.callsOf('gh', 'auth', 'status')).toHaveLength(1);
    expect(runner.callsOf('git', 'remote', 'get-url', 'origin')).toHaveLength(1);
    expect(listCalls()).toHaveLength(0);
    expect(tasks.list()).toEqual([]);
    const project = intake.getState().projects[0]!;
    expect(project).toMatchObject({ repo: 'acme/widgets', intake: false });
    expect(intake.getState().gh).toMatchObject({
      state: 'ready',
      version: '2.60.1',
      account: 'octo',
    });
  });

  it('turning it on for a project asks once, now, for that repo, in that folder', async () => {
    issues = [issue(1, { labels: ['bug'] }), issue(2)];
    await turnOn();
    expect(listCalls()).toHaveLength(1);
    expect(listCalls()[0]!.args).toContain('acme/widgets');
    expect(listCalls()[0]!.cwd).toBe('/proj/widgets');
    expect(cards()).toHaveLength(2);
    expect(store.intakeOn('r1')).toBe(true);
  });

  it('turning it off stops the polling', async () => {
    await turnOn();
    await intake.setIntake('r1', false);
    const before = listCalls().length;
    await advance(60 * MIN);
    expect(listCalls()).toHaveLength(before);
  });

  it('a project with no github.com remote cannot be switched on', async () => {
    build(readyRunner(() => issues, 'https://gitlab.com/acme/widgets.git'));
    intake.start();
    await flush();
    expect(await intake.setIntake('r1', true)).toEqual({
      ok: false,
      error: 'This project has no github.com remote.',
    });
    expect(intake.getState().projects[0]).toMatchObject({ repo: null, intake: false });
    expect(listCalls()).toHaveLength(0);
  });
});

describe('issues become cards', () => {
  it('marked as GitHub cards with repo, number, url, labels and author', async () => {
    issues = [
      issue(12, {
        title: 'Flicker',
        body: 'It flickers',
        labels: ['bug', 'ui'],
        author: 'octo-cat',
      }),
    ];
    await turnOn();
    const [card] = cards();
    expect(card).toMatchObject({
      title: 'Flicker',
      body: 'It flickers',
      status: 'inbox',
      agentId: null,
      github: {
        repo: 'acme/widgets',
        number: 12,
        url: 'https://github.com/acme/widgets/issues/12',
        labels: ['bug', 'ui'],
        author: 'octo-cat',
        closed: false,
      },
    });
  });

  it('are deduplicated by repo and number', async () => {
    issues = [issue(1), issue(2)];
    await turnOn();
    await intake.refresh();
    await intake.refresh();
    expect(cards()).toHaveLength(2);
    expect(tasks.list()).toHaveLength(2);
  });

  it('an updated issue updates its card, unless the owner edited it', async () => {
    issues = [issue(1), issue(2)];
    await turnOn();
    const [one, two] = cards();
    tasks.update(two!.id, { title: 'My own title' }); // the user edits card 2

    issues = [
      issue(1, { title: 'One, renamed', body: 'new', updatedAt: '2026-11-18T09:00:00Z' }),
      issue(2, { title: 'Two, renamed', updatedAt: '2026-11-18T09:00:00Z' }),
    ];
    await intake.refresh();
    expect(tasks.list().find((t) => t.id === one!.id)).toMatchObject({
      title: 'One, renamed',
      body: 'new',
    });
    expect(tasks.list().find((t) => t.id === two!.id)).toMatchObject({ title: 'My own title' });
    expect(cards()).toHaveLength(2);
  });

  it('an assigned or finished card keeps its text', async () => {
    issues = [issue(1)];
    await turnOn();
    const [one] = cards();
    tasks.update(one!.id, { status: 'done' });
    issues = [issue(1, { title: 'Changed', updatedAt: '2026-11-18T09:00:00Z', labels: ['late'] })];
    await intake.refresh();
    const after = cards()[0]!;
    expect(after.title).toBe('Issue 1');
    expect(after.github?.labels).toEqual(['late']);
  });

  it('a closed issue marks its card closed and keeps it', async () => {
    issues = [issue(1), issue(2)];
    await turnOn();
    issues = [issue(2)];
    await intake.refresh();
    const byNumber = (n: number) => cards().find((t) => t.github?.number === n)!;
    expect(byNumber(1).github?.closed).toBe(true);
    expect(byNumber(2).github?.closed).toBe(false);
    expect(cards()).toHaveLength(2);
    // reopened
    issues = [issue(1, { updatedAt: '2026-11-19T00:00:00Z' }), issue(2)];
    await intake.refresh();
    expect(byNumber(1).github?.closed).toBe(false);
  });

  it('a closed card cannot be assigned', async () => {
    issues = [issue(1)];
    await turnOn();
    issues = [];
    await intake.refresh();
    const [card] = cards();
    expect(tasks.checkAssign(card!.id, 'agent')).toEqual({
      ok: false,
      error: 'That issue is closed on GitHub.',
    });
  });

  it('a card the owner deleted is not made again', async () => {
    issues = [issue(1), issue(2)];
    await turnOn();
    const [one] = cards();
    expect(tasks.delete(one!.id)).toEqual({ ok: true });
    await intake.refresh();
    expect(cards().map((t) => t.github?.number)).toEqual([2]);
    // not even after a restart (the note is kept)
    const store2 = new GithubStore(db);
    expect(store2.isDismissed('acme/widgets', 1)).toBe(true);
  });

  it('what intake knew survives a restart: no duplicates after one', async () => {
    issues = [issue(1), issue(2)];
    await turnOn();
    intake.dispose();
    build();
    intake.start();
    await flush();
    expect(intake.getState().projects[0]!.intake).toBe(true);
    await intake.refresh();
    expect(cards()).toHaveLength(2);
    expect(tasks.list()).toHaveLength(2);
  });

  it('50 issues, 200 issues over polls: cards, and not one turn', async () => {
    issues = Array.from({ length: 50 }, (_, i) => issue(i + 1));
    await turnOn();
    expect(cards()).toHaveLength(50);
    issues = Array.from({ length: 50 }, (_, i) => issue(i + 51));
    await intake.refresh();
    issues = Array.from({ length: 50 }, (_, i) => issue(i + 101));
    await intake.refresh();
    issues = Array.from({ length: 50 }, (_, i) => issue(i + 151));
    await intake.refresh();
    expect(cards()).toHaveLength(200);
    expect(startTurn).not.toHaveBeenCalled();
  });

  it('a full page of 50 closes nothing, because a missing issue may just be on page 2', async () => {
    issues = [issue(900)];
    await turnOn();
    issues = Array.from({ length: 50 }, (_, i) => issue(i + 1));
    await intake.refresh();
    expect(cards().find((t) => t.github?.number === 900)?.github?.closed).toBe(false);
  });
});

describe('polling', () => {
  it('asks again every 5 minutes while the app is open, not more often', async () => {
    issues = [issue(1)];
    await turnOn(); // one run now (at 0)
    expect(listCalls()).toHaveLength(1);
    await advance(4 * MIN);
    expect(listCalls()).toHaveLength(1);
    await advance(2 * MIN); // the tick after the 5 minutes
    expect(listCalls()).toHaveLength(2);
    await advance(POLL_INTERVAL_MS);
    expect(listCalls()).toHaveLength(3);
  });

  it('never two runs for a repo at once', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    issues = [issue(1)];
    await turnOn();
    const before = listCalls().length;
    runner.onCommand('gh', ['issue', 'list'], async () => {
      await gate;
      return okResult(JSON.stringify(issues));
    });
    const a = intake.refresh();
    const b = intake.refresh();
    const c = intake.setIntake('r1', true);
    await flush();
    release();
    await Promise.all([a, b, c]);
    expect(listCalls().length - before).toBe(1);
  });

  it('is paused while the computer is locked, and catches up when it is unlocked', async () => {
    issues = [issue(1)];
    await turnOn();
    intake.setPaused(true);
    const before = listCalls().length;
    await advance(30 * MIN);
    expect(listCalls()).toHaveLength(before);
    intake.setPaused(false);
    await flush();
    expect(listCalls().length).toBe(before + 1);
  });

  it('backs off when GitHub fails, and tells the owner in one quiet line', async () => {
    issues = [issue(1)];
    await turnOn();
    runner.onCommand('gh', ['issue', 'list'], failResult('HTTP 502: Bad Gateway'));
    await advance(6 * MIN);
    const afterFirst = listCalls().length;
    expect(intake.getState().projects[0]!.lastError).toBe('HTTP 502: Bad Gateway');
    // the next ticks inside the 10 minute backoff do not ask
    await advance(5 * MIN);
    expect(listCalls().length).toBe(afterFirst);
    await advance(5 * MIN);
    expect(listCalls().length).toBe(afterFirst + 1);
    // answers again: the error clears
    runner.onCommand('gh', ['issue', 'list'], okResult('[]'));
    await intake.refresh();
    expect(intake.getState().projects[0]!.lastError).toBeNull();
  });

  it('a manual refresh asks even inside a backoff', async () => {
    await turnOn();
    runner.onCommand('gh', ['issue', 'list'], failResult('boom'));
    await advance(5 * MIN);
    const n = listCalls().length;
    await intake.refresh();
    expect(listCalls().length).toBe(n + 1);
  });

  it('answers it cannot read are an error, not a crash', async () => {
    await turnOn();
    runner.onCommand('gh', ['issue', 'list'], okResult('<html>nope</html>'));
    await intake.refresh();
    expect(intake.getState().projects[0]!.lastError).toMatch(/could not read/);
    expect(cards()).toHaveLength(0);
  });
});

describe('without the GitHub CLI', () => {
  beforeEach(() => {
    build(
      new FakeRunner()
        .onCommand('gh', [], missingResult)
        .onCommand(
          'git',
          ['remote', 'get-url', 'origin'],
          okResult('git@github.com:acme/widgets.git\n'),
        ),
    );
  });

  it('says so quietly: no calls to GitHub, no refusal turned into an error state', async () => {
    intake.start();
    await flush();
    expect(intake.getState().gh).toEqual({ state: 'missing' });
    expect(await intake.setIntake('r1', true)).toEqual({
      ok: false,
      error: 'Needs the GitHub CLI (gh).',
    });
    expect(await intake.refresh()).toEqual({ ok: false, error: 'Needs the GitHub CLI (gh).' });
    await advance(2 * 60 * MIN, 10 * MIN);
    expect(listCalls()).toHaveLength(0);
    expect(intake.getState().projects[0]!.lastError).toBeNull();
    // only --version was ever tried
    expect(runner.callsOf('gh').map((c) => c.args[0])).toEqual(['--version']);
  });

  it('Check again finds gh once it is installed', async () => {
    intake.start();
    await flush();
    runner
      .onCommand('gh', ['--version'], okResult('gh version 2.60.1 (x)\n'))
      .onCommand('gh', ['auth', 'status'], okResult('', 'Logged in to github.com account octo\n'));
    await intake.recheck();
    expect(intake.getState().gh).toMatchObject({ state: 'ready' });
  });
});

describe('signed out', () => {
  it('is its own quiet state', async () => {
    build(
      new FakeRunner()
        .onCommand('gh', ['--version'], okResult('gh version 2.60.1 (x)\n'))
        .onCommand(
          'gh',
          ['auth', 'status'],
          failResult('You are not logged into any GitHub hosts. Run gh auth login'),
        )
        .onCommand(
          'git',
          ['remote', 'get-url', 'origin'],
          okResult('git@github.com:acme/widgets.git\n'),
        ),
    );
    intake.start();
    await flush();
    expect(intake.getState().gh).toEqual({ state: 'signed-out', version: '2.60.1' });
    expect((await intake.setIntake('r1', true)).ok).toBe(false);
  });

  it('a login that expires between polls moves to signed out', async () => {
    await turnOn();
    runner.onCommand(
      'gh',
      ['issue', 'list'],
      failResult('To get started with GitHub CLI, please run:  gh auth login'),
    );
    await intake.refresh();
    expect(intake.getState().gh).toMatchObject({ state: 'signed-out' });
    expect(intake.getState().projects[0]!.lastError).toMatch(/not signed in/);
  });
});

describe('the labelled fact', () => {
  it('is emitted for new labels, to whoever listens, and starts nothing', async () => {
    const facts: GithubFact[] = [];
    intake.onFact((f) => facts.push(f));
    issues = [issue(1, { labels: ['bug'] })];
    await turnOn();
    issues = [issue(1, { labels: ['bug', 'ready'], updatedAt: '2026-11-18T00:00:00Z' })];
    await intake.refresh();
    expect(facts).toEqual([
      { type: 'github_issue_labelled', repo: 'acme/widgets', number: 1, label: 'bug' },
      { type: 'github_issue_labelled', repo: 'acme/widgets', number: 1, label: 'ready' },
    ]);
    expect(startTurn).not.toHaveBeenCalled();
  });

  it('a listener that throws does not stop intake', async () => {
    intake.onFact(() => {
      throw new Error('boom');
    });
    issues = [issue(1, { labels: ['bug'] })];
    await turnOn();
    expect(cards()).toHaveLength(1);
  });
});
