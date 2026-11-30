// Types shared by main, preload and the windows for isolated workspaces (git worktrees) and undo
// snapshots.

export interface ProjectInfo {
  gitAvailable: boolean;
  /** The folder is inside a git work tree */
  isRepo: boolean;
  repoRoot?: string;
  repoName?: string;
  /** Checked-out branch, or null when HEAD is detached or the repo has no commits yet */
  branch?: string | null;
  hasCommits?: boolean;
  clean?: boolean;
  /** Where an isolated copy for this agent would go */
  plan?: { path: string; branch: string };
}

export interface WorktreeInfo {
  path: string;
  branch: string | null;
  head: string;
  isMain: boolean;
  detached: boolean;
  locked: boolean;
  prunable: boolean;
  // Lives under `<repo>.crew/`: made by Crew and removable from Crew (after confirmation).
  crewManaged: boolean;
}

export interface RemoveWorktreeRequest {
  path: string;
  force?: boolean;
  // Also delete the `crew/...` branch (safe delete: refused when it has unmerged commits).
  deleteBranch?: boolean;
}

export type RemoveWorktreeResult =
  | { ok: true; branchDeleted: boolean; branchNote?: string }
  | {
      ok: false;
      error: string;
      code:
        'bad-request' | 'needs-confirm' | 'not-found' | 'not-crew' | 'dirty' | 'locked' | 'failed';
    };

export interface WorktreesChanged {
  repoRoot: string;
  worktrees: WorktreeInfo[];
}

// One restore point: the state of an agent's workspace just BEFORE a turn started.
export interface SnapshotInfo {
  id: string;
  agentId: string;
  turnId: string;
  ref: string;
  createdAt: number;
  fileCount: number;
  /** Why the snapshot is partial or missing (too large, timed out...), or null */
  warning: string | null;
  /** Can this snapshot be rewound to? (ref exists and the agent still works in the same folder.) */
  restorable: boolean;
}

export interface SnapshotsChanged {
  agentId: string;
  snapshots: SnapshotInfo[];
}

export interface RewindPreview {
  changed: string[];
  /** Files created after the snapshot (not ignored): they get DELETED */
  added: string[];
  removed: string[];
}

export type PreviewRewindResult = ({ ok: true } & RewindPreview) | { ok: false; error: string };

export type RewindResult =
  ({ ok: true; safety: SnapshotInfo } & RewindPreview) | { ok: false; error: string };
