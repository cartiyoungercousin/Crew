// Runs one Check command (Workflows v2 A1)

import {
  execFile,
  type ChildProcess,
  type ExecFileOptionsWithStringEncoding,
} from 'node:child_process';
import { markProcessGroup, killProcessTree } from '../agents/cli/processTree';
import { CHECK_TAIL_LINES } from '@shared/workflow';
import { parseCheckCommand, tailOf } from '@shared/workflowCheck';

export interface CheckProcessSpec {
  file: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface CheckProcessResult {
  code: number | null;
  output: string;
  timedOut: boolean;
  aborted: boolean;
  /** Set when the program could not be started at all */
  spawnError?: string;
}

export type CheckProcess = (spec: CheckProcessSpec) => Promise<CheckProcessResult>;

const MAX_OUTPUT = 2 * 1024 * 1024;

export const realCheckProcess: CheckProcess = (spec) =>
  new Promise<CheckProcessResult>((resolve) => {
    let child: ChildProcess | null = null;
    let aborted = false;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Stop and the timeout end the whole tree, not only the program started here
    const stopTree = (): void => {
      if (child) killProcessTree(child);
    };
    const onAbort = (): void => {
      aborted = true;
      stopTree();
    };
    try {
      child = execFile(
        spec.file,
        spec.args,
        {
          cwd: spec.cwd,
          // Our own timer below ends the tree at timeoutMs
          timeout: spec.timeoutMs + 5000,
          // macOS / Linux: its own process group, so the whole tree can be stopped
          // (killProcessTree)
          detached: process.platform !== 'win32',
          windowsHide: true,
          shell: false,
          maxBuffer: MAX_OUTPUT,
          encoding: 'utf8',
          env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
        } as ExecFileOptionsWithStringEncoding,
        (error, stdout, stderr) => {
          if (timer) clearTimeout(timer);
          spec.signal?.removeEventListener('abort', onAbort);
          const output = `${stdout ?? ''}${stderr ? `${stdout ? '\n' : ''}${stderr}` : ''}`;
          if (!error) {
            resolve({ code: 0, output, timedOut: false, aborted });
            return;
          }
          const e = error as NodeJS.ErrnoException & { killed?: boolean; code?: number | string };
          if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') stopTree(); // execFile stopped only the direct child
          const stopped = timedOut || aborted;
          const started = typeof e.code === 'number' || e.killed === true || stopped;
          resolve({
            code: typeof e.code === 'number' && !stopped ? e.code : null,
            output,
            timedOut: (timedOut || e.killed === true) && !aborted,
            aborted,
            ...(started ? {} : { spawnError: e.message }),
          });
        },
      );
      markProcessGroup(child);
      timer = setTimeout(() => {
        timedOut = true;
        stopTree();
      }, spec.timeoutMs);
      timer.unref();
      if (spec.signal?.aborted) onAbort();
      else spec.signal?.addEventListener('abort', onAbort, { once: true });
    } catch (error) {
      resolve({
        code: null,
        output: '',
        timedOut: false,
        aborted: false,
        spawnError: error instanceof Error ? error.message : String(error),
      });
    }
  });

const WINDOWS_SHIMS = new Set([
  'npm',
  'npx',
  'yarn',
  'pnpm',
  'corepack',
  'bun',
  'tsc',
  'vitest',
  'jest',
  'eslint',
]);

export function launchSpec(
  file: string,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
): { file: string; args: string[] } {
  if (platform === 'win32') {
    const base = file
      .toLowerCase()
      .replace(/^.*[\\/]/, '')
      .replace(/\.(cmd|bat)$/, '');
    const isShim = WINDOWS_SHIMS.has(base) || /\.(cmd|bat)$/i.test(file);
    // `%` expands environment variables inside cmd.exe, so it is never allowed on this path.
    if (isShim && ![file, ...args].some((w) => w.includes('%'))) {
      return { file: 'cmd.exe', args: ['/d', '/s', '/c', file, ...args] };
    }
  }
  return { file, args: [...args] };
}

export type CheckRunResult =
  | { ok: true; exitCode: number; passed: boolean; tail: string; timedOut: boolean }
  | { ok: false; error: string; aborted: boolean };

export interface RunCheckOptions {
  command: string;
  cwd: string;
  timeoutMs: number;
  signal?: AbortSignal;
  process?: CheckProcess;
  platform?: NodeJS.Platform;
}

export async function runCheckCommand(options: RunCheckOptions): Promise<CheckRunResult> {
  const parsed = parseCheckCommand(options.command);
  if (!parsed.ok) return { ok: false, error: parsed.error, aborted: false };
  const spec = launchSpec(parsed.file, parsed.args, options.platform);
  const result = await (options.process ?? realCheckProcess)({
    ...spec,
    cwd: options.cwd,
    timeoutMs: options.timeoutMs,
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (result.aborted) return { ok: false, error: 'The check was stopped.', aborted: true };
  if (result.spawnError !== undefined) {
    return {
      ok: false,
      error: `Could not start "${parsed.file}": ${result.spawnError}`,
      aborted: false,
    };
  }
  const exitCode = result.code ?? -1;
  const note = result.timedOut
    ? `\n[Crew stopped this check after ${Math.round(options.timeoutMs / 1000)} seconds]`
    : '';
  return {
    ok: true,
    exitCode,
    passed: exitCode === 0 && !result.timedOut,
    tail: tailOf(`${result.output}${note}`, CHECK_TAIL_LINES),
    timedOut: result.timedOut,
  };
}
