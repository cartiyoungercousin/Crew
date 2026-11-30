// The words of Settings > Storage. Plain functions so they can be tested without a window.

import { formatBytes, type CleanupReport } from '@shared/storage';

export const STORAGE_NOTE =
  "Claude Code's own history (~/.claude) is not Crew's and is never touched.";

/** One calm sentence about what "Clean up now" did */
export function cleanupSummary(report: CleanupReport): string {
  const parts: string[] = [];
  if (report.shadowsCompacted > 0) {
    parts.push(
      `compacted ${report.shadowsCompacted} undo ${report.shadowsCompacted === 1 ? 'history' : 'histories'}`,
    );
  }
  if (report.orphanShadowsRemoved > 0) {
    parts.push(
      `removed ${report.orphanShadowsRemoved} undo ${report.orphanShadowsRemoved === 1 ? 'history' : 'histories'} of deleted folders`,
    );
  }
  if (report.workspacesRemoved > 0) {
    parts.push(
      `removed ${report.workspacesRemoved} empty agent ${report.workspacesRemoved === 1 ? 'folder' : 'folders'}`,
    );
  }
  const head =
    report.freedBytes > 0 ? `Freed ${formatBytes(report.freedBytes)}` : 'Nothing needed cleaning';
  let text = parts.length > 0 ? `${head}: ${parts.join(', ')}.` : `${head}.`;
  if (report.shadowsSkippedBusy > 0) {
    text += ` ${report.shadowsSkippedBusy} skipped because an agent is working there.`;
  }
  if (report.workspacesKept.length > 0) {
    const n = report.workspacesKept.length;
    text += ` Kept ${n} ${n === 1 ? 'folder that holds' : 'folders that hold'} files.`;
  }
  if (report.errors.length > 0) text += ` ${report.errors.join(' ')}`;
  return text;
}

export interface RemoveCopy {
  title: string;
  body: string;
  detail: string;
}

export function removeWorktreeCopy(input: {
  path: string;
  branch: string | null;
  bytes: number;
}): RemoveCopy {
  return {
    title: 'Remove this folder?',
    body: `This deletes the folder below and everything in it (${formatBytes(input.bytes)}). It is a copy of your project that an agent used and that agent no longer exists.`,
    detail:
      input.branch === null
        ? 'Your original project folder is not touched.'
        : `Your original project folder is not touched, and the branch ${input.branch} stays in your repository.`,
  };
}

export const DIRTY_WORKTREE_TITLE = 'This folder has changes that are not saved in git';
export const DIRTY_WORKTREE_TEXT =
  'Files in it were changed and never committed. Removing it now throws those changes away for good. They cannot be brought back.';
