import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { runGit, headCommit } from '../git/git';
import type { ConfirmProof } from '../git/confirm';

const MAX_PATHSPEC_CHARS = 20_000;

const lastLine = (text: string): string =>
  text.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? 'git failed';

function friendly(stderr: string): string {
  if (/please tell me who you are|unable to auto-detect|empty ident name/i.test(stderr)) {
    return 'Git does not know your name and email yet. Set them with `git config --global user.name "…"` and `git config --global user.email "…"`, then try again.';
  }
  return lastLine(stderr);
}

function pathspecGroups(files: readonly string[]): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const file of files) {
    const spec = `:(literal)${file}`;
    if (size + spec.length > MAX_PATHSPEC_CHARS && current.length > 0) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(spec);
    size += spec.length + 1;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

async function knownFiles(cwd: string, files: readonly string[]): Promise<string[]> {
  const gone = files.filter((file) => !existsSync(resolve(cwd, file)));
  if (gone.length === 0) return [...files];
  const tracked = new Set<string>();
  for (const group of pathspecGroups(gone)) {
    const listed = await runGit(['ls-files', '-z', '--', ...group], { cwd });
    if (listed.code !== 0) return [...files]; // let `git add` say what is wrong
    for (const path of listed.stdout.split('\0')) if (path !== '') tracked.add(path);
  }
  const dropped = new Set(gone.filter((file) => !tracked.has(file)));
  return files.filter((file) => !dropped.has(file));
}

export type CommitOutcome =
  { ok: true; sha: string; nothingToCommit: boolean } | { ok: false; error: string };

export async function commitInWorktree(
  cwd: string,
  files: readonly string[],
  message: string,
  proof: ConfirmProof,
): Promise<CommitOutcome> {
  if (proof.action !== 'commit-review') return { ok: false, error: 'Not confirmed.' };
  for (const group of pathspecGroups(await knownFiles(cwd, files))) {
    const add = await runGit(['add', '-A', '--', ...group], { cwd, timeoutMs: 120_000 });
    if (add.code !== 0) return { ok: false, error: friendly(add.stderr) };
  }
  const staged = await runGit(['diff', '--cached', '--quiet'], { cwd });
  if (staged.code === 0) {
    const sha = await headCommit(cwd);
    return sha
      ? { ok: true, sha, nothingToCommit: true }
      : { ok: false, error: 'Nothing to commit.' };
  }
  const commit = await runGit(['commit', '-m', message], { cwd, timeoutMs: 120_000 });
  if (commit.code !== 0)
    return { ok: false, error: friendly(`${commit.stderr}\n${commit.stdout}`) };
  const sha = await headCommit(cwd);
  return sha
    ? { ok: true, sha, nothingToCommit: false }
    : { ok: false, error: 'The commit was made but its id could not be read.' };
}

export type MergeOutcome =
  | { ok: true; sha: string; alreadyMerged: boolean }
  | { ok: false; code: 'conflict'; files: string[]; error: string }
  | { ok: false; code: 'failed'; error: string };

export async function mergeBranch(
  repo: string,
  branch: string,
  message: string,
  proof: ConfirmProof,
): Promise<MergeOutcome> {
  if (proof.action !== 'merge-worktree')
    return { ok: false, code: 'failed', error: 'Not confirmed.' };
  const before = await headCommit(repo);
  if (!before) return { ok: false, code: 'failed', error: 'The project has no commits yet.' };

  const merge = await runGit(['merge', '--no-ff', '--no-edit', '-m', message, branch], {
    cwd: repo,
    timeoutMs: 300_000,
    env: { GIT_MERGE_AUTOEDIT: 'no' },
  });
  if (merge.code === 0) {
    const sha = (await headCommit(repo)) ?? before;
    return { ok: true, sha, alreadyMerged: sha === before };
  }

  // Failed
  const conflicted = await runGit(['diff', '--name-only', '-z', '--diff-filter=U'], { cwd: repo });
  const files = conflicted.stdout.split('\0').filter(Boolean).sort();
  const inProgress =
    (await runGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: repo })).code === 0;
  if (inProgress) {
    const abort = await runGit(['merge', '--abort'], { cwd: repo });
    const after = await headCommit(repo);
    if (abort.code !== 0 || after !== before) {
      return {
        ok: false,
        code: 'failed',
        error: `The merge stopped and could not be undone automatically (${lastLine(abort.stderr)}). Run "git merge --abort" in ${repo}.`,
      };
    }
  }
  if (files.length > 0 || inProgress) {
    return {
      ok: false,
      code: 'conflict',
      files,
      error:
        files.length > 0
          ? `The two versions change the same lines in ${files.length} file${files.length === 1 ? '' : 's'}. Nothing was merged and your project is exactly as it was.`
          : 'The merge could not be completed. Nothing was merged and your project is exactly as it was.',
    };
  }
  return { ok: false, code: 'failed', error: friendly(`${merge.stderr}\n${merge.stdout}`) };
}
