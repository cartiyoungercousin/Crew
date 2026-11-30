export type ReviewStatus = 'pending' | 'accepted' | 'sent_back' | 'discarded';

export interface ReviewItem {
  id: string;
  agentId: string;
  turnId: string;
  title: string;
  /** Paths relative to the agent's workspace (forward slashes), sorted */
  files: string[];
  status: ReviewStatus;
  createdAt: number;
  resolvedAt: number | null;
  commitSha: string | null;
  mergedSha: string | null;
  /** The user's note when they sent it back */
  note: string | null;
}

export type ReviewFileStatus = 'added' | 'modified' | 'deleted';

export interface ReviewFileChange {
  path: string;
  status: ReviewFileStatus;
  /** Binary files are listed but their content is never shown */
  binary: boolean;
  additions: number | null;
  deletions: number | null;
}

export type ReviewDiffResult =
  | {
      ok: true;
      // Unified diff of the text files (what the turn changed), size-capped.
      text: string;
      files: ReviewFileChange[];
      truncated: boolean;
      omitted: string[];
      live: boolean;
    }
  | { ok: false; error: string };

export interface AcceptReviewRequest {
  reviewId: string;
  commit?: { message: string };
}

export type ReviewActionResult =
  { ok: true; review: ReviewItem; note?: string } | { ok: false; error: string };

export type MergeFailureCode =
  | 'needs-confirm'
  | 'unknown'
  | 'not-accepted'
  | 'no-worktree'
  | 'dirty-main'
  | 'dirty-worktree'
  | 'wrong-branch'
  | 'busy'
  | 'conflict'
  | 'failed';

export type MergeWorktreeResult =
  | {
      ok: true;
      review: ReviewItem;
      branch: string;
      into: string;
      sha: string;
      alreadyMerged: boolean;
    }
  | {
      ok: false;
      code: MergeFailureCode;
      error: string;
      // For a conflict: the files git could not merge. The repository was left as it was.
      files?: string[];
    };

export const MAX_REVIEW_TITLE = 200;
export const MAX_SEND_BACK_NOTE = 4000;
export const MAX_COMMIT_MESSAGE = 2000;
