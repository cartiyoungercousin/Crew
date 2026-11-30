import { useEffect, useState } from 'react';
import type { AgentState } from '@shared/agent';
import { MAX_COMMIT_MESSAGE, MAX_SEND_BACK_NOTE, type ReviewItem } from '@shared/review';
import { tip } from '../../../shared/theme/TooltipHost';
import { errorMessage } from '../format';
import { ActionNote } from './ActionNote';
import { CreatePrButton } from './PullRequestDialog';
import {
  NOTHING_TO_UNDO_LINE,
  PREVIEW_NAMES,
  SAFETY_COPY_LINE,
  commitConfirmText,
  commitLabel,
  discardConfirmText,
  folderName,
  mergeButtonLabel,
  mergeConfirmText,
  mergeFailure,
  mergeSuccessText,
  moreNamesText,
  rewindSummary,
  sendBackCostLine,
  worktreeBranch,
  type RewindGroup,
} from './reviewText';

type Mode = 'idle' | 'commit' | 'sendBack' | 'discard' | 'merge';

type PreviewState =
  { kind: 'loading' } | { kind: 'ok'; groups: RewindGroup[] } | { kind: 'failed'; error: string };

interface Props {
  review: ReviewItem;
  agent: AgentState | null;
  agentName: string;
}

export function ReviewActions({ review, agent, agentName }: Props) {
  const [mode, setMode] = useState<Mode>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorLines, setErrorLines] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [commitChecked, setCommitChecked] = useState(false);
  const [message, setMessage] = useState(() => review.title.slice(0, MAX_COMMIT_MESSAGE));
  const [sendNote, setSendNote] = useState('');
  const [preview, setPreview] = useState<PreviewState>({ kind: 'loading' });

  const config = agent?.config ?? null;
  const hasWorktree = !!config?.worktreeOf;
  const branch = worktreeBranch(config);
  const base = config?.baseBranch ?? null;
  const pending = review.status === 'pending';
  const canMerge = review.status === 'accepted' && hasWorktree && !review.mergedSha;
  const commitMessage = message.trim();

  const go = (next: Mode) => {
    if (next === 'discard') setPreview({ kind: 'loading' });
    setError(null);
    setErrorLines([]);
    setMode(next);
  };

  // Escape cancels an open confirm step first (the panel then stays open).
  useEffect(() => {
    if (mode === 'idle' || busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setError(null);
      setErrorLines([]);
      setMode('idle');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, busy]);

  // What discarding would do, asked (read only) when the confirm opens
  useEffect(() => {
    if (mode !== 'discard') return;
    let cancelled = false;
    window.crew
      .previewRewind(review.agentId, review.turnId)
      .then((result) => {
        if (cancelled) return;
        setPreview(
          result.ok
            ? { kind: 'ok', groups: rewindSummary(result) }
            : { kind: 'failed', error: result.error },
        );
      })
      .catch((e: unknown) => {
        if (!cancelled) setPreview({ kind: 'failed', error: errorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [mode, review.agentId, review.turnId]);

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setErrorLines([]);
    setNotice(null);
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  /** Accept with no commit: one click, no confirm, nothing leaves the user's folder */
  const acceptPlain = () =>
    run(async () => {
      const result = await window.crew.acceptReview({ reviewId: review.id });
      if (result.ok) setNotice(result.note ?? null);
      else setError(result.error);
    });

  const confirmCommit = () =>
    run(async () => {
      const result = await window.crew.acceptReview({
        reviewId: review.id,
        commit: { message: commitMessage },
      });
      if (result.ok) setNotice(result.note ?? null);
      else setError(result.error);
      setMode('idle');
    });

  const confirmMerge = () =>
    run(async () => {
      const result = await window.crew.mergeWorktree(review.id);
      if (result.ok) {
        setNotice(mergeSuccessText(result.alreadyMerged, result.branch, result.into));
      } else {
        const failure = mergeFailure(result, { base });
        setError(failure.message);
        setErrorLines(failure.files);
      }
      setMode('idle');
    });

  // Send back: the cost line above the button says it starts one turn; a failure keeps the note.
  const confirmSendBack = () =>
    run(async () => {
      const result = await window.crew.sendBackReview(review.id, sendNote.trim());
      if (result.ok) setMode('idle');
      else setError(result.error);
    });

  const confirmDiscard = () =>
    run(async () => {
      const result = await window.crew.discardReview(review.id);
      if (!result.ok) setError(result.error);
      setMode('idle');
    });

  if (!pending && !canMerge && mode === 'idle' && !error && !notice) return null;

  return (
    <footer className="rv-foot">
      <div className="rv-foot-body">
        {notice && (
          <p className="rv-notice" aria-live="polite">
            {notice}
          </p>
        )}
        {error && <ActionNote text={error} lines={errorLines} />}

        {mode === 'idle' && pending && hasWorktree && (
          <div className="rv-commit">
            <label className="rv-check">
              <input
                type="checkbox"
                checked={commitChecked}
                onChange={(e) => setCommitChecked(e.target.checked)}
              />
              <span>{commitLabel(branch)}</span>
            </label>
            {commitChecked && (
              <textarea
                value={message}
                rows={2}
                maxLength={MAX_COMMIT_MESSAGE}
                onChange={(e) => setMessage(e.target.value)}
                aria-label="Commit message"
              />
            )}
          </div>
        )}

        {mode === 'commit' && (
          <div className="rv-confirm">
            <p className="rv-confirm-title">
              {commitConfirmText(review.files.length, folderName(config?.workspacePath))}
            </p>
            <blockquote className="rv-quote">{commitMessage}</blockquote>
            <NameList names={review.files} />
          </div>
        )}

        {mode === 'merge' && (
          <div className="rv-confirm">
            <p className="rv-confirm-title">
              {mergeConfirmText(branch, base, folderName(config?.worktreeOf))}
            </p>
          </div>
        )}

        {mode === 'sendBack' && (
          <div className="rv-confirm">
            <label className="field">
              <span className="field-label">Your note</span>
              <textarea
                value={sendNote}
                rows={3}
                maxLength={MAX_SEND_BACK_NOTE}
                autoFocus
                onChange={(e) => setSendNote(e.target.value)}
                placeholder={`What should ${agentName} change?`}
              />
            </label>
            <p className="rv-quiet">{sendBackCostLine(agentName)}</p>
          </div>
        )}

        {mode === 'discard' && (
          <div className="rv-confirm">
            <p className="rv-confirm-title">{discardConfirmText(agentName)}</p>
            <DiscardPreview preview={preview} />
          </div>
        )}
      </div>

      <div className="rv-actions">
        {mode === 'idle' && pending && (
          <>
            <button
              type="button"
              className="danger compact"
              onClick={() => go('discard')}
              disabled={busy}
            >
              Discard…
            </button>
            <span className="rv-spacer" />
            <span {...(agent ? {} : tip('The agent was removed'))}>
              <button
                type="button"
                className="secondary"
                onClick={() => go('sendBack')}
                disabled={busy || !agent}
              >
                Send back…
              </button>
            </span>
            <button
              type="button"
              onClick={() => (commitChecked ? go('commit') : void acceptPlain())}
              disabled={busy || (commitChecked && commitMessage === '')}
            >
              {busy ? 'Accepting…' : 'Accept'}
            </button>
          </>
        )}

        {mode === 'idle' && canMerge && (
          <>
            <span className="rv-spacer" />
            <CreatePrButton review={review} />
            <button type="button" className="secondary" onClick={() => go('merge')} disabled={busy}>
              {mergeButtonLabel(base)}
            </button>
          </>
        )}

        {mode === 'commit' && (
          <>
            <span className="rv-spacer" />
            <button type="button" className="secondary" onClick={() => go('idle')} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirmCommit()}
              disabled={busy || commitMessage === ''}
            >
              {busy ? 'Committing…' : 'Commit files'}
            </button>
          </>
        )}

        {mode === 'merge' && (
          <>
            <span className="rv-spacer" />
            <button type="button" className="secondary" onClick={() => go('idle')} disabled={busy}>
              Cancel
            </button>
            <button type="button" onClick={() => void confirmMerge()} disabled={busy}>
              {busy ? 'Merging…' : 'Merge'}
            </button>
          </>
        )}

        {mode === 'sendBack' && (
          <>
            <span className="rv-spacer" />
            <button type="button" className="secondary" onClick={() => go('idle')} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirmSendBack()}
              disabled={busy || sendNote.trim() === ''}
            >
              {busy ? 'Sending…' : 'Send back'}
            </button>
          </>
        )}

        {mode === 'discard' && (
          <>
            <span className="rv-spacer" />
            <button type="button" className="secondary" onClick={() => go('idle')} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              onClick={() => void confirmDiscard()}
              disabled={busy || preview.kind === 'loading' || preview.kind === 'failed'}
            >
              {busy ? 'Discarding…' : 'Discard changes'}
            </button>
          </>
        )}
      </div>
    </footer>
  );
}

function NameList({ names }: { names: readonly string[] }) {
  const shown = names.slice(0, PREVIEW_NAMES);
  const more = names.length - shown.length;
  return (
    <ul className="rv-names">
      {shown.map((name) => (
        <li key={name}>{name}</li>
      ))}
      {more > 0 && <li className="rv-names-more">{moreNamesText(more)}</li>}
    </ul>
  );
}

function DiscardPreview({ preview }: { preview: PreviewState }) {
  if (preview.kind === 'loading') {
    return (
      <p className="rv-quiet" aria-live="polite">
        Checking what would change…
      </p>
    );
  }
  if (preview.kind === 'failed') return <ActionNote text={preview.error} />;
  return (
    <div className="rv-preview">
      {preview.groups.length === 0 && <p className="rv-quiet">{NOTHING_TO_UNDO_LINE}</p>}
      {preview.groups.map((group) => (
        <div key={group.key} className="rv-preview-group">
          <p className="rv-preview-title">{group.title}</p>
          <NameList names={group.names} />
          {group.more > 0 && <p className="rv-quiet">{moreNamesText(group.more)}</p>}
        </div>
      ))}
      <p className="rv-quiet">{SAFETY_COPY_LINE}</p>
    </div>
  );
}
