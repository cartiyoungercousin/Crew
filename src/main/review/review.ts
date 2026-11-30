import { randomUUID } from 'node:crypto';
import { relative, resolve } from 'node:path';
import type { AdapterKind } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import type { SendMessageResult } from '@shared/ipc';
import {
  MAX_COMMIT_MESSAGE,
  MAX_REVIEW_TITLE,
  MAX_SEND_BACK_NOTE,
  type AcceptReviewRequest,
  type MergeWorktreeResult,
  type ReviewActionResult,
  type ReviewDiffResult,
  type ReviewItem,
} from '@shared/review';
import { resolveAgentPath } from '../handoffs/fileTracker';
import { spendConfirm, type ConfirmToken } from '../git/confirm';
import { currentBranch, isRepo, repoRoot } from '../git/git';
import { isClean } from '../git/quietStatus';
import type { SnapshotService } from '../git/snapshots';
import { rewindSubject } from '../git/snapshots';
import type { UserActionTicket } from '../agents/tickets';
import { logError } from '../log';
import type { Db } from '../storage';
import {
  getReviewRow,
  getReviewRowForTurn,
  insertReview,
  listReviewRows,
  setReviewCommit,
  setReviewMerged,
  setReviewStatus,
  type ReviewRow,
} from '../storage/reviews';
import { commitInWorktree, mergeBranch } from './reviewGit';

export interface ReviewAgentView {
  name: string;
  adapter: AdapterKind;
  workspacePath: string;
  busy: boolean;
  worktreeOf?: string;
  // The branch (or commit) the worktree was started from.
  baseBranch?: string | null;
}

export interface ReviewServiceOptions {
  db: Db;
  snapshots: Pick<
    SnapshotService,
    | 'hasSnapshot'
    | 'captureAfter'
    | 'dropAfter'
    | 'changedSince'
    | 'diffTurn'
    | 'workspaceHash'
    | 'listSnapshots'
    | 'rewind'
  >;
  getAgent: (agentId: string) => ReviewAgentView | undefined;
  agents: { startTurn(agentId: string, text: string, ticket: UserActionTicket): SendMessageResult };
  // Called with every review (newest first) after any change.
  onChanged: (reviews: ReviewItem[]) => void;
  now?: () => number;
  newId?: () => string;
}

interface OpenTurn {
  turnId: string;
  title: string;
  files: Set<string>;
}

const firstLine = (text: string): string =>
  text
    .split(/\r?\n/)
    .find((l) => l.trim() !== '')
    ?.trim() ?? '';

const publicItem = ({ workspaceHash: _h, afterRef: _a, ...item }: ReviewRow): ReviewItem => {
  void _h;
  void _a;
  return item;
};

const slash = (path: string): string => path.replace(/\\/g, '/');

export class ReviewService {
  private readonly now: () => number;
  private readonly open = new Map<string, OpenTurn>();
  private disposed = false;

  constructor(private readonly options: ReviewServiceOptions) {
    this.now = options.now ?? Date.now;
  }

  handleEvent(event: AgentEvent): void {
    if (this.disposed) return;
    switch (event.type) {
      case 'turn_start':
        this.open.set(event.agentId, {
          turnId: event.turnId,
          title: firstLine(event.payload.userMessage).slice(0, MAX_REVIEW_TITLE),
          files: new Set(),
        });
        return;
      case 'file_write': {
        const turn = this.open.get(event.agentId);
        if (turn && turn.turnId === event.turnId && event.payload.path !== '') {
          turn.files.add(event.payload.path);
        }
        return;
      }
      case 'turn_end': {
        const turn = this.open.get(event.agentId);
        if (turn?.turnId !== event.turnId) return;
        this.open.delete(event.agentId);
        if (event.payload.reason !== 'done') return;
        void this.createFor(event.agentId, turn).catch((error: unknown) =>
          logError('could not create a review item:', error),
        );
        return;
      }
      default:
        return;
    }
  }

  private async createFor(agentId: string, turn: OpenTurn): Promise<void> {
    const agent = this.options.getAgent(agentId);
    if (!agent || agent.adapter === 'external') return;
    const { snapshots } = this.options;
    if (getReviewRowForTurn(this.options.db, agentId, turn.turnId)) return;

    let files: string[] | null = null;
    let afterRef = '';
    if (snapshots.hasSnapshot(agentId, turn.turnId)) {
      afterRef = await snapshots.captureAfter(agentId, turn.turnId);
      const changed = await snapshots.changedSince(agentId, turn.turnId, afterRef);
      if (changed !== null) files = changed.map((c) => c.path);
    }
    // No restore point (the mock agent, a snapshot that failed): fall back to what the agent
    // reported
    files ??= [...turn.files].map((p) => this.relativeToWorkspace(agent.workspacePath, p));
    files = [...new Set(files)].sort();
    if (files.length === 0) return;
    if (this.disposed || !this.options.getAgent(agentId)) return;

    const row: ReviewRow = {
      id: this.options.newId?.() ?? randomUUID(),
      agentId,
      turnId: turn.turnId,
      title: turn.title !== '' ? turn.title : `Changes by ${agent.name}`,
      files,
      status: 'pending',
      createdAt: this.now(),
      resolvedAt: null,
      commitSha: null,
      mergedSha: null,
      note: null,
      workspaceHash: snapshots.workspaceHash(agent.workspacePath),
      afterRef,
    };
    try {
      insertReview(this.options.db, row);
    } catch (error) {
      logError('could not save a review item (the agent was removed?):', error);
      return;
    }
    this.notify();
  }

  private relativeToWorkspace(workspace: string, path: string): string {
    const abs = resolveAgentPath(workspace, path);
    const rel = relative(resolve(workspace), abs);
    return rel === '' || rel.startsWith('..') || /^[A-Za-z]:/.test(rel) ? slash(abs) : slash(rel);
  }

  list(): ReviewItem[] {
    try {
      return listReviewRows(this.options.db).map(publicItem);
    } catch (error) {
      logError('could not list reviews:', error);
      return [];
    }
  }

  get(reviewId: string): ReviewItem | null {
    const row = getReviewRow(this.options.db, reviewId);
    return row ? publicItem(row) : null;
  }

  // The unified diff of what the turn changed (text only, size-capped, binary files listed).
  // Read-only.
  async getDiff(reviewId: string): Promise<ReviewDiffResult> {
    const row = getReviewRow(this.options.db, reviewId);
    if (!row) return { ok: false, error: 'That review is gone.' };
    const { snapshots } = this.options;
    if (!snapshots.hasSnapshot(row.agentId, row.turnId)) {
      return {
        ok: false,
        error:
          'There is no saved copy of the folder from before this turn (it was too big, took too long, or this agent does not keep one), so no diff can be shown. The changed files are listed.',
      };
    }
    return snapshots.diffTurn(row.agentId, row.turnId, row.afterRef);
  }

  async accept(
    request: AcceptReviewRequest,
    options: { confirmToken?: ConfirmToken | null } = {},
  ): Promise<ReviewActionResult> {
    const row = getReviewRow(this.options.db, request.reviewId);
    if (!row) return { ok: false, error: 'That review is gone.' };
    if (row.status !== 'pending')
      return { ok: false, error: `This review is already ${statusWord(row.status)}.` };

    let note: string | undefined;
    if (request.commit !== undefined) {
      const message = request.commit.message.trim();
      if (message === '') return { ok: false, error: 'Write a commit message first.' };
      if (message.length > MAX_COMMIT_MESSAGE)
        return { ok: false, error: 'That commit message is too long.' };
      const agent = this.options.getAgent(row.agentId);
      if (!agent) return { ok: false, error: 'That agent is gone.' };
      if (!agent.worktreeOf) {
        return {
          ok: false,
          error:
            'This agent works directly in your folder, not in an isolated copy, so there is nothing to commit here.',
        };
      }
      if (agent.busy)
        return {
          ok: false,
          error: `${agent.name} is working. Wait for it to finish or stop it first.`,
        };
      const proof = spendConfirm(options.confirmToken, 'commit-review', row.id);
      if (!proof) return { ok: false, error: 'Committing needs your confirmation.' };
      const result = await commitInWorktree(agent.workspacePath, row.files, message, proof);
      if (!result.ok) return { ok: false, error: result.error };
      setReviewCommit(this.options.db, row.id, result.sha);
      if (result.nothingToCommit) note = 'These changes were already committed.';
    }
    setReviewStatus(this.options.db, row.id, 'accepted', { resolvedAt: this.now() });
    this.notify();
    return { ok: true, review: this.get(row.id)!, ...(note ? { note } : {}) };
  }

  async mergeWorktree(
    reviewId: string,
    options: { confirmToken?: ConfirmToken | null; message?: string } = {},
  ): Promise<MergeWorktreeResult> {
    const row = getReviewRow(this.options.db, reviewId);
    if (!row) return { ok: false, code: 'unknown', error: 'That review is gone.' };
    if (row.status !== 'accepted') {
      return {
        ok: false,
        code: 'not-accepted',
        error: 'Accept the changes first. Nothing is merged without your review.',
      };
    }
    const agent = this.options.getAgent(row.agentId);
    if (!agent?.worktreeOf) {
      return {
        ok: false,
        code: 'no-worktree',
        error: 'This agent works directly in your folder, so there is no separate copy to merge.',
      };
    }
    if (agent.busy) {
      return {
        ok: false,
        code: 'busy',
        error: `${agent.name} is working. Wait for it to finish or stop it first.`,
      };
    }
    const proof = spendConfirm(options.confirmToken, 'merge-worktree', row.id);
    if (!proof)
      return { ok: false, code: 'needs-confirm', error: 'Merging needs your confirmation.' };

    const main = agent.worktreeOf;
    const worktree = (await repoRoot(agent.workspacePath)) ?? agent.workspacePath;
    const branch = await currentBranch(worktree);
    if (!branch?.startsWith('crew/')) {
      return {
        ok: false,
        code: 'wrong-branch',
        error:
          'The isolated copy is not on its own crew/ branch any more, so Crew will not merge it.',
      };
    }
    if (!(await isClean(worktree))) {
      return {
        ok: false,
        code: 'dirty-worktree',
        error:
          'The isolated copy has changes that are not committed, and they would be left out. Commit them first (Accept with a commit).',
      };
    }
    if (!(await isRepo(main))) {
      return {
        ok: false,
        code: 'failed',
        error: 'The project folder is not a git repository any more.',
      };
    }
    const base = agent.baseBranch ?? null;
    const mainBranch = await currentBranch(main);
    if (!base || mainBranch !== base) {
      return {
        ok: false,
        code: 'wrong-branch',
        error: base
          ? `Your project folder is on "${mainBranch ?? 'no branch'}" but this work started from "${base}". Switch it back yourself first; Crew never switches branches.`
          : 'This work did not start from a branch, so Crew will not guess where to merge it.',
      };
    }
    if (!(await isClean(main))) {
      return {
        ok: false,
        code: 'dirty-main',
        error:
          'Your project folder has changes that are not committed. Commit or stash them first, then merge. Nothing was merged.',
      };
    }

    const message = options.message?.trim() || `Merge ${branch} into ${base}`;
    const merged = await mergeBranch(main, branch, message, proof);
    if (!merged.ok) {
      return merged.code === 'conflict'
        ? { ok: false, code: 'conflict', error: merged.error, files: merged.files }
        : { ok: false, code: 'failed', error: merged.error };
    }
    setReviewMerged(this.options.db, row.id, merged.sha);
    this.notify();
    return {
      ok: true,
      review: this.get(row.id)!,
      branch,
      into: base,
      sha: merged.sha,
      alreadyMerged: merged.alreadyMerged,
    };
  }

  checkSendBack(
    reviewId: string,
    note: string,
  ): { ok: true; message: string } | { ok: false; error: string } {
    const row = getReviewRow(this.options.db, reviewId);
    if (!row) return { ok: false, error: 'That review is gone.' };
    if (row.status !== 'pending')
      return { ok: false, error: `This review is already ${statusWord(row.status)}.` };
    const text = note.trim();
    if (text === '') return { ok: false, error: 'Tell the agent what to change.' };
    if (text.length > MAX_SEND_BACK_NOTE) return { ok: false, error: 'That note is too long.' };
    const listed = row.files
      .slice(0, 50)
      .map((f) => `- ${f}`)
      .join('\n');
    const more = row.files.length > 50 ? `\n- … and ${row.files.length - 50} more` : '';
    return {
      ok: true,
      message: `Changes requested: ${text}\n\nFiles from the last turn:\n${listed}${more}`,
    };
  }

  sendBack(reviewId: string, note: string, ticket: UserActionTicket): ReviewActionResult {
    const checked = this.checkSendBack(reviewId, note);
    if (!checked.ok) return checked;
    const row = getReviewRow(this.options.db, reviewId)!;
    const started = this.options.agents.startTurn(row.agentId, checked.message, ticket);
    if (!started.ok) return { ok: false, error: started.error };
    setReviewStatus(this.options.db, row.id, 'sent_back', {
      resolvedAt: this.now(),
      note: note.trim(),
    });
    this.notify();
    return { ok: true, review: this.get(row.id)! };
  }

  async discard(
    reviewId: string,
    options: { confirmToken?: ConfirmToken | null } = {},
  ): Promise<ReviewActionResult> {
    const row = getReviewRow(this.options.db, reviewId);
    if (!row) return { ok: false, error: 'That review is gone.' };
    if (row.status !== 'pending')
      return { ok: false, error: `This review is already ${statusWord(row.status)}.` };
    const agent = this.options.getAgent(row.agentId);
    if (!agent) return { ok: false, error: 'That agent is gone.' };
    if (agent.busy)
      return { ok: false, error: `${agent.name} is working. Stop it before discarding.` };

    const snapshots = this.options.snapshots.listSnapshots(row.agentId); // newest first
    const at = snapshots.findIndex((s) => s.turnId === row.turnId);
    if (at < 0 || !snapshots[at]!.restorable) {
      return {
        ok: false,
        error:
          'There is no saved copy of the folder from before this turn, so it cannot be rewound.',
      };
    }
    // Newer turns that left work behind (a review that was not discarded) would be undone too
    const newer = new Set(snapshots.slice(0, at).map((s) => s.turnId));
    const keeps = this.list().some(
      (r) => r.agentId === row.agentId && r.status !== 'discarded' && newer.has(r.turnId),
    );
    if (keeps) {
      return {
        ok: false,
        error:
          'The agent has worked since this turn, and rewinding would undo that too. Discard the newest turn first.',
      };
    }
    const result = await this.options.snapshots.rewind(row.agentId, row.turnId, {
      confirmToken: options.confirmToken,
    });
    if (!result.ok) return { ok: false, error: result.error };
    setReviewStatus(this.options.db, row.id, 'discarded', { resolvedAt: this.now() });
    void this.options.snapshots.dropAfter(row.agentId, row.turnId);
    this.notify();
    return {
      ok: true,
      review: this.get(row.id)!,
      note: `Restored ${result.changed.length + result.removed.length} file(s) and removed ${result.added.length} new one(s).`,
    };
  }

  rewindSubjectFor(reviewId: string): string | null {
    const row = getReviewRow(this.options.db, reviewId);
    return row ? rewindSubject(row.agentId, row.turnId) : null;
  }

  dispose(): void {
    this.disposed = true;
    this.open.clear();
  }

  private notify(): void {
    if (this.disposed) return;
    this.options.onChanged(this.list());
  }
}

function statusWord(status: ReviewItem['status']): string {
  return status === 'sent_back' ? 'sent back' : status;
}
