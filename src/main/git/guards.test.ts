import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import type { AgentAdapter, EmitEvent } from '../agents/AgentAdapter';
import { AgentManager } from '../agents/AgentManager';
import { UsageMeter } from '../agents/UsageMeter';
import { mintTicket } from '../agents/tickets';
import { CollisionMonitor } from '../collisions/CollisionMonitor';
import { seedDefaultAgent } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { mintConfirm } from './confirm';
import { rewindSubject, SnapshotService } from './snapshots';
import {
  createWorktree,
  listWorktrees,
  planWorktree,
  prepareIsolatedWorkspace,
  removeWorktree,
  worktreeSubject,
} from './worktrees';
// Real git and child processes are slow on Windows under a busy full-suite run; give these tests
// room.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 30_000 });

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return full.endsWith('.ts') && !full.endsWith('.test.ts') && !full.endsWith('fakeCli.ts')
      ? [full]
      : [];
  });
}

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const root = resolve(__dirname, '..');
const files = sourceFiles(root).map((file) => ({
  name: relative(root, file).replace(/\\/g, '/'),
  code: stripComments(readFileSync(file, 'utf8')),
}));
const named = (name: string) => files.find((f) => f.name === name)!;
const gitFiles = files.filter((f) => f.name.startsWith('git/'));

// The text of one method / function, from its signature to the next member at the same level.
function body(code: string, from: string, to?: string): string {
  const start = code.indexOf(from);
  expect(start, `"${from}" not found`).toBeGreaterThanOrEqual(0);
  const end = to ? code.indexOf(to, start + from.length) : code.length;
  expect(end, `"${to}" not found`).toBeGreaterThan(start);
  return code.slice(start, end);
}

describe('confirmation tokens guard every destructive git action', () => {
  it('finds the files it is supposed to check', () => {
    expect(gitFiles.map((f) => f.name).sort()).toEqual([
      'git/confirm.ts',
      'git/git.ts',
      'git/quietStatus.ts',
      'git/snapshots.ts',
      'git/worktrees.ts',
    ]);
  });

  it('mintConfirm( is only called from ipc.ts: removeWorktree, rewind, the three review-desk confirm clicks and create-pr', () => {
    const callers = files
      .filter((f) => f.name !== 'git/confirm.ts' && /\bmintConfirm\s*\(/.test(f.code))
      .map((f) => f.name);
    expect(callers).toEqual(['ipc.ts']);
    expect(named('git/confirm.ts').code.match(/\bmintConfirm\s*\(/g)).toHaveLength(1); // the definition

    const ipc = named('ipc.ts').code;
    const removeHandler = body(ipc, 'IPC.removeWorktree,', 'ipcMain.handle(IPC.listSnapshots');
    const rewindHandler = body(ipc, 'ipcMain.handle(IPC.rewind', 'IPC.listCollisions,');
    expect(removeHandler.match(/\bmintConfirm\s*\(/g)).toHaveLength(3);
    expect(removeHandler).toMatch(/mintConfirm\('remove-worktree'/);
    expect(removeHandler).toMatch(/force === true \? mintConfirm\('force-remove-worktree'/);
    expect(removeHandler).toMatch(/deleteBranch === true \? mintConfirm\('delete-branch'/);
    expect(rewindHandler.match(/\bmintConfirm\s*\(/g)).toHaveLength(1);
    expect(rewindHandler).toMatch(/mintConfirm\('rewind'/);
    // + acceptReview (only when it commits), mergeWorktree and discardReview (a rewind); nowhere
    // else
    expect(ipc.match(/\bmintConfirm\s*\(/g)).toHaveLength(8); // + createPullRequest (GitHub)
    expect([...ipc.matchAll(/\bmintConfirm\('([a-z-]+)'/g)].map((m) => m[1])).toEqual([
      'remove-worktree',
      'force-remove-worktree',
      'delete-branch',
      'rewind',
      'commit-review',
      'merge-worktree',
      'rewind',
      'create-pr',
    ]);
  });

  it('a worktree is removed only by gitWorktreeRemove, which needs a proof and is only called after spendConfirm', () => {
    const code = named('git/worktrees.ts').code;
    expect(code.match(/'worktree',\s*'remove'/g)).toHaveLength(1);
    expect(
      gitFiles
        .filter((f) => /'worktree',\s*'remove'|'worktree',\s*'prune'/.test(f.code))
        .map((f) => f.name),
    ).toEqual(['git/worktrees.ts']);
    const fn = body(code, 'async function gitWorktreeRemove(', 'async function gitBranchDelete(');
    expect(fn).toMatch(/proof: ConfirmProof/);
    expect(fn).toMatch(/'worktree',\s*'remove'/);

    const remove = body(
      code,
      'export async function removeWorktree(',
      'export type IsolatedWorkspace',
    );
    const calls = [...remove.matchAll(/\bgitWorktreeRemove\(/g)];
    expect(calls).toHaveLength(1);
    const firstSpend = remove.indexOf("spendConfirm(options.confirmToken, 'remove-worktree'");
    expect(firstSpend).toBeGreaterThan(-1);
    expect(firstSpend).toBeLessThan(calls[0]!.index!);
    // the discard-changes path needs its own token
    expect(remove).toMatch(/spendConfirm\(options\.forceToken, 'force-remove-worktree'/);
    expect(remove).toMatch(/code: 'dirty'/);
    // only helpers inside this file call it
    expect(files.filter((f) => /\bgitWorktreeRemove\(/.test(f.code)).map((f) => f.name)).toEqual([
      'git/worktrees.ts',
    ]);
  });

  it('a branch is deleted only by a SAFE delete (-d), only with its own token', () => {
    const all = gitFiles.map((f) => f.code).join('\n');
    expect(all).not.toMatch(/'-D'|--force-delete|'--delete'.*'--force'/);
    const code = named('git/worktrees.ts').code;
    expect(code.match(/'branch',\s*'-d'/g)).toHaveLength(1);
    expect(gitFiles.filter((f) => /'branch',/.test(f.code)).map((f) => f.name)).toEqual([
      'git/worktrees.ts',
    ]);
    const fn = body(
      code,
      'async function gitBranchDelete(',
      'export async function removeWorktree(',
    );
    expect(fn).toMatch(/proof: ConfirmProof/);
    const remove = body(
      code,
      'export async function removeWorktree(',
      'export type IsolatedWorkspace',
    );
    expect(
      remove.indexOf("spendConfirm(options.deleteBranchToken, 'delete-branch'"),
    ).toBeGreaterThan(-1);
    expect(remove.indexOf("spendConfirm(options.deleteBranchToken, 'delete-branch'")).toBeLessThan(
      remove.indexOf('gitBranchDelete('),
    );
    // only branches Crew made
    expect(remove).toMatch(/branch\.startsWith\('crew\/'\)/);
  });

  it('files are overwritten or deleted in the workspace only by applyRewind / deleteAdded, after spendConfirm', () => {
    const code = named('git/snapshots.ts').code;
    expect(code.match(/'checkout-index',\s*'-f'/g)).toHaveLength(1);
    expect(gitFiles.filter((f) => /checkout-index/.test(f.code)).map((f) => f.name)).toEqual([
      'git/snapshots.ts',
    ]);

    const apply = body(code, '  private async applyRewind(', '  private async deleteAdded(');
    expect(apply).toMatch(/proof: ConfirmProof/);
    expect(apply).toMatch(/'checkout-index'/);
    const del = body(code, '  private async deleteAdded(', '  private hashOf(');
    expect(del).toMatch(/proof: ConfirmProof/);
    expect(del).toMatch(/proof\.action !== 'rewind'/);

    // rewind() is the only caller of applyRewind, and spends the token first
    const calls = [...code.matchAll(/this\.applyRewind\(/g)];
    expect(calls).toHaveLength(1);
    const rewind = body(code, '  async rewind(', '  private async takeSnapshot(');
    expect(rewind.indexOf("spendConfirm(options.confirmToken, 'rewind'")).toBeGreaterThan(-1);
    expect(rewind.indexOf("spendConfirm(options.confirmToken, 'rewind'")).toBeLessThan(
      rewind.indexOf('this.applyRewind('),
    );
    expect(rewind.indexOf('this.options.getAgent')).toBeLessThan(rewind.indexOf('spendConfirm('));
    expect(rewind).toMatch(/agent\.busy/);
    // deleteAdded is only called by applyRewind
    expect([...code.matchAll(/this\.deleteAdded\(/g)]).toHaveLength(1);
    expect(apply).toMatch(/this\.deleteAdded\(proof/);

    // every file removal in snapshots.ts is either a temp file in the shadow repository or inside
    // deleteAdded
    const removals = [
      ...code.matchAll(
        /\b(?:rm|rmdir|unlink|rmSync|unlinkSync|rmdirSync)\(\s*(join\(shadow, 'index'\)|\w+)/g,
      ),
    ].map((m) => m[1]!.trim());
    const outsideDelete = [...removals];
    for (const m of del.matchAll(/\b(?:rm|rmdir|unlink)\(\s*(join\(shadow, 'index'\)|\w+)/g)) {
      outsideDelete.splice(outsideDelete.indexOf(m[1]!.trim()), 1);
    }
    for (const arg of outsideDelete) {
      expect(['tmpIndex', 'list', 'file', "join(shadow, 'index')"], `rm(${arg})`).toContain(arg);
    }
    // fs deletion calls anywhere else in the git folder: none
    for (const f of gitFiles.filter((x) => x.name !== 'git/snapshots.ts')) {
      expect(f.code, f.name).not.toMatch(/\b(?:rm|rmdir|unlink|rmSync|unlinkSync|rmdirSync)\(/);
    }
  });

  it("the owner's repository is only read: no checkout, reset, clean, restore, stash, push, merge, rebase, gc, prune", () => {
    for (const f of gitFiles) {
      expect(f.code, f.name).not.toMatch(
        /'(?:checkout|reset|clean|restore|stash|push|pull|fetch|merge|rebase|cherry-pick|revert|commit|prune|filter-branch|--hard|-fd|-xdf)'/,
      );
    }
    // snapshots.ts talks to the user's folder in exactly two ways: isRepo() and a read-only
    // ls-files
    const code = named('git/snapshots.ts').code;
    const direct = [...code.matchAll(/\brunGit\(\s*\[?\s*'([a-z-]+)'/g)].map((m) => m[1]);
    expect(direct.sort()).toEqual(['init', 'ls-files']);
    expect(code).toMatch(/'ls-files', '-z', '-o', '-i', '--exclude-standard', '--directory'/);
    // everything else goes through this.git(), which always passes --git-dir=<shadow>
    const helper = body(code, '  private git(', '  private withLock');
    expect(helper).toMatch(/gitDir: shadow/);
    expect(gitFiles.filter((f) => /'gc'/.test(f.code)).map((f) => f.name)).toEqual([
      'git/snapshots.ts',
    ]);
    expect(code.match(/'gc'/g)).toHaveLength(1);
    const collect = body(code, '  async collectGarbage(', '  private async cutOldHistory(');
    expect(collect).toMatch(/this\.git\(shadow, undefined, \['gc', '--prune=now', '--quiet'\]/);
    expect(collect).toMatch(/this\.withLock\(shadow/);
    // the `shallow` file is rewritten inside the shadow only
    const cut = body(code, '  private async cutOldHistory(', '  private async collectedRecently(');
    expect(cut).toMatch(/join\(shadow, 'shallow'\)/);
    // the commit subcommands run only against the shadow
    expect(code.match(/\['commit-tree'/g)).toHaveLength(1);
    expect(code.match(/\['update-ref'/g)).toHaveLength(3); // create a ref, delete an old one, delete an after-turn ref
  });

  it('the one push in Crew is `git push -u origin <branch>` in github/PullRequestService.ts: it needs a create-pr proof, never forces, and the git folder still never pushes', () => {
    // nothing outside github/ pushes (the git folder is read only: see the test above)
    const pushers = files
      .filter((f) => /'push'/.test(f.code) && !f.name.startsWith('github/'))
      .map((f) => f.name);
    expect(pushers).toEqual([]);
    const inGithub = files.filter((f) => f.name.startsWith('github/') && /'push'/.test(f.code));
    // the real push, plus the dev-only fake that answers it without pushing anything
    expect(inGithub.map((f) => f.name).sort()).toEqual([
      'github/PullRequestService.ts',
      'github/devFakeGh.ts',
    ]);
    const code = named('github/PullRequestService.ts').code;
    const fn = body(code, 'export async function pushBranch(', 'export class PullRequestService');
    expect(fn).toMatch(/proof: ConfirmProof/);
    expect(fn).toMatch(/proof\.action !== 'create-pr'/);
    expect(fn.match(/runner\.run\('git', \['push', '-u', 'origin', branch\]/g)).toHaveLength(1);
    expect(fn).toMatch(/isPushableBranch\(branch\)/);
    for (const f of files.filter((x) => x.name.startsWith('github/'))) {
      expect(f.code, f.name).not.toMatch(/--force|'-f'|--force-with-lease|'--delete'|'--mirror'/);
    }
    // create() spends the token before pushBranch is called, and is the only caller
    const create = body(code, '  async create(', '\n  }\n}');
    expect(create.indexOf("spendConfirm(options.confirmToken, 'create-pr'")).toBeGreaterThan(-1);
    expect(create.indexOf("spendConfirm(options.confirmToken, 'create-pr'")).toBeLessThan(
      create.indexOf('pushBranch('),
    );
    expect(files.filter((f) => /\bpushBranch\(/.test(f.code)).map((f) => f.name)).toEqual([
      'github/PullRequestService.ts',
    ]);
  });

  it('git.ts only runs the `git` program, with an argument array and never through a shell', () => {
    const code = named('git/git.ts').code;
    expect(code).toMatch(/resolveProgram\('git'\)/);
    expect(code).toMatch(/execFile\(\s*program,/);
    expect(code).not.toMatch(/shell:\s*true|\bexec\(|execSync|spawn|exec\s*\(\s*`/);
    expect(code).toMatch(/timeout/);
    expect(code).toMatch(/GIT_OPTIONAL_LOCKS = '0'/);
  });
});

describe('snapshots, worktrees and collisions can never start a turn', () => {
  it('the git and collision modules do not know how to start a turn', () => {
    const modules = [...gitFiles, ...files.filter((f) => f.name.startsWith('collisions/'))];
    expect(modules.length).toBeGreaterThanOrEqual(5);
    for (const f of modules) {
      expect(f.code, f.name).not.toMatch(
        /mintTicket|spendTicket|startTurn|\.send\(|\bspawn\b|buildArgs|ClaudeCodeCLIAdapter|adapter\.|from '[^']*AgentManager'|from '[^']*tickets'|\bfetch\s*\(|node:https?|node:net\b/,
      );
    }
  });

  it('the shared collision detector is pure', () => {
    const code = stripComments(
      readFileSync(resolve(root, '..', 'shared', 'collisions.ts'), 'utf8'),
    );
    expect(code).not.toMatch(
      /from 'node:|require\(|\bfs\b|Date\.now|mintTicket|startTurn|\.send\(|\bfetch\b/,
    );
  });

  it('the ipc handlers for worktrees, snapshots and collisions never mint a ticket or start a turn', () => {
    const ipc = named('ipc.ts').code;
    const text = body(ipc, 'IPC.inspectProject,', 'ipcMain.handle(IPC.listGuardRules');
    expect(text.length).toBeGreaterThan(2000);
    expect(text).not.toMatch(/mintTicket|startTurn|\.send\(|spawn/);
    expect(text).toMatch(/IPC\.handFileTo/);
    expect(text).toMatch(/IPC\.pauseAgentForCollision/);
  });

  it('the agent manager sends only from dispatch(), reached only via startTurn', () => {
    const code = named('agents/AgentManager.ts').code;
    expect([...code.matchAll(/adapter\.send\(/g)]).toHaveLength(1);
    expect(body(code, '  private dispatch(', '  private async dispatchAfterHook(')).toMatch(
      /adapter\.send\(/,
    );
    const callers = [...code.matchAll(/this\.dispatch\(|this\.dispatchAfterHook\(/g)];
    expect(callers).toHaveLength(3); // startTurn x2 (either path) + the dispatch after the hook
    const startTurn = body(code, '  startTurn(', '  answerApproval(');
    expect(startTurn).toMatch(/this\.dispatch\(adapter/);
    expect(startTurn).toMatch(/this\.dispatchAfterHook\(/);
    // the snapshot hook cannot reach send or tickets
    const hook = body(code, '  private async dispatchAfterHook(', '  private loadAgents(');
    expect(hook).not.toMatch(/mintTicket|startTurn|spendTicket/);
  });
});

describe('the whole chain against a real AgentManager starts exactly the turns the owner asked for', () => {
  let db: Db;
  let base: string;
  let agentId: string;
  let meter: UsageMeter;
  let manager: AgentManager;
  let snapshots: SnapshotService;
  let monitor: CollisionMonitor;
  let emitFor: (event: Omit<RawAgentEvent, 'agentId'>) => void;
  const spy = { send: vi.fn(), approve: vi.fn(), stop: vi.fn(), dispose: vi.fn() };
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();

  beforeEach(() => {
    Object.values(spy).forEach((fn) => fn.mockReset());
    base = mkdtempSync(join(tmpdir(), 'crew zero '));
    db = openBetterSqlite(':memory:');
    runMigrations(db);
    agentId = seedDefaultAgent(db, base)!.id;
    meter = new UsageMeter();
    const workspace = join(base, 'ws');
    mkdirSync(workspace);
    writeFileSync(join(workspace, 'a.txt'), 'one');
    db.run('UPDATE agents SET workspace_path = ?, adapter = ? WHERE id = ?', [
      workspace,
      'claude-cli',
      agentId,
    ]);
    snapshots = new SnapshotService({
      db,
      shadowRoot: join(base, 'snapshots'),
      getAgent: (id) => {
        const s = manager.get(id);
        return s ? { workspacePath: s.config.workspacePath, busy: s.busy } : undefined;
      },
    });
    monitor = new CollisionMonitor({
      getAgent: (id) => {
        const s = manager.get(id);
        return s ? { workspacePath: s.config.workspacePath } : undefined;
      },
      onChanged: () => {},
      stopAgent: (id) => manager.stop(id),
    });
    manager = new AgentManager({
      db,
      meter,
      workspaceRoot: base,
      onEvent: (m) => monitor.handleEvent(m.event),
      cli: { getCliPath: () => null },
      adapterFactory: (_c: AgentConfig, emit: EmitEvent): AgentAdapter => {
        emitFor = (event) => emit({ ...event, agentId } as RawAgentEvent);
        return spy;
      },
      beforeTurn: {
        applies: (c) => c.adapter !== 'mock',
        run: ({ agentId: id, turnId, workspacePath, signal }) =>
          snapshots.snapshot(id, turnId, workspacePath, { signal }),
        // A busy full-suite run can make git slower than the app's 4 s cap; this test needs the
        // snapshot.
        capMs: 60_000,
      },
      isWorkspaceLocked: (p) => snapshots.isRewinding(p),
    });
  });
  afterEach(() => {
    manager.dispose();
    db.close();
    rmSync(base, { recursive: true, force: true });
  });
  const settle = () => new Promise((r) => setTimeout(r, 25));
  const untilSent = async () => {
    for (let i = 0; i < 2000 && spy.send.mock.calls.length === 0; i++) await settle();
  };

  it('one owner turn = one snapshot and one send; snapshot, preview, rewind and collision actions add none', async () => {
    const result = manager.startTurn(agentId, 'go', mintTicket('test'));
    if (!result.ok) throw new Error(result.error);
    await untilSent();
    expect(spy.send).toHaveBeenCalledTimes(1);
    expect(snapshots.listSnapshots(agentId).map((s) => s.turnId)).toEqual([result.turnId]);
    expect(snapshots.listSnapshots(agentId)[0]).toMatchObject({ restorable: true });

    // the agent writes a file; the monitor sees it
    emitFor({ type: 'file_write', turnId: result.turnId, payload: { path: 'new.txt' } });
    writeFileSync(join(manager.get(agentId)!.config.workspacePath, 'new.txt'), 'x');
    emitFor({ type: 'turn_end', turnId: result.turnId, payload: { reason: 'done' } });
    expect(manager.get(agentId)?.busy).toBe(false);

    // the user's actions: preview, rewind, dismiss / pause / hand over
    const preview = await snapshots.previewRewind(agentId, result.turnId);
    expect(preview).toMatchObject({ ok: true, added: ['new.txt'] });
    const rewound = await snapshots.rewind(agentId, result.turnId, {
      confirmToken: mintConfirm('rewind', rewindSubject(agentId, result.turnId)),
    });
    expect(rewound).toMatchObject({ ok: true, added: ['new.txt'] });
    expect(monitor.dismiss('nothing')).toMatchObject({ ok: false });
    expect(monitor.handFileTo('nothing', agentId)).toMatchObject({ ok: false });
    expect(monitor.pauseAgent('nothing', agentId)).toMatchObject({ ok: false });

    await settle();
    expect(spy.send).toHaveBeenCalledTimes(1); // still only the user's one
    expect(meter.snapshot()).toEqual({ userTurns: 1, appInitiatedCalls: 0 });
  });

  it('handFileTo, pauseAgent for a collision and dismiss start nothing', () => {
    // two agents collide on one plain-folder file
    const other = seedAgent();
    const ws = manager.get(agentId)!.config.workspacePath;
    monitor = new CollisionMonitor({
      getAgent: (id) => ({ workspacePath: id === agentId || id === other ? ws : '/nowhere' }),
      onChanged: () => {},
      stopAgent: (id) => manager.stop(id),
    });
    const write = (id: string, ts: number) =>
      monitor.handleEvent({
        type: 'file_write',
        agentId: id,
        turnId: 't',
        seq: 1,
        ts,
        payload: { path: 'a.txt' },
      });
    write(agentId, Date.now());
    write(other, Date.now());
    const [collision] = monitor.list().collisions;
    expect(collision).toBeDefined();
    expect(monitor.handFileTo(collision!.id, agentId)).toEqual({ ok: true });

    write(agentId, Date.now());
    write(other, Date.now());
    const [again] = monitor.list().collisions;
    expect(monitor.dismiss(again!.id)).toEqual({ ok: true });
    write(agentId, Date.now());
    write(other, Date.now());
    expect(spy.send).not.toHaveBeenCalled();
    expect(meter.snapshot()).toEqual({ userTurns: 0, appInitiatedCalls: 0 });
    expect(manager.get(agentId)?.busy).toBe(false);
  });

  function seedAgent(): string {
    db.run(
      "INSERT INTO agents (id, name, created_at, adapter) VALUES ('other', 'Other', 2, 'claude-cli')",
    );
    return 'other';
  }

  it('creating worktrees, listing them and removing one never start a turn', async () => {
    const repo = join(base, 'repo');
    mkdirSync(repo);
    git(repo, 'init', '-q', '-b', 'main');
    writeFileSync(join(repo, 'f.txt'), 'x');
    git(repo, 'add', '-A');
    git(repo, '-c', 'user.email=a@b.c', '-c', 'user.name=n', 'commit', '-q', '-m', 'm');
    const prepared = await prepareIsolatedWorkspace(repo, 'mika');
    expect(prepared.kind).toBe('created');
    const plan = await planWorktree(repo, 'second');
    expect((await createWorktree(plan)).ok).toBe(true);
    expect(await listWorktrees(repo)).toHaveLength(3);
    const removed = await removeWorktree(plan.path, {
      confirmToken: mintConfirm('remove-worktree', worktreeSubject(plan.path)),
    });
    expect(removed.ok).toBe(true);
    expect(spy.send).not.toHaveBeenCalled();
    expect(meter.snapshot()).toEqual({ userTurns: 0, appInitiatedCalls: 0 });
  });

  it('a failing snapshot does not stop the owner turn (and starts no second one)', async () => {
    manager.dispose();
    manager = new AgentManager({
      db,
      meter,
      workspaceRoot: base,
      onEvent: () => {},
      adapterFactory: (): AgentAdapter => spy,
      beforeTurn: { applies: () => true, run: () => Promise.reject(new Error('no space left')) },
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    manager.startTurn(agentId, 'go', mintTicket('test'));
    await untilSent();
    expect(spy.send).toHaveBeenCalledTimes(1);
    errors.mockRestore();
  });
});
