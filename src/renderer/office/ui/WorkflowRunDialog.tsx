import { useState } from 'react';
import {
  MAX_WORKFLOW_INPUT,
  flattenSteps,
  type Workflow,
  type WorkflowRunView,
} from '@shared/workflow';
import type { DryRunPreview } from '@shared/workflowPreview';
import { useOwnAgents } from '../../shared/useAgents';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { DryRunView } from './WorkflowAutomation';

export function WorkflowRunDialog({
  workflow,
  onBack,
  onStarted,
}: {
  workflow: Workflow;
  onBack: () => void;
  onStarted: (run: WorkflowRunView) => void;
}) {
  const agents = useOwnAgents();
  const [input, setInput] = useState('');
  const [preview, setPreview] = useState<DryRunPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showPreview = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.previewWorkflow(workflow.id, input);
      if (result.ok) setPreview(result.preview);
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.startWorkflow(workflow.id, input);
      if (result.ok) onStarted(result.run);
      else {
        setError(result.error);
        setPreview(null);
      }
    } catch (e) {
      setError(errorMessage(e));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const firstAgent = flattenSteps(workflow.steps).find((f) => f.step.kind === 'agent');
  const firstId =
    firstAgent?.step.kind === 'agent' && firstAgent.step.agent.mode === 'fixed'
      ? firstAgent.step.agent.agentId
      : '';
  const first = agents.find((a) => a.config.id === firstId);
  const turns = preview?.worstCaseTurns ?? 0;

  return (
    <div className="wf-run-dialog">
      <label className="wf-field">
        <span className="muted small">
          Input: what {first?.config.name ?? 'the first agent'} starts with (the{' '}
          <code>{'{input}'}</code> variable)
        </span>
        <textarea
          value={input}
          rows={5}
          autoFocus
          maxLength={MAX_WORKFLOW_INPUT}
          disabled={preview !== null}
          onChange={(e) => setInput(e.target.value)}
          placeholder="For example: the benefits of keeping a cat"
          aria-label="Workflow input"
        />
      </label>

      {preview === null ? (
        <div className="wf-actions">
          <button type="button" className="secondary" onClick={onBack}>
            Back
          </button>
          <button
            type="button"
            disabled={input.trim() === '' || busy}
            onClick={() => void showPreview()}
          >
            Preview…
          </button>
        </div>
      ) : (
        <div className="confirm-box" role="alertdialog" aria-label="Start workflow">
          <DryRunView preview={preview} />
          <strong data-testid="workflow-confirm-text">{preview.confirmText}</strong>
          <p className="muted small">
            Steps start one after another, you decide at every gate, and you can pause or stop at
            any time. Nothing runs until you confirm.
          </p>
          {preview.blocker && <ErrorNote error={preview.blocker} />}
          <div className="confirm-actions">
            <button
              type="button"
              className="compact"
              disabled={busy || !preview.canStart}
              onClick={() => void start()}
            >
              {busy ? 'Starting…' : `Start (up to ${turns} ${turns === 1 ? 'turn' : 'turns'})`}
            </button>
            <button
              type="button"
              className="secondary compact"
              disabled={busy}
              onClick={() => setPreview(null)}
            >
              Back
            </button>
          </div>
        </div>
      )}
      {error && <ErrorNote error={error} />}
    </div>
  );
}
