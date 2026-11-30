import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import type { ReviewItem } from '@shared/review';
import type { AgentAdapter, EmitEvent } from '../agents/AgentAdapter';
import { AgentManager } from '../agents/AgentManager';
import { UsageMeter } from '../agents/UsageMeter';
import { mintTicket } from '../agents/tickets';
import { mintConfirm } from '../git/confirm';
import { SnapshotService, rewindSubject } from '../git/snapshots';
import { prepareIsolatedWorkspace } from '../git/worktrees';
import { seedDefaultAgent } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { ReviewService } from './review';
// Real git on Windows is slow under a busy full-suite run; give these repo-backed tests room
vi.setConfig({ testTimeout: 90_000, hookTimeout: 30_000 });

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();

beforeAll(() => {
  // the user's identity, for the commits the review desk makes in the test repositories
  process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Owner';
  process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 'owner@example.com';
});

interface Harness {
  base: string;
  db: Db;
  agentId: string;
  workspace: string;
  meter: UsageMeter;
  manager: AgentManager;
  snapshots: SnapshotService;
  reviews: ReviewService;
  changes: ReviewItem[][];
  spy: {
    send: ReturnType<typeof vi.fn>;
    approve: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  };
  turn: (
    message: string,
    edit: (workspace: string) => void,
    options?: { writes?: string[]; reason?: 'done' | 'error' | 'stopped'; wait?: boolean },
  ) => Promise<string>;
}

interface HarnessOptions {
  /** Make the agent work in a Crew worktree of this repository */
  repo?: string;
  files?: Record<string, string>;
  snapshotsEnabled?: boolean;
  adapter?: 'claude-cli' | 'external-ish';
}

async function harness(options: HarnessOptions = {}): Promise<Harness> {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'crew review ')));
  const db = openBetterSqlite(':memory:');
  runMigrations(db);
  const agentId = seedDefaultAgent(db, base)!.id;
  let workspace = join(base, 'ws');
  let worktreeOf: string | null = null;
  let baseBranch: string | null = null;
  if (options.repo) {
    const prepared = await prepareIsolatedWorkspace(options.repo, 'scout');
    if (prepared.kind !== 'created') throw new Error('worktree not created');
    workspace = prepared.workspacePath;
    worktreeOf = prepared.repoRoot;
    baseBranch = prepared.baseBranch;
  } else {
    mkdirSync(workspace);
    for (const [name, text] of Object.entries(options.files ?? { 'a.txt': 'one\n' })) {
      mkdirSync(join(workspace, name, '..'), { recursive: true });
      writeFileSync(join(workspace, name), text);
    }
  }
  db.run(
    'UPDATE agents SET workspace_path = ?, adapter = ?, worktree_of = ?, base_branch = ? WHERE id = ?',
    [workspace, 'claude-cli', worktreeOf, baseBranch, agentId],
  );
  const meter = new UsageMeter();
  const spy = { send: vi.fn(), approve: vi.fn(), stop: vi.fn(), dispose: vi.fn() };
  let emitFor: (event: Omit<RawAgentEvent, 'agentId'>) => void = () => {};
  const changes: ReviewItem[][] = [];
  // (assigned below: the manager and the service refer to each other)
  // eslint-disable-next-line prefer-const
  let manager: AgentManager;
  // eslint-disable-next-line prefer-const
  let reviews: ReviewService;
  const snapshots = new SnapshotService({
    db,
    shadowRoot: join(base, 'snapshots'),
    getAgent: (id) => {
      const s = manager.get(id);
      return s ? { workspacePath: s.config.workspacePath, busy: s.busy } : undefined;
    },
    isWorkspaceBusy: () => false,
  });
  manager = new AgentManager({
    db,
    meter,
    workspaceRoot: base,
    onEvent: (m) => reviews.handleEvent(m.event),
    cli: { getCliPath: () => null },
    adapterFactory: (_c: AgentConfig, emit: EmitEvent): AgentAdapter => {
      emitFor = (event) => emit({ ...event, agentId } as RawAgentEvent);
      return spy;
    },
    beforeTurn: {
      applies: () => options.snapshotsEnabled !== false,
      run: ({ agentId: id, turnId, workspacePath, signal }) =>
        snapshots.snapshot(id, turnId, workspacePath, { signal }),
      // A busy full-suite run can make git slower than the app's 4 s cap; the tests need the
      // snapshot.
      capMs: 60_000,
    },
  });
  reviews = new ReviewService({
    db,
    snapshots,
    getAgent: (id) => {
      const s = manager.get(id);
      return s
        ? {
            name: s.config.name,
            adapter: s.config.adapter,
            workspacePath: s.config.workspacePath,
            busy: s.busy,
            ...(s.config.worktreeOf ? { worktreeOf: s.config.worktreeOf } : {}),
            ...(s.config.baseBranch !== undefined ? { baseBranch: s.config.baseBranch } : {}),
          }
        : undefined;
    },
    agents: manager,
    onChanged: (list) => changes.push(list),
  });
  const settle = () => new Promise((r) => setTimeout(r, 20));
  const turn: Harness['turn'] = async (message, edit, opts = {}) => {
    const before = spy.send.mock.calls.length;
    const started = manager.startTurn(agentId, message, mintTicket('test'));
    if (!started.ok) throw new Error(started.error);
    const sendBy = Date.now() + 60_000;
    while (spy.send.mock.calls.length === before && Date.now() < sendBy) await settle();
    edit(workspace);
    for (const path of opts.writes ?? []) {
      emitFor({ type: 'file_write', turnId: started.turnId, payload: { path } });
    }
    emitFor({
      type: 'turn_end',
      turnId: started.turnId,
      payload: { reason: opts.reason ?? 'done' },
    });
    if (opts.wait !== false) {
      const had = changes.length;
      const changedBy = Date.now() + 30_000;
      while (changes.length === had && Date.now() < changedBy) await settle();
    } else {
      for (let i = 0; i < 15; i++) await settle();
    }
    return started.turnId;
  };
  return { base, db, agentId, workspace, meter, manager, snapshots, reviews, changes, spy, turn };
}

function newRepo(base: string): string {
  const repo = join(base, 'my app'); // a space in the folder name on purpose
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 'o@example.com');
  git(repo, 'config', 'user.name', 'Owner');
  writeFileSync(join(repo, 'a.txt'), 'one\ntwo\nthree\n');
  writeFileSync(join(repo, 'b.txt'), 'bee\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'first');
  return repo;
}

function rmFolder(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch {
    // a leftover temp folder is not a test failure
  }
}

const read = (path: string): string => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');

let h: Harness;
const cleanups: (() => void)[] = [];
async function make(options?: HarnessOptions): Promise<Harness> {
  h = await harness(options);
  cleanups.push(() => {
    h.manager.dispose();
    h.reviews.dispose();
    h.db.close();
    rmFolder(h.base);
  });
  return h;
}
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 150));
  for (const fn of cleanups.splice(0)) fn();
});

const pending = () => h.reviews.list().filter((r) => r.status === 'pending');

describe('a finished turn that changed files becomes a review item', () => {
  it('on turn_end done: title from the owner’s first line, files from the folder, status pending', async () => {
    await make();
    const turnId = await h.turn(
      'Fix the typo in a.txt\nand tidy up',
      (ws) => {
        writeFileSync(join(ws, 'a.txt'), 'two\n');
        writeFileSync(join(ws, 'new.md'), '# hi\n');
      },
      { writes: ['a.txt'] },
    );
    const [item] = h.reviews.list();
    expect(h.reviews.list()).toHaveLength(1);
    expect(item).toMatchObject({
      agentId: h.agentId,
      turnId,
      title: 'Fix the typo in a.txt',
      status: 'pending',
      files: ['a.txt', 'new.md'],
      commitSha: null,
      mergedSha: null,
      note: null,
    });
    expect(item!.id).toBeTruthy();
    expect(h.changes.length).toBeGreaterThan(0);
  });

  it('creates nothing when the turn changed nothing, failed, or was stopped', async () => {
    await make();
    await h.turn('look around', () => {}, { wait: false });
    await h.turn('crash', (ws) => writeFileSync(join(ws, 'x.txt'), 'x'), {
      reason: 'error',
      wait: false,
    });
    await h.turn('stopped', (ws) => writeFileSync(join(ws, 'y.txt'), 'y'), {
      reason: 'stopped',
      wait: false,
    });
    expect(h.reviews.list()).toEqual([]);
  });

  it('a review is made once per turn, and each turn gets its own', async () => {
    await make();
    await h.turn('one', (ws) => writeFileSync(join(ws, 'a.txt'), 'A\n'));
    await h.turn('two', (ws) => writeFileSync(join(ws, 'a.txt'), 'B\n'));
    const items = h.reviews.list();
    expect(items.map((i) => i.title)).toEqual(['two', 'one']); // newest first
    expect(new Set(items.map((i) => i.turnId)).size).toBe(2);
  });

  it('without a restore point (the agent keeps none) it uses what the agent reported, relative to the folder', async () => {
    await make({ snapshotsEnabled: false });
    await h.turn('write a report', (ws) => writeFileSync(join(ws, 'report.md'), 'r'), {
      writes: [join(h.workspace, 'report.md'), 'sub\\other.txt', '..\\outside.txt'],
    });
    const [item] = h.reviews.list();
    expect(item!.files).toEqual(
      ['sub/other.txt', 'report.md', expect.stringMatching(/outside\.txt$/)].sort(),
    );
    const diff = await h.reviews.getDiff(item!.id);
    expect(diff).toMatchObject({ ok: false });
    expect(diff.ok ? '' : diff.error).toMatch(/no saved copy of the folder/);
  });

  it('does not review a terminal session', async () => {
    await make();
    h.db.run("UPDATE agents SET adapter = 'mock' WHERE id = ?", [h.agentId]); // (still a normal agent)
    const reviews = new ReviewService({
      db: h.db,
      snapshots: h.snapshots,
      getAgent: () => ({ name: 'T', adapter: 'external', workspacePath: h.workspace, busy: false }),
      agents: h.manager,
      onChanged: () => {},
    });
    reviews.handleEvent({
      type: 'turn_start',
      agentId: h.agentId,
      turnId: 't9',
      seq: 1,
      ts: 1,
      payload: { userMessage: 'x' },
    });
    reviews.handleEvent({
      type: 'file_write',
      agentId: h.agentId,
      turnId: 't9',
      seq: 2,
      ts: 2,
      payload: { path: 'a' },
    });
    reviews.handleEvent({
      type: 'turn_end',
      agentId: h.agentId,
      turnId: 't9',
      seq: 3,
      ts: 3,
      payload: { reason: 'done' },
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(reviews.list()).toEqual([]);
  });
});

describe('getReviewDiff', () => {
  it('shows exactly what the turn changed: modified, added and deleted files, with hunks', async () => {
    await make({
      files: { 'a.txt': 'one\ntwo\nthree\n', 'gone.txt': 'bye\n', 'src/keep.ts': 'k\n' },
    });
    await h.turn('edit', (ws) => {
      writeFileSync(join(ws, 'a.txt'), 'one\nTWO\nthree\n');
      writeFileSync(join(ws, 'added.txt'), 'new line\n');
      rmSync(join(ws, 'gone.txt'));
    });
    const [item] = h.reviews.list();
    const diff = await h.reviews.getDiff(item!.id);
    expect(diff.ok).toBe(true);
    if (!diff.ok) return;
    expect(diff.files).toEqual([
      { path: 'a.txt', status: 'modified', binary: false, additions: 1, deletions: 1 },
      { path: 'added.txt', status: 'added', binary: false, additions: 1, deletions: 0 },
      { path: 'gone.txt', status: 'deleted', binary: false, additions: 0, deletions: 1 },
    ]);
    expect(diff.text).toContain('diff --git a/a.txt b/a.txt');
    expect(diff.text).toContain('-two');
    expect(diff.text).toContain('+TWO');
    expect(diff.text).toContain('+new line');
    expect(diff.text).toContain('-bye');
    expect(diff.text).not.toContain('keep.ts'); // untouched files are not in it
    expect(diff).toMatchObject({ truncated: false, omitted: [], live: false });
  });

  it('works for a git repository too, and for paths with spaces and non-ASCII names', async () => {
    await make();
    const repo = newRepo(h.base);
    const second = await harness({ repo });
    cleanups.push(() => {
      second.manager.dispose();
      second.reviews.dispose();
      second.db.close();
      rmFolder(second.base);
    });
    await second.turn('go', (ws) => {
      mkdirSync(join(ws, 'my docs'), { recursive: true });
      writeFileSync(join(ws, 'my docs', 'ünï cödé.txt'), 'hello\n');
      writeFileSync(join(ws, 'a.txt'), 'one\ntwo\nTHREE\n');
    });
    const [item] = second.reviews.list();
    expect(item!.files).toEqual(['a.txt', 'my docs/ünï cödé.txt']);
    const diff = await second.reviews.getDiff(item!.id);
    expect(diff.ok && diff.text).toContain('+THREE');
    expect(diff.ok && diff.text).toContain('+hello');
    // the user's repository is untouched: nothing staged, the crew branch has no new commit
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'log', '--oneline').split('\n')).toHaveLength(1);
  });

  it('lists binary files without showing them', async () => {
    await make();
    await h.turn('image', (ws) => {
      writeFileSync(
        join(ws, 'logo.png'),
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0, 0, 255, 254]),
      );
      writeFileSync(join(ws, 'a.txt'), 'changed\n');
    });
    const diff = await h.reviews.getDiff(h.reviews.list()[0]!.id);
    if (!diff.ok) throw new Error(diff.error);
    expect(diff.files.find((f) => f.path === 'logo.png')).toEqual({
      path: 'logo.png',
      status: 'added',
      binary: true,
      additions: null,
      deletions: null,
    });
    expect(diff.text).not.toContain('logo.png');
    expect(diff.text).toContain('a.txt');
  });

  it('caps the size: a huge file is cut and named, small ones still show', async () => {
    await make();
    const lines = Array.from(
      { length: 30_000 },
      (_, i) => `line number ${i} of a very long generated file`,
    ).join('\n');
    await h.turn('big', (ws) => {
      writeFileSync(join(ws, 'huge.txt'), lines);
      writeFileSync(join(ws, 'small.txt'), 'tiny\n');
    });
    const diff = await h.reviews.getDiff(h.reviews.list()[0]!.id);
    if (!diff.ok) throw new Error(diff.error);
    expect(diff.truncated).toBe(true);
    expect(diff.omitted).toContain('huge.txt');
    expect(diff.text.length).toBeLessThan(700_000);
    expect(diff.text).toContain('+tiny');
    expect(diff.text).toMatch(/not shown \(too large\)/);
    expect(diff.files.map((f) => f.path)).toEqual(['huge.txt', 'small.txt']); // the list is complete
  });

  it('stays the same when the folder changes afterwards (the turn’s end state is saved)', async () => {
    await make();
    await h.turn('edit', (ws) => writeFileSync(join(ws, 'a.txt'), 'turn result\n'));
    const id = h.reviews.list()[0]!.id;
    const first = await h.reviews.getDiff(id);
    writeFileSync(join(h.workspace, 'a.txt'), 'edited later by the owner\n');
    writeFileSync(join(h.workspace, 'later.txt'), 'later\n');
    const second = await h.reviews.getDiff(id);
    expect(second).toEqual(first);
    expect(second.ok && second.text).toContain('+turn result');
    expect(second.ok && second.text).not.toContain('later');
  });

  it('an unknown review is a friendly error, and a diff never changes the folder', async () => {
    await make();
    expect(await h.reviews.getDiff('nope')).toEqual({ ok: false, error: 'That review is gone.' });
    await h.turn('edit', (ws) => writeFileSync(join(ws, 'a.txt'), 'x\n'));
    const before = read(join(h.workspace, 'a.txt'));
    await h.reviews.getDiff(h.reviews.list()[0]!.id);
    expect(read(join(h.workspace, 'a.txt'))).toBe(before);
  });
});

describe('accept', () => {
  it('keeps the changes: marks the item accepted and touches no file and no repository', async () => {
    await make();
    await h.turn('edit', (ws) => writeFileSync(join(ws, 'a.txt'), 'kept\n'));
    const id = h.reviews.list()[0]!.id;
    const result = await h.reviews.accept({ reviewId: id });
    expect(result).toMatchObject({ ok: true, review: { id, status: 'accepted' } });
    expect(read(join(h.workspace, 'a.txt'))).toBe('kept\n');
    expect(h.reviews.get(id)!.resolvedAt).not.toBeNull();
    expect(await h.reviews.accept({ reviewId: id })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/already accepted/),
    });
    expect(await h.reviews.accept({ reviewId: 'nope' })).toMatchObject({ ok: false });
  });

  describe('with a commit, in a Crew worktree', () => {
    let repo: string;
    let id: string;
    beforeEach(async () => {
      const base = realpathSync(mkdtempSync(join(tmpdir(), 'crew repo ')));
      repo = newRepo(base);
      await make({ repo });
      cleanups.push(() => rmFolder(base));
      await h.turn('Improve a.txt', (ws) => {
        writeFileSync(join(ws, 'a.txt'), 'one\ntwo\nthree\nfour\n');
        writeFileSync(join(ws, 'fresh.txt'), 'fresh\n');
      });
      id = h.reviews.list()[0]!.id;
    });
    const token = (subject = () => id) => mintConfirm('commit-review', subject());

    it('commits only with the owner’s confirm token and message', async () => {
      const worktree = h.workspace;
      const head = git(worktree, 'rev-parse', 'HEAD');
      // no token, a forged object, a token for another review, another action, an empty message:
      // all refused
      for (const confirmToken of [
        undefined,
        null,
        {} as never,
        mintConfirm('commit-review', 'other'),
        mintConfirm('rewind', id),
      ]) {
        const refused = await h.reviews.accept(
          { reviewId: id, commit: { message: 'm' } },
          { confirmToken },
        );
        expect(refused).toMatchObject({ ok: false });
      }
      expect(
        await h.reviews.accept(
          { reviewId: id, commit: { message: '   ' } },
          { confirmToken: token() },
        ),
      ).toMatchObject({
        ok: false,
        error: expect.stringMatching(/commit message/),
      });
      expect(git(worktree, 'rev-parse', 'HEAD')).toBe(head);
      expect(h.reviews.get(id)!.status).toBe('pending');

      const spent = token();
      const result = await h.reviews.accept(
        { reviewId: id, commit: { message: 'Improve a.txt (Scout)' } },
        { confirmToken: spent },
      );
      expect(result).toMatchObject({ ok: true, review: { status: 'accepted' } });
      const sha = h.reviews.get(id)!.commitSha!;
      expect(sha).toBe(git(worktree, 'rev-parse', 'HEAD'));
      expect(git(worktree, 'log', '-1', '--format=%s')).toBe('Improve a.txt (Scout)');
      expect(git(worktree, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort()).toEqual([
        'a.txt',
        'fresh.txt',
      ]);
      expect(git(worktree, 'status', '--porcelain')).toBe('');
      // the user's own checkout is untouched
      expect(git(repo, 'status', '--porcelain')).toBe('');
      expect(git(repo, 'log', '--oneline').split('\n')).toHaveLength(1);
      // a token works once
      expect(
        await h.reviews.accept(
          { reviewId: id, commit: { message: 'again' } },
          { confirmToken: spent },
        ),
      ).toMatchObject({ ok: false });
    });

    it('commits only the review’s files', async () => {
      writeFileSync(join(h.workspace, 'b.txt'), 'someone else edited this\n');
      await h.reviews.accept(
        { reviewId: id, commit: { message: 'only mine' } },
        { confirmToken: token() },
      );
      expect(
        git(h.workspace, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(),
      ).toEqual(['a.txt', 'fresh.txt']);
      expect(git(h.workspace, 'status', '--porcelain')).toContain('b.txt');
    });

    it('commits a review whose file a later turn made and removed again (git never knew it)', async () => {
      rmSync(join(h.workspace, 'fresh.txt'));
      const result = await h.reviews.accept(
        { reviewId: id, commit: { message: 'without fresh' } },
        { confirmToken: token() },
      );
      expect(result).toMatchObject({ ok: true, review: { status: 'accepted' } });
      expect(git(h.workspace, 'show', '--name-only', '--format=', 'HEAD')).toBe('a.txt');
    });

    it('still commits the deletion of a file git tracks', async () => {
      rmSync(join(h.workspace, 'a.txt'));
      const result = await h.reviews.accept(
        { reviewId: id, commit: { message: 'a is gone' } },
        { confirmToken: token() },
      );
      expect(result).toMatchObject({ ok: true });
      expect(git(h.workspace, 'show', '--name-status', '--format=', 'HEAD').split('\n')).toEqual([
        'D\ta.txt',
        'A\tfresh.txt',
      ]);
    });

    it('says so when there is nothing left to commit, and still accepts', async () => {
      git(h.workspace, 'add', '-A');
      git(h.workspace, 'commit', '-q', '-m', 'owner committed it already');
      const result = await h.reviews.accept(
        { reviewId: id, commit: { message: 'm' } },
        { confirmToken: token() },
      );
      expect(result).toMatchObject({ ok: true, note: expect.stringMatching(/already committed/) });
      expect(git(h.workspace, 'log', '--oneline').split('\n')).toHaveLength(2); // no extra commit
    });

    it('refuses while the agent is working', async () => {
      h.manager.startTurn(h.agentId, 'busy', mintTicket('test'));
      expect(h.manager.get(h.agentId)!.busy).toBe(true);
      expect(
        await h.reviews.accept(
          { reviewId: id, commit: { message: 'm' } },
          { confirmToken: token() },
        ),
      ).toMatchObject({
        ok: false,
        error: expect.stringMatching(/working/),
      });
    });
  });

  it('refuses a commit for an agent that works directly in the owner’s folder', async () => {
    await make();
    await h.turn('edit', (ws) => writeFileSync(join(ws, 'a.txt'), 'x\n'));
    const id = h.reviews.list()[0]!.id;
    const result = await h.reviews.accept(
      { reviewId: id, commit: { message: 'm' } },
      { confirmToken: mintConfirm('commit-review', id) },
    );
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/not in an isolated copy/),
    });
    expect(h.reviews.get(id)!.status).toBe('pending');
  });
});

describe('mergeWorktree', () => {
  let repo: string;
  let id: string;
  const merge = (over: { token?: ReturnType<typeof mintConfirm> | null; message?: string } = {}) =>
    h.reviews.mergeWorktree(id, {
      confirmToken: over.token === undefined ? mintConfirm('merge-worktree', id) : over.token,
      ...(over.message ? { message: over.message } : {}),
    });
  const accept = async (commit = true) => {
    const r = await h.reviews.accept(
      commit ? { reviewId: id, commit: { message: 'Add four' } } : { reviewId: id },
      commit ? { confirmToken: mintConfirm('commit-review', id) } : {},
    );
    if (!r.ok) throw new Error(r.error);
  };

  beforeEach(async () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'crew merge ')));
    repo = newRepo(base);
    await make({ repo });
    cleanups.push(() => rmFolder(base));
    await h.turn('Add a line', (ws) => writeFileSync(join(ws, 'a.txt'), 'one\ntwo\nthree\nfour\n'));
    id = h.reviews.list()[0]!.id;
  });

  it('needs the owner’s confirm token (none, forged, wrong review, wrong action all refused)', async () => {
    await accept();
    const head = git(repo, 'rev-parse', 'HEAD');
    for (const token of [
      null,
      {} as never,
      mintConfirm('merge-worktree', 'other'),
      mintConfirm('commit-review', id),
    ]) {
      expect(await merge({ token })).toMatchObject({ ok: false, code: 'needs-confirm' });
    }
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(head);
  });

  it('is refused until the changes are accepted', async () => {
    expect(await merge()).toMatchObject({ ok: false, code: 'not-accepted' });
    expect(
      await h.reviews.mergeWorktree('missing', {
        confirmToken: mintConfirm('merge-worktree', 'missing'),
      }),
    ).toMatchObject({
      ok: false,
      code: 'unknown',
    });
  });

  it('refuses while the isolated copy has uncommitted changes (they would be left out)', async () => {
    await accept(false); // accepted but not committed
    expect(await merge()).toMatchObject({ ok: false, code: 'dirty-worktree' });
    expect(git(repo, 'log', '--oneline').split('\n')).toHaveLength(1);
  });

  it('refuses when the owner’s checkout is not clean, and leaves it exactly as it was', async () => {
    await accept();
    writeFileSync(join(repo, 'wip.txt'), 'owner work in progress\n');
    writeFileSync(join(repo, 'b.txt'), 'bee changed\n');
    const head = git(repo, 'rev-parse', 'HEAD');
    const status = git(repo, 'status', '--porcelain');
    const result = await merge();
    expect(result).toMatchObject({
      ok: false,
      code: 'dirty-main',
      error: expect.stringMatching(/Nothing was merged/),
    });
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(repo, 'status', '--porcelain')).toBe(status);
    expect(read(join(repo, 'wip.txt'))).toBe('owner work in progress\n');
    expect(h.reviews.get(id)!.mergedSha).toBeNull();
  });

  it('refuses when the checkout is on another branch than the work started from (and never switches it)', async () => {
    await accept();
    git(repo, 'checkout', '-q', '-b', 'feature');
    const result = await merge();
    expect(result).toMatchObject({
      ok: false,
      code: 'wrong-branch',
      error: expect.stringMatching(/feature.*main/),
    });
    expect(git(repo, 'branch', '--show-current')).toBe('feature');
  });

  it('merges the crew branch into the base branch with a merge commit, and never pushes', async () => {
    await accept();
    git(repo, 'remote', 'add', 'origin', join(h.base, 'does-not-exist.git')); // a push would fail loudly
    const before = git(repo, 'rev-parse', 'HEAD');
    const result = await merge({ message: 'Bring in Scout’s line' });
    expect(result).toMatchObject({
      ok: true,
      branch: 'crew/scout',
      into: 'main',
      alreadyMerged: false,
    });
    if (!result.ok) return;
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(result.sha);
    expect(result.sha).not.toBe(before);
    expect(git(repo, 'log', '-1', '--format=%s')).toBe('Bring in Scout’s line');
    expect(git(repo, 'log', '-1', '--format=%P').split(' ')).toHaveLength(2);
    expect(read(join(repo, 'a.txt'))).toContain('four');
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(h.reviews.get(id)).toMatchObject({ status: 'accepted', mergedSha: result.sha });
    expect(git(repo, 'branch', '--list', 'crew/scout')).toContain('crew/scout');
    expect(git(repo, 'config', '--get', 'remote.origin.url')).toBeTruthy();
  });

  it('merging again says it is already merged and changes nothing', async () => {
    await accept();
    const first = await merge();
    if (!first.ok) throw new Error(first.error);
    const second = await merge();
    expect(second).toMatchObject({ ok: true, alreadyMerged: true, sha: first.sha });
    expect(git(repo, 'log', '--oneline').split('\n').length).toBe(3); // first, the work, the merge
  });

  it('on a conflict it aborts: the repository is exactly as it was, and the files are named', async () => {
    await accept();
    // the user changed the same line in the meantime
    writeFileSync(join(repo, 'a.txt'), 'one\ntwo\nthree\nOWNER LINE\n');
    git(repo, 'commit', '-q', '-am', 'owner edit');
    const head = git(repo, 'rev-parse', 'HEAD');
    const result = await merge();
    expect(result).toMatchObject({ ok: false, code: 'conflict', files: ['a.txt'] });
    if (result.ok) return;
    expect(result.error).toMatch(/exactly as it was/);
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(existsSync(join(repo, '.git', 'MERGE_HEAD'))).toBe(false);
    expect(read(join(repo, 'a.txt'))).toBe('one\ntwo\nthree\nOWNER LINE\n');
    expect(read(join(repo, 'a.txt'))).not.toContain('<<<<<<<');
    expect(h.reviews.get(id)!.mergedSha).toBeNull();
    // and a retry after the user sorts it out is possible: the token was spent, a new one is needed
    expect(await merge({ token: null })).toMatchObject({ code: 'needs-confirm' });
  });

  it('names a conflicted file as it is called, accents and all', async () => {
    await accept();
    writeFileSync(join(h.workspace, 'café.txt'), 'theirs\n');
    git(h.workspace, 'add', '-A');
    git(h.workspace, 'commit', '-q', '-m', 'cafe there');
    writeFileSync(join(repo, 'café.txt'), 'mine\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'cafe here');
    expect(await merge()).toMatchObject({ ok: false, code: 'conflict', files: ['café.txt'] });
  });

  it('refuses for an agent that has no isolated copy', async () => {
    const plain = await harness();
    cleanups.push(() => {
      plain.manager.dispose();
      plain.reviews.dispose();
      plain.db.close();
      rmFolder(plain.base);
    });
    await plain.turn('edit', (ws) => writeFileSync(join(ws, 'a.txt'), 'x\n'));
    const pid = plain.reviews.list()[0]!.id;
    await plain.reviews.accept({ reviewId: pid });
    expect(
      await plain.reviews.mergeWorktree(pid, { confirmToken: mintConfirm('merge-worktree', pid) }),
    ).toMatchObject({ ok: false, code: 'no-worktree' });
  });
});

describe('send back', () => {
  it('starts exactly one turn on the same agent, with the note and the file list', async () => {
    await make();
    await h.turn('first try', (ws) => writeFileSync(join(ws, 'a.txt'), 'x\n'), {
      writes: ['a.txt'],
    });
    const id = h.reviews.list()[0]!.id;
    expect(h.spy.send).toHaveBeenCalledTimes(1);

    const checked = h.reviews.checkSendBack(id, '  use tabs, not spaces  ');
    expect(checked.ok).toBe(true);
    expect(h.spy.send).toHaveBeenCalledTimes(1); // checking starts nothing
    const result = h.reviews.sendBack(id, '  use tabs, not spaces  ', mintTicket('test'));
    expect(result).toMatchObject({
      ok: true,
      review: { status: 'sent_back', note: 'use tabs, not spaces' },
    });

    for (let i = 0; i < 100 && h.spy.send.mock.calls.length < 2; i++)
      await new Promise((r) => setTimeout(r, 20));
    expect(h.spy.send).toHaveBeenCalledTimes(2); // exactly one more
    const sent = h.spy.send.mock.calls[1]![0] as { text: string };
    expect(sent.text).toBe(
      'Changes requested: use tabs, not spaces\n\nFiles from the last turn:\n- a.txt',
    );
    expect(h.meter.snapshot()).toEqual({ userTurns: 2, appInitiatedCalls: 0 });
    expect(h.manager.get(h.agentId)!.busy).toBe(true);
  });

  it('a second send back, an empty note, a spent ticket and a busy agent start nothing', async () => {
    await make();
    await h.turn('first', (ws) => writeFileSync(join(ws, 'a.txt'), 'x\n'));
    const id = h.reviews.list()[0]!.id;
    expect(h.reviews.sendBack(id, '   ', mintTicket('test'))).toMatchObject({ ok: false });
    expect(h.reviews.sendBack(id, 'x'.repeat(5000), mintTicket('test'))).toMatchObject({
      ok: false,
    });
    expect(h.reviews.sendBack('nope', 'x', mintTicket('test'))).toMatchObject({ ok: false });
    expect(h.spy.send).toHaveBeenCalledTimes(1);

    const forged = h.reviews.sendBack(id, 'redo', {} as never);
    expect(forged).toMatchObject({ ok: false });
    expect(h.reviews.get(id)!.status).toBe('pending'); // a refused start leaves the review alone
    expect(h.meter.snapshot().appInitiatedCalls).toBe(1);

    expect(h.reviews.sendBack(id, 'redo', mintTicket('test')).ok).toBe(true);
    for (let i = 0; i < 50 && h.spy.send.mock.calls.length < 2; i++)
      await new Promise((r) => setTimeout(r, 20));
    expect(h.reviews.sendBack(id, 'again', mintTicket('test'))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/already sent back/),
    });
    expect(h.spy.send).toHaveBeenCalledTimes(2);
  });

  it('a busy agent refuses the turn and the review stays pending', async () => {
    await make();
    await h.turn('first', (ws) => writeFileSync(join(ws, 'a.txt'), 'x\n'));
    const id = h.reviews.list()[0]!.id;
    h.manager.startTurn(h.agentId, 'something else', mintTicket('test'));
    const result = h.reviews.sendBack(id, 'redo', mintTicket('test'));
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/busy/) });
    expect(h.reviews.get(id)!.status).toBe('pending');
  });
});

describe('discard', () => {
  const token = (turnId: string) => mintConfirm('rewind', rewindSubject(h.agentId, turnId));

  it('rewinds the folder to just before the turn, only with the owner’s token', async () => {
    await make({ files: { 'a.txt': 'original\n', 'keep.txt': 'keep\n' } });
    const turnId = await h.turn('change things', (ws) => {
      writeFileSync(join(ws, 'a.txt'), 'AI wrote this\n');
      writeFileSync(join(ws, 'new.txt'), 'created by the agent\n');
      rmSync(join(ws, 'keep.txt'));
    });
    const id = h.reviews.list()[0]!.id;
    // refused without a valid token: nothing changes
    for (const confirmToken of [
      undefined,
      null,
      {} as never,
      mintConfirm('rewind', 'someone:else'),
      mintConfirm('remove-worktree', rewindSubject(h.agentId, turnId)),
    ]) {
      expect(await h.reviews.discard(id, { confirmToken })).toMatchObject({ ok: false });
    }
    expect(read(join(h.workspace, 'a.txt'))).toBe('AI wrote this\n');
    expect(h.reviews.get(id)!.status).toBe('pending');

    const result = await h.reviews.discard(id, { confirmToken: token(turnId) });
    expect(result).toMatchObject({ ok: true, review: { status: 'discarded' } });
    expect(read(join(h.workspace, 'a.txt'))).toBe('original\n');
    expect(read(join(h.workspace, 'keep.txt'))).toBe('keep\n');
    expect(existsSync(join(h.workspace, 'new.txt'))).toBe(false);
    expect(result.ok && result.note).toMatch(/Restored 2 file\(s\) and removed 1 new one/);
    expect(await h.reviews.discard(id, { confirmToken: token(turnId) })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/already discarded/),
    });
    // the rewind itself saved a safety snapshot, so even this could be undone
    expect(
      h.snapshots.listSnapshots(h.agentId).some((s) => s.turnId.startsWith('pre-rewind-')),
    ).toBe(true);
  });

  it('refuses while newer turns exist (rewinding would undo them too), and for a busy agent', async () => {
    await make();
    const first = await h.turn('one', (ws) => writeFileSync(join(ws, 'a.txt'), 'first\n'));
    await h.turn('two', (ws) => writeFileSync(join(ws, 'a.txt'), 'second\n'));
    const [newest, oldest] = h.reviews.list();
    expect(oldest!.turnId).toBe(first);
    const refused = await h.reviews.discard(oldest!.id, { confirmToken: token(first) });
    expect(refused).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Discard the newest turn first/),
    });
    expect(read(join(h.workspace, 'a.txt'))).toBe('second\n');

    h.manager.startTurn(h.agentId, 'busy', mintTicket('test'));
    expect(
      await h.reviews.discard(newest!.id, { confirmToken: token(newest!.turnId) }),
    ).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Stop it/),
    });
  });

  it('the newest review can be discarded, then the one before it', async () => {
    await make();
    const first = await h.turn('one', (ws) => writeFileSync(join(ws, 'a.txt'), 'first\n'));
    const second = await h.turn('two', (ws) => writeFileSync(join(ws, 'a.txt'), 'second\n'));
    const [newest, oldest] = h.reviews.list();
    expect((await h.reviews.discard(newest!.id, { confirmToken: token(second) })).ok).toBe(true);
    expect(read(join(h.workspace, 'a.txt'))).toBe('first\n');
    expect((await h.reviews.discard(oldest!.id, { confirmToken: token(first) })).ok).toBe(true);
    expect(read(join(h.workspace, 'a.txt'))).toBe('one\n');
  });

  it('without a restore point there is nothing to rewind to', async () => {
    await make({ snapshotsEnabled: false });
    await h.turn('x', (ws) => writeFileSync(join(ws, 'a.txt'), 'y\n'), { writes: ['a.txt'] });
    const item = pending()[0]!;
    expect(await h.reviews.discard(item.id, { confirmToken: token(item.turnId) })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/no saved copy/),
    });
  });
});

describe('listing', () => {
  it('keeps every pending item and the newest resolved ones, newest first, and survives the agent going', async () => {
    await make();
    await h.turn('one', (ws) => writeFileSync(join(ws, 'a.txt'), '1\n'));
    await h.reviews.accept({ reviewId: h.reviews.list()[0]!.id });
    await h.turn('two', (ws) => writeFileSync(join(ws, 'a.txt'), '2\n'));
    expect(h.reviews.list().map((r) => [r.title, r.status])).toEqual([
      ['two', 'pending'],
      ['one', 'accepted'],
    ]);
    h.db.run('DELETE FROM agents WHERE id = ?', [h.agentId]);
    expect(h.reviews.list()).toEqual([]); // reviews go with their agent
  });
});
