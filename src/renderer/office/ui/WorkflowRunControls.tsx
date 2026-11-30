import { useState } from 'react';
import { isActiveRun, type WorkflowRunView } from '@shared/workflow';
import { tip } from '../../shared/theme/TooltipHost';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';

export function WorkflowRunControls({ run }: { run: WorkflowRunView }) {
  const [error, setError] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopCurrent, setStopCurrent] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!isActiveRun(run)) return null;

  const act = async (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setBusy(true);
    setError(null);
    try {
      const result = await fn();
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const paused = run.status === 'paused';
  const ownerPause = paused && (run.pause?.reason === 'owner' || run.pause?.reason === 'guard');
  const failedStep = run.steps.find((s) => s.status === 'failed');

  return (
    <div className="wf-run-controls">
      {!confirmStop && (
        <div className="wf-run-actions">
          {run.status === 'running' && (
            <button
              type="button"
              className="secondary compact"
              disabled={busy}
              onClick={() => void act(() => window.crew.pauseWorkflowRun(run.id))}
              {...tip('The current step finishes; the next one waits until you resume.')}
            >
              Pause
            </button>
          )}
          {ownerPause && (
            <button
              type="button"
              className="compact"
              disabled={busy}
              onClick={() => void act(() => window.crew.resumeWorkflowRun(run.id))}
            >
              Resume
            </button>
          )}
          {run.canRetry && (
            <button
              type="button"
              className="compact"
              disabled={busy}
              onClick={() => void act(() => window.crew.retryWorkflowStep(run.id))}
              {...tip('Run the failed step again (one new agent turn for an agent step).')}
            >
              Retry step
            </button>
          )}
          {run.canRetry && failedStep?.kind === 'agent' && (
            <button
              type="button"
              className="secondary compact"
              disabled={busy}
              onClick={() => setEditing(failedStep.instruction)}
            >
              Edit instruction and retry
            </button>
          )}
          {run.canRetry && (
            <button
              type="button"
              className="secondary compact"
              disabled={busy}
              onClick={() => void act(() => window.crew.skipWorkflowStep(run.id))}
              {...tip('Skip this step and carry on with the next one.')}
            >
              Skip step
            </button>
          )}
          <button
            type="button"
            className="danger compact"
            disabled={busy}
            onClick={() => setConfirmStop(true)}
          >
            Stop
          </button>
        </div>
      )}

      {editing !== null && (
        <div className="confirm-box" role="alertdialog" aria-label="Edit the instruction">
          <strong>Edit the instruction for this retry</strong>
          <textarea
            rows={4}
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
            aria-label="Instruction"
          />
          <div className="confirm-actions">
            <button
              type="button"
              className="compact"
              disabled={busy || editing.trim() === ''}
              onClick={() => {
                const text = editing;
                setEditing(null);
                void act(() => window.crew.editRetryWorkflowStep(run.id, text));
              }}
            >
              Retry with this (one turn)
            </button>
            <button type="button" className="secondary compact" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {confirmStop && (
        <div className="confirm-box" role="alertdialog" aria-label="Stop workflow run">
          <strong>Stop this run?</strong>
          <p>Steps that haven’t started are skipped, and nothing else runs.</p>
          <label className="wf-check">
            <input
              type="checkbox"
              checked={stopCurrent}
              onChange={(e) => setStopCurrent(e.target.checked)}
            />
            Also stop the agent turn that is running now
          </label>
          <div className="confirm-actions">
            <button
              type="button"
              className="danger compact"
              disabled={busy}
              onClick={() => {
                setConfirmStop(false);
                void act(() => window.crew.stopWorkflowRun(run.id, stopCurrent));
              }}
            >
              Stop run
            </button>
            <button
              type="button"
              className="secondary compact"
              onClick={() => setConfirmStop(false)}
            >
              Keep running
            </button>
          </div>
        </div>
      )}
      {error && <ErrorNote error={error} />}
    </div>
  );
}
