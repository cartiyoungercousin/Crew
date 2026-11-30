// Which GitHub repository does a project folder push to?

import type { RepoSlug } from '@shared/github';
import { parseGithubRemote } from '@shared/github';
import type { CommandRunner } from './ghRunner';

export type RemoteLookup =
  { ok: true; repo: RepoSlug } | { ok: false; reason: 'no-remote' | 'not-github' };

export async function detectGithubRemote(
  runner: CommandRunner,
  folder: string,
): Promise<RemoteLookup> {
  const result = await runner.run('git', ['remote', 'get-url', 'origin'], {
    cwd: folder,
    timeoutMs: 10_000,
    maxBytes: 16 * 1024,
  });
  const url = result.stdout.trim().split(/\r?\n/)[0] ?? '';
  if (result.code !== 0 || url === '') return { ok: false, reason: 'no-remote' };
  const repo = parseGithubRemote(url);
  return repo ? { ok: true, repo } : { ok: false, reason: 'not-github' };
}
