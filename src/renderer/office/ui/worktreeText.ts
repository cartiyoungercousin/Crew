// Words and matching for an agent's own branch (git worktree)

import { comparablePath } from '@shared/paths';
import type { ProjectInfo, RemoveWorktreeResult, WorktreeInfo } from '@shared/git';

export function findWorktree(
  worktrees: readonly WorktreeInfo[],
  workspacePath: string,
): WorktreeInfo | null {
  const target = comparablePath(workspacePath);
  let best: WorktreeInfo | null = null;
  let bestLength = -1;
  for (const entry of worktrees) {
    const root = comparablePath(entry.path);
    if (root === '' || entry.isMain) continue;
    if ((target === root || target.startsWith(`${root}/`)) && root.length > bestLength) {
      best = entry;
      bestLength = root.length;
    }
  }
  return best;
}

export interface RemoveCopy {
  title: string;
  folder: string;
  // What happens to the branch, depending on the tick box.
  branch: string;
  agent: string;
}

export function removeCopy(options: {
  agentName: string;
  path: string;
  branch: string | null;
  deleteBranch: boolean;
}): RemoveCopy {
  const { agentName, path, branch, deleteBranch } = options;
  return {
    title: `Remove ${agentName}’s own branch folder?`,
    folder: `The folder ${path} is deleted from your disk.`,
    branch:
      branch === null
        ? 'It is not on a branch right now, so there is no branch to keep.'
        : deleteBranch
          ? `The branch ${branch} is deleted only if everything on it is merged. Otherwise it stays.`
          : `The branch ${branch} stays, with everything committed on it.`,
    agent: `${agentName} works in this folder, so it will have no folder afterwards. Choose a new one in Project folder.`,
  };
}

export const DIRTY_TITLE = 'Throw away uncommitted changes?';
export const DIRTY_TEXT =
  'This folder has changes that were never committed. Removing it deletes them for good, and git cannot bring them back.';

export function removeOutcomeText(result: RemoveWorktreeResult): string {
  if (result.ok) {
    if (result.branchDeleted) return 'The folder and its branch were removed.';
    return result.branchNote
      ? `The folder was removed. ${result.branchNote}`
      : 'The folder was removed. The branch is still there.';
  }
  switch (result.code) {
    case 'dirty':
      return DIRTY_TEXT;
    case 'locked':
      return 'Git has locked this folder, so Crew will not remove it. Unlock it from a terminal (git worktree unlock) and try again.';
    case 'not-crew':
      return 'Only folders that Crew made for an agent can be removed from here.';
    case 'needs-confirm':
      return 'That needs your confirmation. Please try again.';
    case 'bad-request':
      return 'Crew could not read that folder. Nothing was removed.';
    case 'not-found':
      return 'That folder is already gone, or is not a worktree any more. Nothing was removed.';
    case 'failed':
      return `Git could not remove it${result.error ? `: ${result.error}` : '.'} Nothing else was changed.`;
  }
}

export function removeBlockedReason(options: {
  busy: boolean;
  found: boolean;
  crewManaged: boolean;
  locked: boolean;
}): string | null {
  if (options.busy) return 'Stop the current turn first.';
  if (!options.found) return 'Crew could not find this folder in the repository.';
  if (!options.crewManaged) return 'Only folders Crew made can be removed from here.';
  if (options.locked) return 'Git has locked this folder.';
  return null;
}

export interface OwnBranchRow {
  show: boolean;
  disabledReason: string | null;
  details: string;
}

export function ownBranchRow(real: boolean, info: ProjectInfo | null): OwnBranchRow {
  const hidden: OwnBranchRow = { show: false, disabledReason: null, details: '' };
  if (!real || info === null || !info.gitAvailable || !info.isRepo) return hidden;
  if (info.hasCommits === false) {
    return {
      show: true,
      disabledReason: 'This repository has no commits yet, so it cannot be copied.',
      details: '',
    };
  }
  if (!info.plan) return hidden;
  const lines = [
    `Makes the branch ${info.plan.branch} in its own folder: ${info.plan.path}.`,
    'Your project folder stays as it is; merge the branch when you are happy.',
  ];
  if (info.clean === false) lines.push('Uncommitted work in your project is not copied.');
  return { show: true, disabledReason: null, details: lines.join(' ') };
}
