// Runs one Check command (Workflows v2 A1)

import { execFile } from 'node:child_process';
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
  spawnError?: string;
}

export type CheckProcess = (spec: CheckProcessSpec) => Promise<CheckProcessResult>;

const MAX_OUTPUT = 2 * 1024 * 1024;

export const realCheckProcess: CheckProcess = (spec) =>
  new Promise<CheckProcessResult>((resolve) => {
    let child: ReturnType<typeof execFile> | null = null;
    let aborted = false;
    const onAbort = () => {
      aborted = true;
      child?.kill();
    };
    try {
      child = execFile(
        spec.file,
        spec.args,
        {
          cwd: spec.cwd,
          timeout: spec.timeoutMs,
          windowsHide: true,
          shell: false,
          maxBuffer: MAX_OUTPUT,
          encoding: 'utf8',
          env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
        },
        (error, stdout, stderr) => {
          spec.signal?.removeEventListener('abort', onAbort);
          const output = `${stdout ?? ''}${stderr ? `${stdout ? '\n' : ''}${stderr}` : ''}`;
          if (!error) {
            resolve({ code: 0, output, timedOut: false, aborted });
            return;
          }
          const e = error as NodeJS.ErrnoException & { killed?: boolean; code?: number | string };
          const started = typeof e.code === 'number' || e.killed === true;
          resolve({
            code: typeof e.code === 'number' ? e.code : null,
            output,
            timedOut: e.killed === true && !aborted,
            aborted,
            ...(started ? {} : { spawnError: e.message }),
          });
        },
      );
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
