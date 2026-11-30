// Isolated workspaces against REAL git: plan, create, list, and the confirmation rules for removal

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mintConfirm } from './confirm';
import {
  currentBranch,
  headCommit,
  isGitAvailable,
  isRepo,
  mainRepoRoot,
  repoRoot,
  runGit,
} from './git';
import { isClean } from './quietStatus';
import {
  createWorktree,
  crewFolderFor,
  inspectProject,
  isCrewManagedPath,
  listWorktrees,
  parseWorktreeList,
  planWorktree,
  prepareIsolatedWorkspace,
  removeWorktree,
  safeSlug,
  worktreeSubject,
} from './worktrees';
// Real git and child processes are slow on Windows under a busy full-suite run; give these tests
// room
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let base: string;
let repo: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();

const confirmFor = (path: string) => ({
  confirmToken: mintConfirm('remove-worktree', worktreeSubject(path)),
});

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'crew wt ')));
  repo = join(base, 'my app');
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 'o@example.com');
  git(repo, 'config', 'user.name', 'Owner');
  writeFileSync(join(repo, 'a.txt'), 'one\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'first');
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('git helpers', () => {
  it('knows git is there, and answers about repositories', async () => {
    expect(await isGitAvailable()).toBe(true);
    expect(await isRepo(repo)).toBe(true);
    expect(await isRepo(base)).toBe(false);
    expect(await isRepo(join(base, 'missing'))).toBe(false);
    expect(await repoRoot(repo)).toBe(repo);
    mkdirSync(join(repo, 'pkg'));
    expect(await repoRoot(join(repo, 'pkg'))).toBe(repo);
    expect(await currentBranch(repo)).toBe('main');
    expect(await headCommit(repo)).toMatch(/^[0-9a-f]{40}$/);
    expect(await isClean(repo)).toBe(true);
    writeFileSync(join(repo, 'new.txt'), 'x');
    expect(await isClean(repo)).toBe(false);
  });

  it('reports a detached HEAD and a repository without commits', async () => {
    git(repo, 'checkout', '-q', '--detach');
    expect(await currentBranch(repo)).toBeNull();
    const fresh = join(base, 'fresh');
    mkdirSync(fresh);
    git(fresh, 'init', '-q', '-b', 'main');
    expect(await headCommit(fresh)).toBeNull();
    expect(await currentBranch(fresh)).toBe('main');
  });

  it('passes arguments untouched: no shell, so odd characters are just data', async () => {
    const tricky = join(base, 'a & b; echo $HOME (q)');
    mkdirSync(tricky);
    git(tricky, 'init', '-q');
    expect(await isRepo(tricky)).toBe(true);
    const result = await runGit(['rev-parse', '--show-toplevel'], { cwd: tricky });
    expect(result.code).toBe(0);
    expect(resolve(result.stdout.trim())).toBe(tricky);
  });

  it('times out instead of hanging, and reports a git failure without throwing', async () => {
    const failed = await runGit(['definitely-not-a-command']);
    expect(failed.code).not.toBe(0);
    const timedOut = await runGit(['hash-object', '--stdin'], { cwd: repo, timeoutMs: 1 });
    expect(timedOut.code).not.toBe(0);
  });

  it('finds the main checkout from inside a linked worktree', async () => {
    const plan = await planWorktree(repo, 'scout');
    expect((await createWorktree(plan)).ok).toBe(true);
    expect(await mainRepoRoot(plan.path)).toBe(repo);
    expect(await repoRoot(plan.path)).toBe(plan.path);
  });
});

describe('planWorktree and createWorktree', () => {
  it('plans <repoParent>/<repoName>.crew/<slug> on branch crew/<slug>, without creating anything', async () => {
    const plan = await planWorktree(repo, 'Data Wrangler');
    expect(plan).toMatchObject({
      repoRoot: repo,
      repoName: 'my app',
      slug: 'data-wrangler',
      path: join(base, 'my app.crew', 'data-wrangler'),
      branch: 'crew/data-wrangler',
      baseBranch: 'main',
    });
    expect(plan.baseCommit).toMatch(/^[0-9a-f]{40}$/);
    expect(existsSync(crewFolderFor(repo))).toBe(false);
    expect(git(repo, 'branch', '--list', 'crew/*')).toBe('');
  });

  it('creates the worktree with `git worktree add -b` and starts it from HEAD', async () => {
    const plan = await planWorktree(repo, 'scout');
    expect(await createWorktree(plan)).toEqual({ ok: true });
    expect(existsSync(join(plan.path, 'a.txt'))).toBe(true);
    expect(await currentBranch(plan.path)).toBe('crew/scout');
    expect(git(repo, 'rev-parse', 'crew/scout')).toBe(plan.baseCommit);
    // the main checkout is untouched
    expect(await currentBranch(repo)).toBe('main');
    expect(await isClean(repo)).toBe(true);
  });

  it('deduplicates against folders, branches and registered worktrees', async () => {
    const first = await planWorktree(repo, 'scout');
    await createWorktree(first);
    const second = await planWorktree(repo, 'scout');
    expect(second.slug).toBe('scout-2');
    expect(second.branch).toBe('crew/scout-2');
    await createWorktree(second);
    expect((await planWorktree(repo, 'scout')).slug).toBe('scout-3');

    // a leftover branch alone is enough to take the name
    git(repo, 'branch', 'crew/mika');
    expect((await planWorktree(repo, 'Mika')).slug).toBe('mika-2');
    // so is a leftover folder
    mkdirSync(join(crewFolderFor(repo), 'bo'), { recursive: true });
    expect((await planWorktree(repo, 'Bo')).slug).toBe('bo-2');
  });

  it('refuses to create a worktree in a repository without commits', async () => {
    const fresh = join(base, 'fresh');
    mkdirSync(fresh);
    git(fresh, 'init', '-q', '-b', 'main');
    const plan = await planWorktree(fresh, 'scout');
    expect(plan.baseCommit).toBeNull();
    expect(await createWorktree(plan)).toMatchObject({ ok: false });
    expect(existsSync(plan.path)).toBe(false);
  });

  it('makes safe slugs', () => {
    expect(safeSlug('Data Wrangler')).toBe('data-wrangler');
    expect(safeSlug('  Ünï / ..\\ Bot!! ')).toBe('n-bot');
    expect(safeSlug('日本語')).toBe('agent');
    expect(safeSlug('')).toBe('agent');
  });
});

describe('listWorktrees', () => {
  it('lists the main checkout first, then Crew worktrees marked as managed', async () => {
    expect(await listWorktrees(repo)).toEqual([
      expect.objectContaining({ path: repo, branch: 'main', isMain: true, crewManaged: false }),
    ]);
    const plan = await planWorktree(repo, 'scout');
    await createWorktree(plan);
    // an ordinary worktree of the user's, outside .crew
    git(repo, 'worktree', 'add', '-q', '-b', 'feature', join(base, 'feature tree'));

    const list = await listWorktrees(plan.path); // asking from inside a worktree works too
    expect(list[0]).toMatchObject({ isMain: true });
    expect(
      list
        .slice(1)
        .map((w) => [basename(w.path), w.branch, w.isMain, w.crewManaged])
        .sort(),
    ).toEqual([
      ['feature tree', 'feature', false, false],
      ['scout', 'crew/scout', false, true],
    ]);
    expect(await listWorktrees(base)).toEqual([]);
  });

  it('parses locked, prunable and detached entries', () => {
    const text = [
      'worktree /r',
      'HEAD abc',
      'branch refs/heads/main',
      '',
      'worktree /r.crew/x',
      'HEAD def',
      'detached',
      'locked because',
      '',
      'worktree /r.crew/y',
      'HEAD 123',
      'branch refs/heads/crew/y',
      'prunable gitdir file points to non-existent location',
      '',
    ].join('\n');
    const list = parseWorktreeList(text);
    expect(list.map((w) => [w.branch, w.detached, w.locked, w.prunable, w.crewManaged])).toEqual([
      ['main', false, false, false, false],
      [null, true, true, false, true],
      ['crew/y', false, false, true, true],
    ]);
    expect(isCrewManagedPath('/r.crew/x')).toBe(true);
    expect(isCrewManagedPath('/r/x')).toBe(false);
  });
});

describe('removeWorktree', () => {
  let plan: Awaited<ReturnType<typeof planWorktree>>;
  beforeEach(async () => {
    plan = await planWorktree(repo, 'scout');
    await createWorktree(plan);
  });

  it('refuses without a confirmation token, with a forged one, and with one for another folder', async () => {
    for (const confirmToken of [undefined, null, {} as never]) {
      expect(await removeWorktree(plan.path, { confirmToken })).toMatchObject({
        ok: false,
        code: 'needs-confirm',
      });
    }
    const other = mintConfirm('remove-worktree', worktreeSubject(join(base, 'something else')));
    expect(await removeWorktree(plan.path, { confirmToken: other })).toMatchObject({
      ok: false,
      code: 'needs-confirm',
    });
    const wrongAction = mintConfirm('rewind', worktreeSubject(plan.path));
    expect(await removeWorktree(plan.path, { confirmToken: wrongAction })).toMatchObject({
      ok: false,
      code: 'needs-confirm',
    });
    expect(existsSync(plan.path)).toBe(true);
    expect(git(repo, 'branch', '--list', 'crew/scout')).toMatch(/crew\/scout/);
  });

  it('a token works once', async () => {
    const confirmToken = mintConfirm('remove-worktree', worktreeSubject(plan.path));
    expect((await removeWorktree(plan.path, { confirmToken })).ok).toBe(true);
    const again = await createWorktree(await planWorktree(repo, 'scout'));
    expect(again.ok).toBe(true);
    expect(await removeWorktree(plan.path, { confirmToken })).toMatchObject({ ok: false });
  });

  it('removes a clean worktree but keeps its branch unless the owner confirmed deleting it', async () => {
    expect(await removeWorktree(plan.path, confirmFor(plan.path))).toEqual({
      ok: true,
      branchDeleted: false,
    });
    expect(existsSync(plan.path)).toBe(false);
    expect(git(repo, 'branch', '--list', 'crew/scout')).toMatch(/crew\/scout/);
    expect(await listWorktrees(repo)).toHaveLength(1);
  });

  it('never force-removes a dirty worktree without its own confirmation', async () => {
    writeFileSync(join(plan.path, 'work.txt'), 'uncommitted work');
    const refused = await removeWorktree(plan.path, confirmFor(plan.path));
    expect(refused).toMatchObject({ ok: false, code: 'dirty' });
    expect(existsSync(join(plan.path, 'work.txt'))).toBe(true);

    // a force token for ANOTHER folder does not count
    const wrong = {
      ...confirmFor(plan.path),
      forceToken: mintConfirm('force-remove-worktree', worktreeSubject(join(base, 'x'))),
    };
    expect(await removeWorktree(plan.path, wrong)).toMatchObject({ ok: false, code: 'dirty' });
    // nor does a plain remove token in the force slot
    const mixed = {
      ...confirmFor(plan.path),
      forceToken: mintConfirm('remove-worktree', worktreeSubject(plan.path)),
    };
    expect(await removeWorktree(plan.path, mixed)).toMatchObject({ ok: false, code: 'dirty' });
    expect(existsSync(join(plan.path, 'work.txt'))).toBe(true);

    const forced = {
      ...confirmFor(plan.path),
      forceToken: mintConfirm('force-remove-worktree', worktreeSubject(plan.path)),
    };
    expect((await removeWorktree(plan.path, forced)).ok).toBe(true);
    expect(existsSync(plan.path)).toBe(false);
  });

  it('deletes the branch only with its own confirmation, and only when it is fully merged', async () => {
    const withBranch = {
      ...confirmFor(plan.path),
      deleteBranchToken: mintConfirm('delete-branch', worktreeSubject(plan.path)),
    };
    expect(await removeWorktree(plan.path, withBranch)).toEqual({ ok: true, branchDeleted: true });
    expect(git(repo, 'branch', '--list', 'crew/scout')).toBe('');

    // unmerged commits: the branch is KEPT (safe delete), the worktree still goes
    const second = await planWorktree(repo, 'scout');
    await createWorktree(second);
    writeFileSync(join(second.path, 'feature.txt'), 'x');
    git(second.path, 'add', '-A');
    git(second.path, '-c', 'user.email=a@b.c', '-c', 'user.name=n', 'commit', '-q', '-m', 'work');
    const result = await removeWorktree(second.path, {
      ...confirmFor(second.path),
      deleteBranchToken: mintConfirm('delete-branch', worktreeSubject(second.path)),
    });
    expect(result).toMatchObject({ ok: true, branchDeleted: false });
    expect(result.ok && result.branchNote).toMatch(/kept/);
    expect(git(repo, 'branch', '--list', 'crew/scout')).toMatch(/crew\/scout/);
  });

  it('never removes the main checkout or a worktree Crew did not make', async () => {
    expect(await removeWorktree(repo, confirmFor(repo))).toMatchObject({
      ok: false,
      code: 'not-crew',
    });
    const own = join(base, 'owners tree');
    git(repo, 'worktree', 'add', '-q', '-b', 'mine', own);
    expect(await removeWorktree(own, confirmFor(own))).toMatchObject({
      ok: false,
      code: 'not-crew',
    });
    expect(existsSync(repo)).toBe(true);
    expect(existsSync(own)).toBe(true);
  });

  it('reports a folder that is not a worktree', async () => {
    expect(await removeWorktree(join(base, 'nope'), confirmFor(join(base, 'nope')))).toMatchObject({
      ok: false,
      code: 'not-found',
    });
    expect(await removeWorktree(base, confirmFor(base))).toMatchObject({
      ok: false,
      code: 'not-found',
    });
  });

  it('keeps a locked worktree', async () => {
    git(repo, 'worktree', 'lock', plan.path);
    expect(await removeWorktree(plan.path, confirmFor(plan.path))).toMatchObject({
      ok: false,
      code: 'locked',
    });
    expect(existsSync(plan.path)).toBe(true);
  });
});

describe('prepareIsolatedWorkspace and inspectProject', () => {
  it('says "not a repo" for plain and missing folders', async () => {
    expect(await prepareIsolatedWorkspace(base, 'scout')).toEqual({ kind: 'not-repo' });
    expect(await prepareIsolatedWorkspace(join(base, 'missing'), 'scout')).toEqual({
      kind: 'not-repo',
    });
  });

  it('skips (with a notice) a repository that has no commits yet', async () => {
    const fresh = join(base, 'fresh');
    mkdirSync(fresh);
    git(fresh, 'init', '-q', '-b', 'main');
    expect(await prepareIsolatedWorkspace(fresh, 'scout')).toMatchObject({
      kind: 'skipped',
      notice: expect.stringMatching(/no commits/),
    });
    expect(existsSync(crewFolderFor(fresh))).toBe(false);
  });

  it('creates the worktree and says where the agent works', async () => {
    const result = await prepareIsolatedWorkspace(repo, 'Scout');
    expect(result).toEqual({
      kind: 'created',
      workspacePath: join(base, 'my app.crew', 'scout'),
      repoRoot: repo,
      baseBranch: 'main',
    });
  });

  it('warns that uncommitted work is not in the copy', async () => {
    writeFileSync(join(repo, 'wip.txt'), 'x');
    const result = await prepareIsolatedWorkspace(repo, 'scout');
    expect(result).toMatchObject({
      kind: 'created',
      notice: expect.stringMatching(/not committed/),
    });
  });

  it('works in the same subfolder for a monorepo pick', async () => {
    mkdirSync(join(repo, 'packages', 'web'), { recursive: true });
    writeFileSync(join(repo, 'packages', 'web', 'index.ts'), 'x');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'pkg');
    const result = await prepareIsolatedWorkspace(join(repo, 'packages', 'web'), 'scout');
    expect(result).toMatchObject({
      kind: 'created',
      workspacePath: join(base, 'my app.crew', 'scout', 'packages', 'web'),
      repoRoot: repo,
    });
    expect(existsSync(join(base, 'my app.crew', 'scout', 'packages', 'web', 'index.ts'))).toBe(
      true,
    );
  });

  it('inspectProject is read-only and describes the project', async () => {
    writeFileSync(join(repo, 'wip.txt'), 'x');
    const info = await inspectProject(repo, 'Scout');
    expect(info).toEqual({
      gitAvailable: true,
      isRepo: true,
      repoRoot: repo,
      repoName: 'my app',
      branch: 'main',
      hasCommits: true,
      clean: false,
      plan: { path: join(dirname(repo), 'my app.crew', 'scout'), branch: 'crew/scout' },
    });
    expect(existsSync(crewFolderFor(repo))).toBe(false);
    expect(await inspectProject(base)).toEqual({ gitAvailable: true, isRepo: false });
  });
});

describe('a project that is a worktree of a bare repository', () => {
  it('still gets isolated copies, and they can be removed', async () => {
    const bare = join(base, 'store.git');
    git(repo, 'clone', '-q', '--bare', repo, bare);
    const work = join(base, 'work');
    git(bare, 'worktree', 'add', '-q', '-b', 'work', work);

    const made = await prepareIsolatedWorkspace(work, 'pixel');
    if (made.kind !== 'created') throw new Error(JSON.stringify(made));
    expect(existsSync(made.workspacePath)).toBe(true);

    const removed = await removeWorktree(made.workspacePath, confirmFor(made.workspacePath));
    expect(removed).toMatchObject({ ok: true });
    expect(existsSync(made.workspacePath)).toBe(false);
  });
});
