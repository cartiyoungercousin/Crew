import { describe, expect, it } from 'vitest';
import type { GitResult } from '../git/git';
import { runStage, safeRefName } from './stageExecutor';

const ok = (): GitResult => ({ code: 0, stdout: '', stderr: '', timedOut: false });
const bad = (stderr = 'fatal: nope'): GitResult => ({
  code: 1,
  stdout: '',
  stderr,
  timedOut: false,
});

function fakeGit(results: GitResult[] = []) {
  const calls: { args: readonly string[]; cwd: string }[] = [];
  return {
    calls,
    git: (args: readonly string[], options: { cwd: string }) => {
      calls.push({ args, cwd: options.cwd });
      return Promise.resolve(results.shift() ?? ok());
    },
  };
}

describe('safeRefName', () => {
  it('allows ordinary branch and tag names only', () => {
    for (const good of ['feat/login', 'release-2026.11.18', 'v1.2.3', 'a_b', 'x'])
      expect(safeRefName(good), good).toBe(good);
    for (const bad of [
      '',
      '  ',
      '-rf',
      '--force',
      'a b',
      'a;b',
      'a$(x)',
      'a..b',
      'a//b',
      '/abs',
      'a/',
      'a.lock',
      'a.',
      'a\nb',
      'a`b`',
      "a'b",
      'a:b',
      'x'.repeat(101),
    ]) {
      expect(safeRefName(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(safeRefName('  padded  ')).toBe('padded');
  });
});

describe('runStage: local git behind a gate, always an argument array', () => {
  it('branch = git switch -c <name>', async () => {
    const f = fakeGit();
    expect(
      await runStage({ action: 'branch', text: 'feat/x', workspace: '/ws', runId: 'r' }, f.git),
    ).toEqual({ ok: true, detail: 'Created branch feat/x.' });
    expect(f.calls).toEqual([{ args: ['switch', '-c', 'feat/x'], cwd: '/ws' }]);
  });

  it('tag = git tag <name>', async () => {
    const f = fakeGit();
    expect(
      await runStage({ action: 'tag', text: 'v1.0.0', workspace: '/ws', runId: 'r' }, f.git),
    ).toMatchObject({ ok: true });
    expect(f.calls[0]?.args).toEqual(['tag', 'v1.0.0']);
  });

  it('commit = git add -A, then git commit -m <message> (the message is ONE argument)', async () => {
    const f = fakeGit();
    const message = 'Fix: it\'s "quoted"; rm -rf / && echo $(id)';
    expect(
      await runStage({ action: 'commit', text: message, workspace: '/ws', runId: 'r' }, f.git),
    ).toMatchObject({ ok: true });
    expect(f.calls.map((c) => c.args)).toEqual([
      ['add', '-A'],
      ['commit', '-m', message],
    ]);
  });

  it('refuses a bad ref name or an empty message before running git', async () => {
    const f = fakeGit();
    expect(
      await runStage(
        { action: 'branch', text: 'x; rm -rf /', workspace: '/ws', runId: 'r' },
        f.git,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await runStage({ action: 'tag', text: '--delete', workspace: '/ws', runId: 'r' }, f.git),
    ).toMatchObject({ ok: false });
    expect(
      await runStage({ action: 'commit', text: '  ', workspace: '/ws', runId: 'r' }, f.git),
    ).toMatchObject({ ok: false });
    expect(
      await runStage(
        { action: 'commit', text: 'x'.repeat(501), workspace: '/ws', runId: 'r' },
        f.git,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await runStage({ action: 'branch', text: 'ok', workspace: '', runId: 'r' }, f.git),
    ).toMatchObject({ ok: false });
    expect(f.calls).toEqual([]);
  });

  it('reports a git failure; a failed add never commits', async () => {
    const f = fakeGit([bad('fatal: not a repo')]);
    const r = await runStage(
      { action: 'commit', text: 'msg', workspace: '/ws', runId: 'r' },
      f.git,
    );
    expect(r).toMatchObject({
      ok: false,
      error: expect.stringMatching(/git add failed: fatal: not a repo/),
    });
    expect(f.calls).toHaveLength(1);
    expect(
      await runStage(
        { action: 'tag', text: 'v1', workspace: '/ws', runId: 'r' },
        fakeGit([bad()]).git,
      ),
    ).toMatchObject({ ok: false });
  });

  it('push, merge, discard, delete, publish and pr never run git at all (they need an integration)', async () => {
    for (const action of ['push', 'merge', 'discard', 'delete_branch', 'publish', 'pr'] as const) {
      const f = fakeGit();
      expect(
        await runStage({ action, text: 'x', workspace: '/ws', runId: 'r' }, f.git),
        action,
      ).toMatchObject({ ok: false, error: expect.stringMatching(/needs an integration/) });
      expect(f.calls).toEqual([]);
    }
  });
});
