import { execFile } from 'node:child_process';

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Set when the program could not be started at all (e.g. ENOENT) */
  spawnError?: string;
}

export type RunFile = (
  file: string,
  args: readonly string[],
  options?: { timeoutMs?: number; cwd?: string },
) => Promise<RunResult>;

const DEFAULT_TIMEOUT_MS = 15_000;

export const runFile: RunFile = (file, args, options = {}) =>
  new Promise<RunResult>((resolve) => {
    try {
      execFile(
        file,
        [...args],
        {
          timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          windowsHide: true,
          shell: false,
          ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
          maxBuffer: 1024 * 1024,
          encoding: 'utf8',
        },
        (error, stdout, stderr) => {
          if (!error) {
            resolve({ code: 0, stdout, stderr, timedOut: false });
            return;
          }
          const e = error as NodeJS.ErrnoException & { killed?: boolean; code?: number | string };
          const started = typeof e.code === 'number' || e.killed === true;
          resolve({
            code: typeof e.code === 'number' ? e.code : null,
            stdout: stdout ?? '',
            stderr: stderr ?? '',
            timedOut: e.killed === true,
            ...(started ? {} : { spawnError: e.message }),
          });
        },
      );
    } catch (error) {
      // execFile can throw synchronously (e.g. EFTYPE for a file that is not a program).
      resolve({
        code: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        spawnError: error instanceof Error ? error.message : String(error),
      });
    }
  });
