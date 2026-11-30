import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MAX_PR_BODY,
  MAX_PR_TITLE,
  buildPrCommands,
  cleanGithubText,
  defaultPrBody,
  defaultPrTitle,
  isBaseBranchName,
  isProtectedBranch,
  isPushableBranch,
  parsePrUrl,
  stderrTail,
  type CreatePrRequest,
  type CreatePrResult,
  type GhStatus,
  type PrCommand,
  type PrFailureCode,
  type PrPreviewResult,
  type RepoSlug,
} from '@shared/github';
import type { ReviewStatus } from '@shared/review';
import { spendConfirm, type ConfirmProof, type ConfirmToken } from '../git/confirm';
import { logError } from '../log';
import type { CommandRunner } from './ghRunner';
import { detectGithubRemote } from './remote';
import type { GithubStore } from './store';

export interface PrReviewView {
  id: string;
  agentId: string;
  status: ReviewStatus;
  title: string;
  files: readonly string[];
  /** The review's pull request, if one was made already (kept by the GitHub store) */
}

export interface PrAgentView {
  name: string;
  workspacePath: string;
  worktreeOf?: string;
  // The branch (or commit) the worktree was started from.
  baseBranch?: string | null;
  busy: boolean;
}

export interface PullRequestServiceOptions {
  runner: CommandRunner;
  store: GithubStore;
  getReview: (reviewId: string) => PrReviewView | null;
  getAgent: (agentId: string) => PrAgentView | undefined;
  gh: () => GhStatus;
  tmpRoot?: string;
}

interface Plan {
  repo: RepoSlug;
  base: string;
  branch: string;
  /** The folder git and gh run in: the agent's worktree */
  cwd: string;
  agentName: string;
  review: PrReviewView;
}

type Planned = { ok: true; plan: Plan } | { ok: false; code: PrFailureCode; error: string };

const fail = (
  code: PrFailureCode,
  error: string,
): { ok: false; code: PrFailureCode; error: string } => ({
  ok: false,
  code,
  error,
});

const line = (text: string): string => text.trim().split(/\r?\n/)[0]?.trim() ?? '';

export async function pushBranch(
  runner: CommandRunner,
  cwd: string,
  command: PrCommand,
  proof: ConfirmProof,
): Promise<{ ok: true } | { ok: false; error: string; stderr: string }> {
  if (proof.action !== 'create-pr') return { ok: false, error: 'Not confirmed.', stderr: '' };
  const [verb, flag, remote, branch, ...rest] = command.args;
  if (
    command.program !== 'git' ||
    verb !== 'push' ||
    flag !== '-u' ||
    remote !== 'origin' ||
    !isPushableBranch(branch) ||
    rest.length > 0
  ) {
    return { ok: false, error: 'Crew will only push the work branch to origin.', stderr: '' };
  }
  const result = await runner.run('git', ['push', '-u', 'origin', branch], {
    cwd,
    timeoutMs: 180_000,
    maxBytes: 256 * 1024,
  });
  if (result.code === 0) return { ok: true };
  return {
    ok: false,
    error: 'git could not push the branch. Nothing was created on GitHub.',
    stderr: result.timedOut ? `${result.stderr}\nTimed out.` : result.stderr,
  };
}

export class PullRequestService {
  constructor(private readonly options: PullRequestServiceOptions) {}

  private async plan(reviewId: string): Promise<Planned> {
    const { runner } = this.options;
    const review = this.options.getReview(reviewId);
    if (!review) return fail('unknown', 'That review is gone.');
    if (review.status !== 'accepted') {
      return fail(
        'not-accepted',
        'Accept the changes first. Nothing is pushed without your review.',
      );
    }
    const agent = this.options.getAgent(review.agentId);
    if (!agent?.worktreeOf) {
      return fail(
        'no-worktree',
        'This agent works directly in your folder, so there is no separate branch to push.',
      );
    }
    if (agent.busy) {
      return fail('busy', `${agent.name} is working. Wait for it to finish or stop it first.`);
    }
    const gh = this.options.gh();
    if (gh.state === 'missing' || gh.state === 'checking') {
      return fail('gh-missing', 'Needs the GitHub CLI (gh).');
    }
    if (gh.state === 'signed-out') {
      return fail('gh-signed-out', 'gh is not signed in. Run gh auth login in a terminal first.');
    }

    const here = agent.workspacePath;
    const top = await runner.run('git', ['rev-parse', '--show-toplevel'], {
      cwd: here,
      timeoutMs: 10_000,
    });
    const cwd = top.code === 0 && line(top.stdout) !== '' ? line(top.stdout) : here;

    const head = await runner.run('git', ['symbolic-ref', '--short', '-q', 'HEAD'], {
      cwd,
      timeoutMs: 10_000,
    });
    const branch = head.code === 0 ? line(head.stdout) : '';
    if (!isPushableBranch(branch)) {
      return fail(
        'bad-branch',
        'The isolated copy is not on its own crew/ branch, so Crew will not push it.',
      );
    }
    const base = agent.baseBranch ?? null;
    if (!isBaseBranchName(base)) {
      return fail(
        'bad-branch',
        'This work did not start from a branch, so Crew cannot tell where the pull request should go.',
      );
    }
    const origin = await runner.run(
      'git',
      ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD'],
      { cwd, timeoutMs: 10_000 },
    );
    const defaultBranch =
      origin.code === 0 ? line(origin.stdout).replace(/^origin\//, '') || null : null;
    if (isProtectedBranch(branch, base, defaultBranch)) {
      return fail(
        'protected-branch',
        'Crew never pushes the base branch or the default branch. This work has to be on its own crew/ branch.',
      );
    }
    const status = await runner.run(
      'git',
      ['status', '--porcelain', '-z', '--untracked-files=normal'],
      {
        cwd,
        timeoutMs: 30_000,
        maxBytes: 1024 * 1024,
      },
    );
    if (status.code !== 0 || status.stdout !== '') {
      return fail(
        'dirty-worktree',
        'The isolated copy has changes that are not committed, and they would be left out. Commit them first (Accept with a commit).',
      );
    }
    const remote = await detectGithubRemote(runner, cwd);
    if (!remote.ok) {
      return fail(
        'no-remote',
        remote.reason === 'not-github'
          ? 'The origin remote is not on github.com, so there is nowhere to open a pull request.'
          : 'This project has no origin remote to push to.',
      );
    }
    return {
      ok: true,
      plan: { repo: remote.repo, base, branch, cwd, agentName: agent.name, review },
    };
  }

  async preview(reviewId: string): Promise<PrPreviewResult> {
    const planned = await this.plan(reviewId);
    if (!planned.ok) return planned;
    const { plan } = planned;
    return {
      ok: true,
      repo: plan.repo,
      base: plan.base,
      branch: plan.branch,
      agentName: plan.agentName,
      title: defaultPrTitle(plan.review.title, plan.agentName),
      body: defaultPrBody({
        agentName: plan.agentName,
        branch: plan.branch,
        base: plan.base,
        reviewTitle: plan.review.title,
        files: plan.review.files,
      }),
      existingUrl: this.options.store.prFor(reviewId),
    };
  }

  async create(
    request: CreatePrRequest,
    options: { confirmToken?: ConfirmToken | null } = {},
  ): Promise<CreatePrResult> {
    const title = cleanGithubText(request.title).replace(/\s+/g, ' ').trim();
    const body = cleanGithubText(request.body);
    if (title === '' || title.length > MAX_PR_TITLE) {
      return fail('bad-text', 'Give the pull request a title (up to 256 characters).');
    }
    if (body.length > MAX_PR_BODY) return fail('bad-text', 'That description is too long.');

    const planned = await this.plan(request.reviewId);
    if (!planned.ok) return planned;
    const { plan } = planned;
    const proof = spendConfirm(options.confirmToken, 'create-pr', request.reviewId);
    if (!proof) return fail('needs-confirm', 'Creating a pull request needs your confirmation.');

    let dir: string | null = null;
    try {
      dir = await mkdtemp(join(this.options.tmpRoot ?? tmpdir(), 'crew-pr-'));
      const bodyFile = join(dir, 'description.md');
      await writeFile(bodyFile, body, { encoding: 'utf8', mode: 0o600 });
      const [push, create] = buildPrCommands({
        repo: plan.repo,
        base: plan.base,
        branch: plan.branch,
        title,
        bodyFile,
      });

      const pushed = await pushBranch(this.options.runner, plan.cwd, push, proof);
      if (!pushed.ok) {
        return {
          ok: false,
          code: 'push-failed',
          error: pushed.error,
          stderrTail: stderrTail(pushed.stderr),
        };
      }
      const made = await this.options.runner.run('gh', create.args, {
        cwd: plan.cwd,
        timeoutMs: 120_000,
        maxBytes: 256 * 1024,
      });
      const text = `${made.stdout}\n${made.stderr}`;
      if (made.code === 0 || /already exists/i.test(made.stderr)) {
        const url = parsePrUrl(text, plan.repo);
        if (url) this.options.store.setPr(request.reviewId, url);
        return { ok: true, url, repo: plan.repo, branch: plan.branch };
      }
      return {
        ok: false,
        code: 'pr-failed',
        error: 'The branch was pushed, but GitHub did not create the pull request.',
        stderrTail: stderrTail(made.timedOut ? `${made.stderr}\nTimed out.` : made.stderr),
        pushed: true,
      };
    } catch (error) {
      logError('could not create the pull request:', error);
      return fail('pr-failed', 'Could not create the pull request.');
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
