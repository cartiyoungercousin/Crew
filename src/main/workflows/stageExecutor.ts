import type { StageRequest, StageResult } from './WorkflowRunner';
import { runGit, type GitResult } from '../git/git';

type Git = (args: readonly string[], options: { cwd: string }) => Promise<GitResult>;

export function safeRefName(text: string): string | null {
  const name = text.trim();
  if (name === '' || name.length > 100) return null;
  if (!/^[A-Za-z0-9._/-]+$/.test(name)) return null;
  if (name.startsWith('-') || name.startsWith('/') || name.endsWith('/') || name.endsWith('.lock'))
    return null;
  if (name.includes('..') || name.includes('//') || name.endsWith('.')) return null;
  return name;
}

export async function runStage(request: StageRequest, git: Git = runGit): Promise<StageResult> {
  const cwd = request.workspace;
  if (cwd === '') return { ok: false, error: 'This workflow has no room (folder) to work in.' };
  const fail = (what: string, r: GitResult): StageResult => ({
    ok: false,
    error: `git ${what} failed: ${(r.stderr || r.stdout || 'no output').trim().slice(0, 300)}`,
  });
  switch (request.action) {
    case 'branch': {
      const name = safeRefName(request.text);
      if (!name)
        return {
          ok: false,
          error: 'The branch name is not valid (letters, digits and . _ / - only).',
        };
      const r = await git(['switch', '-c', name], { cwd });
      return r.code === 0 ? { ok: true, detail: `Created branch ${name}.` } : fail('switch', r);
    }
    case 'tag': {
      const name = safeRefName(request.text);
      if (!name)
        return {
          ok: false,
          error: 'The tag name is not valid (letters, digits and . _ / - only).',
        };
      const r = await git(['tag', name], { cwd });
      return r.code === 0 ? { ok: true, detail: `Created tag ${name}.` } : fail('tag', r);
    }
    case 'commit': {
      const message = request.text.trim();
      if (message === '' || message.length > 500)
        return { ok: false, error: 'The commit message must be 1 to 500 characters.' };
      const add = await git(['add', '-A'], { cwd });
      if (add.code !== 0) return fail('add', add);
      const r = await git(['commit', '-m', message], { cwd });
      return r.code === 0 ? { ok: true, detail: 'Committed.' } : fail('commit', r);
    }
    default:
      return {
        ok: false,
        error: `"${request.action}" needs an integration that is not available yet.`,
      };
  }
}
