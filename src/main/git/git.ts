// Thin wrapper around the `git` program

import { execFile } from 'node:child_process';
import { resolve } from 'node:path';

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface GitOptions {
  cwd?: string;
  gitDir?: string;
  /** Use this folder as the work tree (`--work-tree`) */
  workTree?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Largest stdout we keep (bytes) */
  maxBuffer?: number;
}

export const DEFAULT_GIT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_BUFFER = 64 * 1024 * 1024;

/** Variables that would redirect git away from the repository we mean */
const STRIPPED_ENV = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX'];

function buildEnv(extra: Record<string, string> | undefined): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of STRIPPED_ENV) delete env[key];
  env.GIT_OPTIONAL_LOCKS = '0';
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_ASKPASS = 'echo';
  env.GCM_INTERACTIVE = 'never';
  env.LC_ALL = 'C';
  return { ...env, ...extra };
}

export function runGit(args: readonly string[], options: GitOptions = {}): Promise<GitResult> {
  const full: string[] = [];
  if (options.gitDir !== undefined) full.push(`--git-dir=${options.gitDir}`);
  if (options.workTree !== undefined) full.push(`--work-tree=${options.workTree}`);
  full.push(...args);
  const timeout = options.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS;

  return new Promise<GitResult>((done) => {
    try {
      execFile(
        'git',
        full,
        {
          cwd: options.cwd,
          env: buildEnv(options.env),
          timeout,
          maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
          windowsHide: true,
          encoding: 'utf8',
          ...(options.signal ? { signal: options.signal } : {}),
        },
        (error, stdout, stderr) => {
          if (!error) {
            done({ code: 0, stdout, stderr, timedOut: false });
            return;
          }
          const e = error as NodeJS.ErrnoException & { killed?: boolean };
          const timedOut = e.killed === true && !options.signal?.aborted;
          done({
            code: typeof e.code === 'number' ? e.code : -1,
            stdout: stdout ?? '',
            stderr: stderr || (typeof e.message === 'string' ? e.message : ''),
            timedOut,
          });
        },
      );
    } catch (error) {
      done({
        code: -1,
        stdout: '',
        stderr: error instanceof Error ? error.message : String(error),
        timedOut: false,
      });
    }
  });
}

/** stdout without the trailing newline */
const line = (result: GitResult): string => result.stdout.replace(/\r?\n$/, '');

let gitAvailable: Promise<boolean> | null = null;

// Is `git` installed and runnable? Checked once per run.
export function isGitAvailable(): Promise<boolean> {
  gitAvailable ??= runGit(['--version'], { timeoutMs: 10_000 }).then((r) => r.code === 0);
  return gitAvailable;
}

// Is `dir` inside a git work tree? (False for a bare repository, a missing folder or no git.)
export async function isRepo(dir: string): Promise<boolean> {
  const result = await runGit(['rev-parse', '--is-inside-work-tree'], { cwd: dir });
  return result.code === 0 && line(result) === 'true';
}

export async function repoRoot(dir: string): Promise<string | null> {
  const result = await runGit(['rev-parse', '--show-toplevel'], { cwd: dir });
  if (result.code !== 0) return null;
  const top = line(result);
  return top ? resolve(top) : null;
}

export async function mainRepoRoot(dir: string): Promise<string | null> {
  const result = await runGit(['worktree', 'list', '--porcelain'], { cwd: dir });
  if (result.code === 0) {
    const first = result.stdout.split(/\r?\n/).find((l) => l.startsWith('worktree '));
    if (first) return resolve(first.slice('worktree '.length));
  }
  return repoRoot(dir);
}

export async function currentBranch(dir: string): Promise<string | null> {
  const result = await runGit(['symbolic-ref', '--short', '-q', 'HEAD'], { cwd: dir });
  if (result.code !== 0) return null;
  return line(result) || null;
}

// The commit HEAD points at, or null in a repository with no commits yet.
export async function headCommit(dir: string): Promise<string | null> {
  const result = await runGit(['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: dir });
  return result.code === 0 ? line(result) || null : null;
}

export async function isClean(dir: string): Promise<boolean> {
  const result = await runGit(['status', '--porcelain', '-z', '--untracked-files=normal'], {
    cwd: dir,
  });
  return result.code === 0 && result.stdout === '';
}
