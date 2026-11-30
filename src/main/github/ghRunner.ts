import { execFile } from 'node:child_process';
import { runGit } from '../git/git';

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  missing: boolean;
}

export interface CommandOptions {
  /** the project folder the program runs in */
  cwd: string;
  timeoutMs?: number;
  // Largest output kept, in bytes (a bigger answer is a failure, not a truncated success).
  maxBytes?: number;
}

export type GithubProgram = 'gh' | 'git';

export interface CommandRunner {
  run(
    program: GithubProgram,
    args: readonly string[],
    options: CommandOptions,
  ): Promise<CommandResult>;
}

export const DEFAULT_COMMAND_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

/** Quiet, non-interactive gh: no prompts, no colour, no update check, no spinner */
const GH_ENV: Record<string, string> = {
  GH_PROMPT_DISABLED: '1',
  GH_NO_UPDATE_NOTIFIER: '1',
  GH_SPINNER_DISABLED: '1',
  GH_NO_EXTENSION_UPDATE_NOTIFIER: '1',
  NO_COLOR: '1',
  CLICOLOR: '0',
};

function runGh(args: readonly string[], options: CommandOptions): Promise<CommandResult> {
  const timeout = options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
  return new Promise<CommandResult>((done) => {
    try {
      execFile(
        'gh',
        [...args],
        {
          cwd: options.cwd,
          env: { ...process.env, ...GH_ENV },
          timeout,
          maxBuffer: options.maxBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
          windowsHide: true,
          encoding: 'utf8',
        },
        (error, stdout, stderr) => {
          if (!error) {
            done({ code: 0, stdout, stderr, timedOut: false, missing: false });
            return;
          }
          const e = error as NodeJS.ErrnoException & { killed?: boolean };
          done({
            code: typeof e.code === 'number' ? e.code : -1,
            stdout: stdout ?? '',
            stderr: stderr || (typeof e.message === 'string' ? e.message : ''),
            timedOut: e.killed === true,
            missing: e.code === 'ENOENT',
          });
        },
      );
    } catch (error) {
      done({
        code: -1,
        stdout: '',
        stderr: error instanceof Error ? error.message : String(error),
        timedOut: false,
        missing: (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT',
      });
    }
  });
}

// The real runner: `gh` through execFile, `git` through the same wrapper the rest of Crew uses.
export const realCommandRunner: CommandRunner = {
  async run(program, args, options) {
    if (program === 'gh') return runGh(args, options);
    const result = await runGit(args, {
      cwd: options.cwd,
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.maxBytes !== undefined ? { maxBuffer: options.maxBytes } : {}),
    });
    return {
      code: result.code,
      stdout: result.stdout,
      stderr: result.stderr,
      timedOut: result.timedOut,
      missing: false,
    };
  },
};

// The last meaningful line of an error, for a one-line status.
export const lastLine = (text: string): string =>
  text.trim().split(/\r?\n/).filter(Boolean).at(-1)?.slice(0, 200) ?? '';
