import { useEffect, useState } from 'react';
import {
  GH_INSTALL_URL,
  MAX_PR_BODY,
  MAX_PR_TITLE,
  PR_BODY_FILE_LABEL,
  buildPrCommands,
  formatCommand,
  type CreatePrResult,
  type PrPreviewResult,
} from '@shared/github';
import type { ReviewItem } from '@shared/review';
import { tip } from '../../../shared/theme/TooltipHost';
import { useGithub } from '../../../shared/githubStore';
import { errorMessage } from '../format';
import { Modal } from '../Modal';
import { Presence } from '../Presence';
import { ActionNote } from './ActionNote';
import './github.css';

type Preview =
  | { kind: 'loading' }
  | { kind: 'failed'; text: string; code: string }
  | { kind: 'ready'; plan: Extract<PrPreviewResult, { ok: true }> };

export function CreatePrButton({ review }: { review: ReviewItem }) {
  const github = useGithub();
  const [open, setOpen] = useState(false);
  const ready = github.gh.state === 'ready';
  const why =
    github.gh.state === 'signed-out'
      ? 'gh is not signed in. Run gh auth login in a terminal.'
      : 'Needs the GitHub CLI (gh)';
  return (
    <>
      <span {...(ready ? {} : tip(why))}>
        <button
          type="button"
          className="secondary"
          data-testid="create-pr"
          disabled={!ready}
          onClick={() => setOpen(true)}
        >
          Create pull request…
        </button>
      </span>
      <Presence show={open} panel>
        {open && (
          <PullRequestDialog key={review.id} review={review} onClose={() => setOpen(false)} />
        )}
      </Presence>
    </>
  );
}

function PullRequestDialog({ review, onClose }: { review: ReviewItem; onClose: () => void }) {
  const [preview, setPreview] = useState<Preview>({ kind: 'loading' });
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<Extract<CreatePrResult, { ok: false }> | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [madeNoUrl, setMadeNoUrl] = useState(false);

  // What the dialog starts from (read only): the target, the title and description from the review
  useEffect(() => {
    let cancelled = false;
    window.crew
      .previewPullRequest(review.id)
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setTitle(result.title);
          setBody(result.body);
          setPreview({ kind: 'ready', plan: result });
        } else {
          setPreview({ kind: 'failed', text: result.error, code: result.code });
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setPreview({ kind: 'failed', text: errorMessage(e), code: 'unknown' });
      });
    return () => {
      cancelled = true;
    };
  }, [review.id]);

  const plan = preview.kind === 'ready' ? preview.plan : null;
  const cleanTitle = title.replace(/\s+/g, ' ').trim();
  const commands = plan
    ? buildPrCommands({
        repo: plan.repo,
        base: plan.base,
        branch: plan.branch,
        title: cleanTitle,
        bodyFile: PR_BODY_FILE_LABEL,
      })
    : null;
  const finished = made !== null || madeNoUrl;
  const canConfirm = plan !== null && plan.existingUrl === null && cleanTitle !== '' && !finished;

  const confirmCreate = async () => {
    if (busy || !canConfirm) return;
    setBusy(true);
    setError(null);
    setFailure(null);
    try {
      const result = await window.crew.createPullRequest({ reviewId: review.id, title, body });
      if (result.ok) {
        if (result.url) setMade(result.url);
        else setMadeNoUrl(true);
      } else {
        setFailure(result);
        setError(result.error);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const openUrl = (url: string) => void window.crew.openGithubPage(url);

  return (
    <Modal
      title="Create pull request"
      onClose={onClose}
      busy={busy}
      wide
      footer={
        finished || plan?.existingUrl ? (
          <button type="button" className="secondary" onClick={onClose}>
            Close
          </button>
        ) : (
          <>
            <button type="button" className="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              data-testid="pr-confirm"
              onClick={() => void confirmCreate()}
              disabled={busy || !canConfirm}
            >
              {busy ? 'Creating…' : 'Create pull request'}
            </button>
          </>
        )
      }
    >
      {preview.kind === 'loading' && (
        <p className="rv-quiet" aria-live="polite">
          Checking the branch…
        </p>
      )}

      {preview.kind === 'failed' && (
        <>
          <ActionNote text={preview.text} />
          {preview.code === 'gh-missing' && (
            <p className="rv-quiet">
              Get it at{' '}
              <button
                type="button"
                className="gh-link"
                onClick={() => openUrl(GH_INSTALL_URL)}
                {...tip('Open the GitHub CLI download page')}
              >
                cli.github.com
              </button>
              .
            </p>
          )}
        </>
      )}

      {plan && commands && (
        <div className="pr-form" data-testid="pr-dialog">
          <p className="pr-target">
            {plan.agentName}&rsquo;s branch {plan.branch} into {plan.base} in {plan.repo}
          </p>

          {plan.existingUrl && (
            <div className="pr-done">
              <p className="rv-notice">A pull request was already made from this review.</p>
              <p className="pr-url">{plan.existingUrl}</p>
              <div>
                <button
                  type="button"
                  className="secondary compact"
                  onClick={() => openUrl(plan.existingUrl!)}
                >
                  Open on GitHub
                </button>
              </div>
            </div>
          )}

          {!plan.existingUrl && !finished && (
            <>
              <label className="field">
                <span className="field-label">Title</span>
                <input
                  type="text"
                  value={title}
                  maxLength={MAX_PR_TITLE}
                  onChange={(e) => setTitle(e.target.value)}
                  data-testid="pr-title"
                />
              </label>
              <label className="field">
                <span className="field-label">Description</span>
                <textarea
                  value={body}
                  rows={7}
                  maxLength={MAX_PR_BODY}
                  onChange={(e) => setBody(e.target.value)}
                  data-testid="pr-body"
                />
              </label>
              <div className="pr-form">
                <span className="field-label">These commands run when you confirm</span>
                <pre className="pr-commands" data-testid="pr-commands">
                  {commands.map((c) => formatCommand(c)).join('\n')}
                </pre>
                <p className="rv-quiet">
                  Nothing runs before that. Crew pushes only this branch to origin, never with
                  force.
                </p>
              </div>
            </>
          )}

          {error && <ActionNote text={error} />}
          {failure?.stderrTail && (
            <pre className="pr-stderr" data-testid="pr-stderr">
              {failure.stderrTail}
            </pre>
          )}

          {finished && (
            <div className="pr-done" data-testid="pr-success">
              <p className="rv-notice" aria-live="polite">
                Pull request created.
              </p>
              {made && (
                <>
                  <p className="pr-url">{made}</p>
                  <div>
                    <button
                      type="button"
                      className="secondary compact"
                      onClick={() => openUrl(made)}
                    >
                      Open on GitHub
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
