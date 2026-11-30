// Is the GitHub CLI there, and is it signed in?

import type { GhStatus } from '@shared/github';
import { parseGhAccount, parseGhVersion } from '@shared/github';
import type { CommandRunner } from './ghRunner';

export async function checkGh(runner: CommandRunner, cwd: string): Promise<GhStatus> {
  const version = await runner.run('gh', ['--version'], { cwd, timeoutMs: 15_000 });
  if (version.missing || version.code !== 0) return { state: 'missing' };
  const v = parseGhVersion(version.stdout) ?? 'unknown';
  const auth = await runner.run('gh', ['auth', 'status', '--hostname', 'github.com'], {
    cwd,
    timeoutMs: 30_000,
  });
  if (auth.code !== 0) return { state: 'signed-out', version: v };
  return { state: 'ready', version: v, account: parseGhAccount(`${auth.stdout}\n${auth.stderr}`) };
}

export function looksSignedOut(stderr: string): boolean {
  return /gh auth login|not logged in|authentication required|http 401|bad credentials/i.test(
    stderr,
  );
}
