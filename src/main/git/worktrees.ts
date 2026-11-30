// Isolated workspaces (B1)

import { existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { ProjectInfo, RemoveWorktreeResult, WorktreeInfo } from '@shared/git';
import { pathKey } from '../handoffs/fileTracker';
import { logError } from '../log';
import { spendConfirm, type ConfirmProof, type ConfirmToken } from './confirm';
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

export interface WorktreePlan {
  repoRoot: string;
  repoName: string;
  slug: string;
  path: string;
  branch: string;
  baseBranch: string | null;
  baseCommit: string | null;
}

/** Folder / branch safe: lower-case letters, digits and single dashes */
export function safeSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'agent';
}

export function crewFolderFor(root: string): string {
  const repo = resolve(root);
  return join(dirname(repo), `${basename(repo)}.crew`);
}

// Is `path` directly inside a `<something>.crew` folder (made by Crew)?
export function isCrewManagedPath(path: string): boolean {
  return basename(dirname(resolve(path)))
    .toLowerCase()
    .endsWith('.crew');
}

async function branchExists(root: string, branch: string): Promise<boolean> {
  const result = await runGit(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], {
    cwd: root,
  });
  return result.code === 0;
}

export async function planWorktree(root: string, agentSlug: string): Promise<WorktreePlan> {
  const repo = resolve(root);
  const crewFolder = crewFolderFor(repo);
  const registered = new Set((await listWorktrees(repo)).map((w) => pathKey(w.path)));
  const base = safeSlug(agentSlug);

  let slug = base;
  for (let n = 2; ; n++) {
    const path = join(crewFolder, slug);
    const taken =
      existsSync(path) ||
      registered.has(pathKey(path)) ||
      (await branchExists(repo, `crew/${slug}`));
    if (!taken) break;
    slug = `${base}-${n}`;
    if (n > 500) throw new Error('Too many worktrees with this name.');
  }
  return {
    repoRoot: repo,
    repoName: basename(repo),
    slug,
    path: join(crewFolder, slug),
    branch: `crew/${slug}`,
    baseBranch: await currentBranch(repo),
    baseCommit: await headCommit(repo),
  };
}

export type CreateWorktreeResult = { ok: true } | { ok: false; error: string };

/** `git worktree add -b <branch> <path> <commit>`. Creates nothing else and never overwrites. */
export async function createWorktree(plan: WorktreePlan): Promise<CreateWorktreeResult> {
  if (!plan.baseCommit) {
    return { ok: false, error: 'This repository has no commits yet, so it cannot be copied.' };
  }
  try {
    mkdirSync(dirname(plan.path), { recursive: true });
  } catch (error) {
    return {
      ok: false,
      error: `Could not create ${dirname(plan.path)}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const result = await runGit(['worktree', 'add', '-b', plan.branch, plan.path, plan.baseCommit], {
    cwd: plan.repoRoot,
    timeoutMs: 180_000,
  });
  if (result.code !== 0) {
    const detail = result.timedOut
      ? 'It took too long.'
      : result.stderr.trim().split(/\r?\n/).at(-1);
    return { ok: false, error: `Git could not create the isolated copy. ${detail ?? ''}`.trim() };
  }
  return { ok: true };
}

export function parseWorktreeList(text: string, crewFolder?: string): WorktreeInfo[] {
  const out: WorktreeInfo[] = [];
  let current: Partial<WorktreeInfo> & { path?: string } = {};
  const flush = () => {
    if (current.path) {
      const path = resolve(current.path);
      out.push({
        path,
        branch: current.branch ?? null,
        head: current.head ?? '',
        isMain: out.length === 0,
        detached: current.detached ?? false,
        locked: current.locked ?? false,
        prunable: current.prunable ?? false,
        crewManaged:
          out.length > 0 &&
          (crewFolder !== undefined
            ? pathKey(dirname(path)) === pathKey(crewFolder)
            : isCrewManagedPath(path)),
      });
    }
    current = {};
  };
  for (const raw of text.split(/\r?\n/)) {
    if (raw === '') {
      flush();
    } else if (raw.startsWith('worktree ')) {
      flush();
      current.path = raw.slice('worktree '.length);
    } else if (raw.startsWith('HEAD ')) current.head = raw.slice(5);
    else if (raw.startsWith('branch ')) current.branch = raw.slice(7).replace(/^refs\/heads\//, '');
    else if (raw === 'detached') current.detached = true;
    else if (raw === 'locked' || raw.startsWith('locked ')) current.locked = true;
    else if (raw === 'prunable' || raw.startsWith('prunable ')) current.prunable = true;
  }
  flush();
  return out;
}

export async function listWorktrees(dir: string): Promise<WorktreeInfo[]> {
  const result = await runGit(['worktree', 'list', '--porcelain'], { cwd: dir });
  if (result.code !== 0) return [];
  const list = parseWorktreeList(result.stdout);
  const main = list[0];
  return main ? parseWorktreeList(result.stdout, crewFolderFor(main.path)) : list;
}

export async function inspectProject(dir: string, agentName?: string): Promise<ProjectInfo> {
  if (!(await isGitAvailable())) return { gitAvailable: false, isRepo: false };
  if (!existsSync(dir) || !(await isRepo(dir))) return { gitAvailable: true, isRepo: false };
  const root = (await mainRepoRoot(dir)) ?? resolve(dir);
  const commit = await headCommit(root);
  const info: ProjectInfo = {
    gitAvailable: true,
    isRepo: true,
    repoRoot: root,
    repoName: basename(root),
    branch: await currentBranch(root),
    hasCommits: commit !== null,
    clean: await isClean(root),
  };
  try {
    const plan = await planWorktree(root, agentName ?? 'agent');
    info.plan = { path: plan.path, branch: plan.branch };
  } catch (error) {
    logError('could not plan a worktree:', error);
  }
  return info;
}

export interface RemoveWorktreeOptions {
  // Required: the user confirmed removing this worktree.
  confirmToken: ConfirmToken | null | undefined;
  /** Needed only when the worktree has uncommitted changes: the user confirmed discarding them */
  forceToken?: ConfirmToken | null;
  deleteBranchToken?: ConfirmToken | null;
}

export const worktreeSubject = (path: string): string => pathKey(resolve(path));

async function gitWorktreeRemove(
  root: string,
  path: string,
  force: ConfirmProof | null,
  proof: ConfirmProof,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (proof.action !== 'remove-worktree') return { ok: false, error: 'Not confirmed.' };
  if (force && force.action !== 'force-remove-worktree')
    return { ok: false, error: 'Not confirmed.' };
  const args = ['worktree', 'remove', ...(force ? ['--force'] : []), path];
  const result = await runGit(args, { cwd: root, timeoutMs: 120_000 });
  if (result.code === 0) return { ok: true };
  return { ok: false, error: result.stderr.trim().split(/\r?\n/).at(-1) ?? 'git failed' };
}

// The one place a branch is deleted: a SAFE delete (`-d`), never `-D`.
async function gitBranchDelete(
  root: string,
  branch: string,
  proof: ConfirmProof,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (proof.action !== 'delete-branch') return { ok: false, error: 'Not confirmed.' };
  const result = await runGit(['branch', '-d', branch], { cwd: root });
  if (result.code === 0) return { ok: true };
  return { ok: false, error: result.stderr.trim().split(/\r?\n/).at(-1) ?? 'git failed' };
}

export async function removeWorktree(
  path: string,
  options: RemoveWorktreeOptions,
): Promise<RemoveWorktreeResult> {
  const target = resolve(path);
  const subject = worktreeSubject(target);
  const proof = spendConfirm(options.confirmToken, 'remove-worktree', subject);
  if (!proof) {
    return {
      ok: false,
      code: 'needs-confirm',
      error: 'Removing a worktree needs your confirmation.',
    };
  }

  const root = existsSync(target) ? await mainRepoRoot(target) : null;
  if (!root) return { ok: false, code: 'not-found', error: 'That folder is not a git worktree.' };
  const entry = (await listWorktrees(root)).find((w) => pathKey(w.path) === pathKey(target));
  if (!entry)
    return {
      ok: false,
      code: 'not-found',
      error: 'That folder is not a worktree of this repository.',
    };
  if (entry.isMain || !entry.crewManaged) {
    return {
      ok: false,
      code: 'not-crew',
      error: 'Only isolated copies made by Crew can be removed from here.',
    };
  }
  if (entry.locked) {
    return { ok: false, code: 'locked', error: 'This worktree is locked by git.' };
  }

  const dirty = !(await isClean(target));
  const forceProof = dirty
    ? spendConfirm(options.forceToken, 'force-remove-worktree', subject)
    : null;
  if (dirty && !forceProof) {
    return {
      ok: false,
      code: 'dirty',
      error: 'This worktree has changes that are not committed. Nothing was removed.',
    };
  }

  const removed = await gitWorktreeRemove(root, target, forceProof, proof);
  if (!removed.ok) return { ok: false, code: 'failed', error: removed.error };

  let branchDeleted = false;
  let branchNote: string | undefined;
  const branch = entry.branch;
  if (options.deleteBranchToken && branch) {
    const branchProof = spendConfirm(options.deleteBranchToken, 'delete-branch', subject);
    if (!branchProof) {
      branchNote = 'The branch was kept (it needs its own confirmation).';
    } else if (!branch.startsWith('crew/')) {
      branchNote = 'The branch was kept (it was not made by Crew).';
    } else {
      const deleted = await gitBranchDelete(root, branch, branchProof);
      branchDeleted = deleted.ok;
      if (!deleted.ok) branchNote = `The branch was kept: ${deleted.error}`;
    }
  }
  return { ok: true, branchDeleted, ...(branchNote ? { branchNote } : {}) };
}

export type IsolatedWorkspace =
  | { kind: 'not-repo' }
  /** A git project, but isolation was not done (the agent uses the folder itself) */
  | { kind: 'skipped'; notice: string }
  | {
      kind: 'created';
      workspacePath: string;
      repoRoot: string;
      baseBranch: string | null;
      notice?: string;
    }
  | { kind: 'failed'; error: string };

export async function prepareIsolatedWorkspace(
  pickedFolder: string,
  slug: string,
): Promise<IsolatedWorkspace> {
  if (!existsSync(pickedFolder) || !(await isGitAvailable()) || !(await isRepo(pickedFolder))) {
    return { kind: 'not-repo' };
  }
  const root = await mainRepoRoot(pickedFolder);
  if (!root) return { kind: 'not-repo' };
  if ((await headCommit(root)) === null) {
    return {
      kind: 'skipped',
      notice: 'This project has no commits yet, so the agent works in the folder itself.',
    };
  }
  const clean = await isClean(root);
  const plan = await planWorktree(root, slug);
  const created = await createWorktree(plan);
  if (!created.ok) return { kind: 'failed', error: created.error };

  // A monorepo subfolder pick: work in the same subfolder of the new copy
  const top = (await repoRoot(pickedFolder)) ?? root;
  const sub = relative(top, resolve(pickedFolder));
  const inside = sub !== '' && !sub.startsWith('..') && !isAbsolute(sub);
  return {
    kind: 'created',
    workspacePath: inside ? join(plan.path, sub) : plan.path,
    repoRoot: root,
    baseBranch: plan.baseBranch ?? plan.baseCommit,
    ...(clean
      ? {}
      : {
          notice:
            'Changes in your project folder that are not committed are not in the isolated copy.',
        }),
  };
}
