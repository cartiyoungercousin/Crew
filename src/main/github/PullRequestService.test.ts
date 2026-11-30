import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GhStatus } from '@shared/github';
import { buildPrCommands } from '@shared/github';
import { mintConfirm, spendConfirm } from '../git/confirm';
import { FakeRunner, failResult, okResult } from './ghTestKit';
import {
  PullRequestService,
  pushBranch,
  type PrAgentView,
  type PrReviewView,
} from './PullRequestService';
import { GithubStore } from './store';

const PR_URL = 'https://github.com/acme/widgets/pull/42';

let tmp: string;
let runner: FakeRunner;
let store: GithubStore;
let gh: GhStatus;
let review: PrReviewView | null;
let agent: PrAgentView | undefined;
let service: PullRequestService;
let bodyAtCreate: string | null;

function worktreeRunner(
  over: Partial<{ head: string; defaultBranch: string; status: string }> = {},
): FakeRunner {
  return new FakeRunner()
    .onCommand('git', ['rev-parse', '--show-toplevel'], okResult('/wt\n'))
    .onCommand(
      'git',
      ['symbolic-ref', '--short', '-q', 'HEAD'],
      okResult(`${over.head ?? 'crew/mika'}\n`),
    )
    .onCommand(
      'git',
      ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD'],
      over.defaultBranch === undefined
        ? failResult('no origin/HEAD')
        : okResult(`origin/${over.defaultBranch}\n`),
    )
    .onCommand('git', ['status'], okResult(over.status ?? ''))
    .onCommand(
      'git',
      ['remote', 'get-url', 'origin'],
      okResult('git@github.com:acme/widgets.git\n'),
    )
    .onCommand(
      'git',
      ['push'],
      okResult('', 'To github.com:acme/widgets.git\n * [new branch] crew/mika -> crew/mika'),
    )
    .onCommand('gh', ['pr', 'create'], (call) => {
      const file = call.args[call.args.indexOf('--body-file') + 1]!;
      bodyAtCreate = readFileSync(file, 'utf8');
      return okResult(
        `Creating pull request for crew/mika into main in acme/widgets\n\n${PR_URL}\n`,
      );
    });
}

function build(r: FakeRunner): void {
  runner = r;
  service = new PullRequestService({
    runner,
    store,
    getReview: () => review,
    getAgent: () => agent,
    gh: () => gh,
    tmpRoot: tmp,
  });
}

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'crew-pr-test-'));
  store = new GithubStore(null);
  gh = { state: 'ready', version: '2.60.1', account: 'octo' };
  review = {
    id: 'rev1',
    agentId: 'a1',
    status: 'accepted',
    title: 'Fix the flicker',
    files: ['src/a.ts', 'src/b.ts'],
  };
  agent = {
    name: 'Mika',
    workspacePath: '/wt',
    worktreeOf: '/main',
    baseBranch: 'main',
    busy: false,
  };
  bodyAtCreate = null;
  build(worktreeRunner());
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const request = { reviewId: 'rev1', title: 'Fix the flicker', body: 'Description\n\nWith lines' };
const pushes = () => runner.callsOf('git', 'push');
const creates = () => runner.callsOf('gh', 'pr', 'create');

describe('preview', () => {
  it('shows the target and starts from the review: agent name, branch, summary', async () => {
    const result = await service.preview('rev1');
    expect(result).toMatchObject({
      ok: true,
      repo: 'acme/widgets',
      base: 'main',
      branch: 'crew/mika',
      agentName: 'Mika',
      title: 'Fix the flicker',
      existingUrl: null,
    });
    if (!result.ok) throw new Error('unreachable');
    expect(result.body).toContain('Prepared by Mika in Crew, on branch `crew/mika`');
    expect(result.body).toContain('- src/a.ts');
    // reading only: nothing was pushed or created
    expect(pushes()).toEqual([]);
    expect(creates()).toEqual([]);
  });

  it.each([
    ['the review is gone', () => (review = null), 'unknown'],
    ['the review is not accepted', () => (review!.status = 'pending'), 'not-accepted'],
    ['the agent works in the owner folder', () => (agent!.worktreeOf = undefined), 'no-worktree'],
    ['the agent is busy', () => (agent!.busy = true), 'busy'],
    ['gh is missing', () => (gh = { state: 'missing' }), 'gh-missing'],
    ['gh is still being checked', () => (gh = { state: 'checking' }), 'gh-missing'],
    ['gh is signed out', () => (gh = { state: 'signed-out', version: '2' }), 'gh-signed-out'],
    [
      'the work did not start from a branch',
      () => (agent!.baseBranch = 'a1b2c3d4e5f6a7b8c9d0'),
      'bad-branch',
    ],
    ['there is no base at all', () => (agent!.baseBranch = null), 'bad-branch'],
  ])('is refused when %s', async (_name, change, code) => {
    change();
    const result = await service.preview('rev1');
    expect(result).toMatchObject({ ok: false, code });
  });

  it('is refused for a branch that is not Crew own, the base, or the default branch', async () => {
    build(worktreeRunner({ head: 'main' }));
    expect(await service.preview('rev1')).toMatchObject({ ok: false, code: 'bad-branch' });
    build(worktreeRunner({ head: 'feature/x' }));
    expect(await service.preview('rev1')).toMatchObject({ ok: false, code: 'bad-branch' });
    build(worktreeRunner({ defaultBranch: 'crew/mika' }));
    expect(await service.preview('rev1')).toMatchObject({ ok: false, code: 'protected-branch' });
    agent!.baseBranch = 'crew/mika';
    build(worktreeRunner());
    expect(await service.preview('rev1')).toMatchObject({ ok: false, code: 'protected-branch' });
  });

  it('is refused when there are uncommitted changes, no origin, or an origin that is not github.com', async () => {
    build(worktreeRunner({ status: ' M src/a.ts\0' }));
    expect(await service.preview('rev1')).toMatchObject({ ok: false, code: 'dirty-worktree' });
    build(
      worktreeRunner().onCommand(
        'git',
        ['remote', 'get-url', 'origin'],
        failResult('no such remote'),
      ),
    );
    expect(await service.preview('rev1')).toMatchObject({ ok: false, code: 'no-remote' });
    build(
      worktreeRunner().onCommand(
        'git',
        ['remote', 'get-url', 'origin'],
        okResult('https://gitlab.com/a/b.git\n'),
      ),
    );
    expect(await service.preview('rev1')).toMatchObject({ ok: false, code: 'no-remote' });
  });
});

describe('create', () => {
  const confirm = (id = 'rev1') => mintConfirm('create-pr', id);

  it('without a confirm token nothing is pushed and nothing is created', async () => {
    for (const confirmToken of [
      undefined,
      null,
      {} as never,
      mintConfirm('merge-worktree', 'rev1'),
      confirm('other'),
    ]) {
      const result = await service.create(request, { confirmToken });
      expect(result).toMatchObject({ ok: false, code: 'needs-confirm' });
    }
    expect(await service.create(request)).toMatchObject({ ok: false, code: 'needs-confirm' });
    expect(pushes()).toEqual([]);
    expect(creates()).toEqual([]);
  });

  it('a token works once', async () => {
    const token = confirm();
    expect(await service.create(request, { confirmToken: token })).toMatchObject({ ok: true });
    expect(await service.create(request, { confirmToken: token })).toMatchObject({
      ok: false,
      code: 'needs-confirm',
    });
    expect(pushes()).toHaveLength(1);
  });

  it('on confirm, runs exactly the two commands the dialog showed, in order, in the worktree', async () => {
    const result = await service.create(request, { confirmToken: confirm() });
    expect(result).toEqual({ ok: true, url: PR_URL, repo: 'acme/widgets', branch: 'crew/mika' });

    const ran = runner.calls.filter(
      (c) =>
        (c.program === 'git' && c.args[0] === 'push') || (c.program === 'gh' && c.args[0] === 'pr'),
    );
    expect(ran.map((c) => `${c.program} ${c.args.slice(0, 2).join(' ')}`)).toEqual([
      'git push -u',
      'gh pr create',
    ]);
    expect(ran.every((c) => c.cwd === '/wt')).toBe(true);
    expect(pushes()[0]!.args).toEqual(['push', '-u', 'origin', 'crew/mika']);

    const bodyFile = creates()[0]!.args[creates()[0]!.args.indexOf('--body-file') + 1]!;
    const [, expected] = buildPrCommands({
      repo: 'acme/widgets',
      base: 'main',
      branch: 'crew/mika',
      title: 'Fix the flicker',
      bodyFile,
    });
    expect(creates()[0]!.args).toEqual(expected.args);
    expect(bodyAtCreate).toBe('Description\n\nWith lines');
    // the temporary file and its folder are gone
    expect(existsSync(bodyFile)).toBe(false);
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('never pushes with force, to another branch or anywhere but origin', async () => {
    await service.create(request, { confirmToken: confirm() });
    for (const call of runner.calls) {
      expect(call.args.join(' ')).not.toMatch(
        /--force|\s-f(\s|$)|\+|--mirror|--delete|--all|:refs/,
      );
    }
    expect(runner.unexpected).toEqual([]);
  });

  it('remembers the pull request, so the dialog shows it next time', async () => {
    await service.create(request, { confirmToken: confirm() });
    expect(store.prFor('rev1')).toBe(PR_URL);
    expect(await service.preview('rev1')).toMatchObject({ ok: true, existingUrl: PR_URL });
  });

  it('a failed push stops there, with the stderr tail, and creates nothing', async () => {
    build(
      worktreeRunner().onCommand(
        'git',
        ['push'],
        failResult(
          `remote: Permission denied\nfatal: unable to access 'https://octo:ghp_abcdefghijklmnopqrstuvwxyz0123@github.com/acme/widgets.git/'`,
        ),
      ),
    );
    const result = await service.create(request, { confirmToken: confirm() });
    expect(result).toMatchObject({ ok: false, code: 'push-failed' });
    if (result.ok) throw new Error('unreachable');
    expect(result.stderrTail).toContain('Permission denied');
    expect(result.stderrTail).not.toContain('ghp_');
    expect(creates()).toEqual([]);
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('a failed gh pr create says the branch is pushed, with the stderr tail', async () => {
    build(
      worktreeRunner().onCommand(
        'gh',
        ['pr', 'create'],
        failResult('GraphQL: No commits between main and crew/mika'),
      ),
    );
    const result = await service.create(request, { confirmToken: confirm() });
    expect(result).toMatchObject({ ok: false, code: 'pr-failed', pushed: true });
    if (result.ok) throw new Error('unreachable');
    expect(result.stderrTail).toContain('No commits between');
    expect(pushes()).toHaveLength(1);
    expect(store.prFor('rev1')).toBeNull();
  });

  it('an existing pull request for the branch counts as done and shows its address', async () => {
    build(
      worktreeRunner().onCommand(
        'gh',
        ['pr', 'create'],
        failResult(
          `a pull request for branch "crew/mika" into branch "main" already exists:\n${PR_URL}`,
        ),
      ),
    );
    const result = await service.create(request, { confirmToken: confirm() });
    expect(result).toMatchObject({ ok: true, url: PR_URL });
  });

  it('refuses a bad title or description before anything else', async () => {
    for (const bad of [
      { ...request, title: '   ' },
      { ...request, title: 'x'.repeat(300) },
      { ...request, body: 'b'.repeat(30_000) },
    ]) {
      expect(await service.create(bad, { confirmToken: confirm() })).toMatchObject({
        ok: false,
        code: 'bad-text',
      });
    }
    expect(pushes()).toEqual([]);
  });

  it('every check of the preview applies again at confirm time', async () => {
    gh = { state: 'missing' };
    expect(await service.create(request, { confirmToken: confirm() })).toMatchObject({
      ok: false,
      code: 'gh-missing',
    });
    gh = { state: 'ready', version: '2', account: null };
    build(worktreeRunner({ head: 'main' }));
    expect(await service.create(request, { confirmToken: confirm() })).toMatchObject({
      ok: false,
      code: 'bad-branch',
    });
    expect(pushes()).toEqual([]);
  });

  it('a title with quotes, dollar signs or a leading dash is one argument, never a shell string', async () => {
    const title = '--force "$(rm -rf /)" `x`';
    await service.create({ ...request, title }, { confirmToken: confirm() });
    const args = creates()[0]!.args;
    expect(args[args.indexOf('--title') + 1]).toBe(title);
    expect(args.filter((a) => a === '--force')).toEqual([]);
  });
});

describe('pushBranch is the only push, and wants a proof', () => {
  const proofFor = (action: Parameters<typeof mintConfirm>[0]) =>
    spendConfirm(mintConfirm(action, 's'), action, 's')!;
  const good = { program: 'git' as const, args: ['push', '-u', 'origin', 'crew/mika'] };

  it('needs a create-pr proof', async () => {
    const r = new FakeRunner();
    expect(await pushBranch(r, '/wt', good, proofFor('rewind'))).toMatchObject({ ok: false });
    expect(await pushBranch(r, '/wt', good, proofFor('merge-worktree'))).toMatchObject({
      ok: false,
    });
    expect(r.calls).toEqual([]);
    r.onCommand('git', ['push'], okResult());
    expect(await pushBranch(r, '/wt', good, proofFor('create-pr'))).toEqual({ ok: true });
    expect(r.calls).toHaveLength(1);
  });

  it.each([
    ['force', ['push', '--force', '-u', 'origin', 'crew/mika']],
    ['short force', ['push', '-f', 'origin', 'crew/mika']],
    ['another remote', ['push', '-u', 'upstream', 'crew/mika']],
    ['the main branch', ['push', '-u', 'origin', 'main']],
    ['a refspec to main', ['push', '-u', 'origin', 'crew/mika:main']],
    ['a plus refspec', ['push', '-u', 'origin', '+crew/mika']],
    ['extra arguments', ['push', '-u', 'origin', 'crew/mika', 'main']],
    ['a different verb', ['fetch', '-u', 'origin', 'crew/mika']],
    ['a delete', ['push', '-u', 'origin', ':crew/mika']],
  ])('refuses %s', async (_name, args) => {
    const r = new FakeRunner().onCommand('git', [], okResult());
    expect(
      await pushBranch(r, '/wt', { program: 'git', args }, proofFor('create-pr')),
    ).toMatchObject({ ok: false });
    expect(r.calls).toEqual([]);
  });

  it('and refuses gh', async () => {
    const r = new FakeRunner().onCommand('git', [], okResult());
    expect(
      await pushBranch(r, '/wt', { program: 'gh', args: good.args }, proofFor('create-pr')),
    ).toMatchObject({
      ok: false,
    });
    expect(r.calls).toEqual([]);
  });
});
