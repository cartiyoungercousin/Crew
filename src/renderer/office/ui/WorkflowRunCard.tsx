import { LayoutDashboard } from 'lucide-react';
import {
  isActiveRun,
  type WorkflowRunStatus,
  type WorkflowRunView,
  type WorkflowStepStatus,
} from '@shared/workflow';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useAgents } from '../../shared/useAgents';
import { ErrorNote } from './ErrorNote';
import { withLiveNames } from './liveNames';
import { WorkflowGate } from './WorkflowGate';
import { WorkflowRunControls } from './WorkflowRunControls';
import { openBoard } from './workflowBoardState';

const STEP_TEXT: Record<WorkflowStepStatus, string> = {
  waiting: 'waiting',
  queued: 'queued',
  running: 'running',
  waiting_owner: 'waiting for you',
  handing_off: 'handing off',
  done: 'done',
  failed: 'failed',
  skipped: 'skipped',
};

const RUN_TEXT: Record<WorkflowRunStatus, string> = {
  running: 'running',
  paused: 'paused',
  done: 'done',
  stopped: 'stopped',
};

interface Props {
  run: WorkflowRunView;
  highlighted?: boolean;
}

export function WorkflowRunCard({ run: storedRun, highlighted = false }: Props) {
  const agents = useAgents();
  // The names on the steps are the ones from when the run started: show the agents' current names.
  const run = withLiveNames(storedRun, agents);
  const colorOf = (agentId: string) =>
    agents.find((a) => a.config.id === agentId)?.config.color ?? 'var(--muted)';

  return (
    <section
      className="wf-run"
      data-status={run.status}
      data-highlighted={highlighted || undefined}
      aria-label={`${run.workflowName} run`}
    >
      <header className="wf-run-head">
        <strong className="wf-run-title">{run.workflowName}</strong>
        <span className="wf-badge" data-status={run.status}>
          {RUN_TEXT[run.status]}
        </span>
        <button
          type="button"
          className="ghost compact icon-button"
          aria-label="Watch this run on the whiteboard"
          onClick={() => openBoard({ view: { kind: 'workflow' }, runId: run.id })}
          {...tip('Watch on the whiteboard')}
        >
          <Icon icon={LayoutDashboard} />
        </button>
      </header>
      <div className="wf-run-input muted small" {...tip(run.input)}>
        {run.kind === 'armed' ? 'Started by a trigger' : 'Input'}: {run.input}
      </div>
      <div className="wf-budget muted small" data-testid="run-budget">
        Turns {run.turnsUsed} of {run.worstCaseTurns} (worst case)
        {run.kind === 'armed' ? ` · budget ${run.turnBudget}` : ''}
      </div>

      {run.pause && (
        <div className="wf-pause" data-reason={run.pause.reason} role="status">
          {run.pause.message}
        </div>
      )}
      {run.error && <ErrorNote error={run.error} />}
      <WorkflowGate run={run} />

      <ol className="wf-queue">
        {run.steps.map((step) => (
          <li
            key={step.position}
            className="wf-queue-step"
            data-status={step.status}
            data-current={run.currentStep === step.position || undefined}
          >
            <div className="wf-queue-head">
              <span className="wf-step-num">{step.position + 1}</span>
              {step.agentId !== '' && (
                <span
                  className="dot"
                  style={{ background: colorOf(step.agentId) }}
                  aria-hidden="true"
                />
              )}
              <strong style={{ paddingLeft: `calc(var(--sp-3) * ${step.depth})` }}>
                {step.agentName !== '' ? step.agentName : `${step.kind}: ${step.name}`}
              </strong>
              <span className="wf-chip-status" data-status={step.status}>
                {STEP_TEXT[step.status]}
              </span>
            </div>
            {(step.kind === 'agent' || step.kind === 'fanout') && (
              <div className="wf-instruction" data-final={step.instructionFinal || undefined}>
                <span className="muted small">{step.instructionFinal ? 'Sent' : 'Will send'}</span>
                <pre>{step.instruction}</pre>
              </div>
            )}
            {step.check && (
              <div className="wf-result">
                <span className="muted small">
                  Check {step.check.passed ? 'passed' : 'failed'} (exit code {step.check.exitCode})
                </span>
                <pre>{step.check.tail}</pre>
              </div>
            )}
            {step.resultExcerpt !== '' && (
              <div className="wf-result">
                <span className="muted small">Reply</span>
                <pre>{step.resultExcerpt}</pre>
              </div>
            )}
            {step.error && (
              <ErrorNote error={step.error.charAt(0).toUpperCase() + step.error.slice(1)} />
            )}
          </li>
        ))}
      </ol>

      {isActiveRun(run) && <WorkflowRunControls run={run} />}
    </section>
  );
}
