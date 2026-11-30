import type { RewindPreview } from '@shared/git';
import type { MergeFailureCode, ReviewItem } from '@shared/review';
import { agoText } from '@shared/timeline';
import { sliceWhole } from '../../../shared/copy';

export const REMOVED_AGENT_NAME = 'Removed agent';
export const EARLIER_LIMIT = 20;
/** How many file names a rewind preview group lists before "and N more" */
export const PREVIEW_NAMES = 8;

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

export const filesText = (n: number): string => `${n} ${plural(n, 'file', 'files')}`;

export function reviewMeta(review: Pick<ReviewItem, 'files' | 'createdAt'>, now: number): string {
  return `${filesText(review.files.length)}, ${agoText(review.createdAt, now)}`;
}

export const shortSha = (sha: string): string => sha.slice(0, 7);

export function folderName(path: string | undefined | null): string | null {
  if (!path) return null;
  const parts = path.split(/[\\/]+/).filter((p) => p !== '');
  return parts.length > 0 ? parts[parts.length - 1]! : null;
}

export function worktreeBranch(
  agent: { workspacePath: string; worktreeOf?: string } | null,
): string | null {
  if (!agent?.worktreeOf) return null;
  const folder = folderName(agent.workspacePath);
  return folder ? `crew/${folder}` : null;
}

export interface ReviewGroups {
  pending: ReviewItem[];
  /** Accepted, sent back or discarded, newest first (at most EARLIER_LIMIT) */
  earlier: ReviewItem[];
}

export function groupReviews(reviews: readonly ReviewItem[]): ReviewGroups {
  const pending = reviews
    .filter((r) => r.status === 'pending')
    .sort((a, b) => b.createdAt - a.createdAt);
  const earlier = reviews
    .filter((r) => r.status !== 'pending')
    .sort((a, b) => (b.resolvedAt ?? b.createdAt) - (a.resolvedAt ?? a.createdAt))
    .slice(0, EARLIER_LIMIT);
  return { pending, earlier };
}

export function resolvedLabel(status: ReviewItem['status']): string {
  if (status === 'accepted') return 'Accepted';
  if (status === 'sent_back') return 'Sent back';
  if (status === 'discarded') return 'Discarded';
  return 'Waiting';
}

export function outcomeLine(review: ReviewItem, now: number): string {
  const when = agoText(review.resolvedAt ?? review.createdAt, now);
  const parts = [`${resolvedLabel(review.status)} ${when}`];
  if (review.status === 'accepted') {
    if (review.commitSha) parts.push(`committed ${shortSha(review.commitSha)}`);
    if (review.mergedSha) parts.push(`merged ${shortSha(review.mergedSha)}`);
  }
  return parts.join(', ');
}

export function commitLabel(branch: string | null): string {
  return branch ? `Commit these files in ${branch}` : 'Commit these files';
}

export function commitConfirmText(fileCount: number, folder: string | null): string {
  const where = folder ? ` in ${folder}` : '';
  return `Commit ${filesText(fileCount)}${where} with this message?`;
}

export function mergeButtonLabel(base: string | null): string {
  return base ? `Merge into ${base}` : 'Merge';
}

export function mergeConfirmText(
  branch: string | null,
  base: string | null,
  repoFolder: string | null,
): string {
  const what = branch ? `branch ${branch}` : 'this branch';
  const into = base ?? 'the base branch';
  const where = repoFolder ? ` in ${repoFolder}` : '';
  return `Merge ${what} into ${into}${where}? Nothing is pushed.`;
}

export interface MergeFailureModel {
  message: string;
  /** Only for a conflict: the files git could not merge */
  files: string[];
}

export function mergeFailure(
  failure: { code: MergeFailureCode; error: string; files?: string[] },
  context: { base?: string | null } = {},
): MergeFailureModel {
  const base = context.base ?? null;
  const files = failure.files ?? [];
  const message = ((): string => {
    switch (failure.code) {
      case 'needs-confirm':
        return 'The merge was not confirmed, so nothing was merged.';
      case 'unknown':
        return 'This review is no longer there, so nothing was merged.';
      case 'not-accepted':
        return 'Accept these changes first, then merge them.';
      case 'no-worktree':
        return 'This agent does not work in its own copy of the project, so there is nothing to merge.';
      case 'dirty-main':
        return 'Your project folder has changes that are not committed. Commit or set them aside first, then try again. Nothing was merged.';
      case 'dirty-worktree':
        return 'The agent\u2019s copy has changes that are not committed, and a merge would leave them out. Commit them first, then merge.';
      case 'wrong-branch':
        return base
          ? `Your project is not on ${base}, the branch this work started from. Switch it back yourself (Crew never switches branches), then try again.`
          : 'Your project is not on the branch this work started from. Switch it back yourself (Crew never switches branches), then try again.';
      case 'busy':
        return 'The agent is working right now. Try again when it is done.';
      case 'conflict':
        return 'Some changes could not be combined. Nothing was merged and your project is exactly as it was.';
      case 'failed':
        return failure.error.trim() !== ''
          ? `The merge did not work: ${trimSentence(failure.error)}. Nothing was merged.`
          : 'The merge did not work. Nothing was merged.';
    }
  })();
  return { message, files: failure.code === 'conflict' ? files : [] };
}

function trimSentence(text: string): string {
  const clean = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.\s]+$/, '');
  return clean.length > 200 ? `${sliceWhole(clean, 199).trimEnd()}\u2026` : clean;
}

export function mergeSuccessText(alreadyMerged: boolean, branch: string, into: string): string {
  return alreadyMerged ? 'Already merged.' : `Merged ${branch} into ${into}. Nothing was pushed.`;
}

export function sendBackCostLine(agentName: string): string {
  return `This starts 1 turn for ${agentName}.`;
}

export interface RewindGroup {
  key: 'changed' | 'added' | 'removed';
  // "2 files get their old content back"
  title: string;
  count: number;
  names: string[];
  // How many names are left out of `names`.
  more: number;
}

export function rewindSummary(preview: RewindPreview): RewindGroup[] {
  const make = (
    key: RewindGroup['key'],
    list: readonly string[],
    title: (n: number) => string,
  ): RewindGroup | null =>
    list.length === 0
      ? null
      : {
          key,
          title: title(list.length),
          count: list.length,
          names: list.slice(0, PREVIEW_NAMES),
          more: Math.max(0, list.length - PREVIEW_NAMES),
        };
  return [
    make(
      'changed',
      preview.changed,
      (n) => `${filesText(n)} ${plural(n, 'gets', 'get')} the old content back`,
    ),
    make('added', preview.added, (n) => `${filesText(n)} ${plural(n, 'gets', 'get')} deleted`),
    make('removed', preview.removed, (n) => `${filesText(n)} ${plural(n, 'gets', 'get')} restored`),
  ].filter((g): g is RewindGroup => g !== null);
}

export const SAFETY_COPY_LINE = 'A safety copy is saved first.';
export const NOTHING_TO_UNDO_LINE = 'Nothing would change: the folder already matches.';

export function discardConfirmText(agentName: string): string {
  return `Discard ${agentName}\u2019s changes from this turn?`;
}

export function moreNamesText(more: number): string {
  return `and ${more} more`;
}
