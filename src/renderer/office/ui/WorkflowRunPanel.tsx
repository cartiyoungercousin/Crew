import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { isActiveRun, type WorkflowRunView, type WorkflowStepStatus } from '@shared/workflow';
import { budgetBar, formatDuration, timelineRows } from '@shared/workflowRunTimeline';
import { Icon } from '../../shared/theme/Icon';
import { useAgents } from '../../shared/useAgents';
import { AgentSticker } from './AgentSticker';
import { ErrorNote } from './ErrorNote';
import { withLiveNames } from './liveNames';
import { useNow } from './screens/useNow';
import { WorkflowGate } from './WorkflowGate';
import { WorkflowRunControls } from './WorkflowRunControls';
import { KIND_ICON } from './workflowKinds';

const STATUS_TEXT: Record<WorkflowStepStatus, string> = {
  waiting: 'Waiting',
  queued: 'Queued',
  running: 'Running',
  waiting_owner: 'Your turn',
  handing_off: 'Handing off',
  done: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
};

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function WorkflowRunPanel({ run: stored }: { run: WorkflowRunView }) {
  const agents = useAgents();
  const run = withLiveNames(stored, agents);
  const now = useNow(1000);
  const [open, setOpen] = useState<number | null>(null);
  const rows = timelineRows(run, now);
  const bar = budgetBar(run);
  const active = isActiveRun(run);

  return (
    <div className="wfr" data-status={run.status} data-testid="run-panel">
      <header className="wfr-head">
        <strong>{run.workflowName}</strong>
        <span className="wf-badge" data-status={run.status}>
          {run.status === 'paused' && run.pause?.reason === 'gate' ? 'waiting for you' : run.status}
        </span>
      </header>
      <div className="wfr-input muted small">
        {run.kind === 'armed' ? 'Started by a trigger' : `Input: ${run.input}`}
      </div>

      <div className="wfr-budget" aria-label="Turn budget">
        <div
          className="wfr-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={Math.max(bar.budget, bar.worst)}
          aria-valuenow={bar.used}
          data-low={bar.low || undefined}
        >
          <span className="wfr-bar-worst" style={{ width: `${bar.worstFraction * 100}%` }} />
          <span className="wfr-bar-used" style={{ width: `${bar.usedFraction * 100}%` }} />
        </div>
        <span className="small" data-testid="run-budget">
          {bar.used} of {bar.worst} turns (worst case)
          {run.kind === 'armed' ? `, budget ${bar.budget}` : ''}
        </span>
      </div>

      {run.pause && run.pause.reason !== 'gate' && (
        <div className="wf-pause" data-reason={run.pause.reason} role="status">
          {run.pause.message}
        </div>
      )}
      {run.error && <ErrorNote error={run.error} />}
      <WorkflowGate run={run} />
      {active && <WorkflowRunControls run={run} />}

      <ol className="wfr-timeline" aria-label="Step timeline">
        {rows.length === 0 && <li className="muted small">Nothing has started yet.</li>}
        {rows.map((row) => {
          const expanded = open === row.seq;
          const hasMore =
            row.reply !== null ||
            row.checkTail !== null ||
            row.files.length > 0 ||
            row.error !== null;
          return (
            <li
              key={row.seq}
              className="wfr-row"
              data-status={row.status}
              data-open={expanded || undefined}
            >
              <button
                type="button"
                className="wfr-row-head"
                aria-expanded={expanded}
                disabled={!hasMore}
                onClick={() => setOpen(expanded ? null : row.seq)}
              >
                <Icon icon={KIND_ICON[row.kind]} />
                <span className="wfr-name">
                  {row.name}
                  {row.lap > 1 && <span className="muted small"> lap {row.lap}</span>}
                </span>
                {row.agentId !== '' && <AgentSticker agentId={row.agentId} size={20} />}
                <span className="wf-chip-status" data-status={row.status}>
                  {STATUS_TEXT[row.status]}
                </span>
                {hasMore && <Icon icon={ChevronRight} className="wfb-chevron" />}
              </button>
              <div className="wfr-meta muted small">
                {row.startedAt !== null && <span>{clock(row.startedAt)}</span>}
                {row.durationMs !== null && <span>{formatDuration(row.durationMs)}</span>}
                <span>{row.turns === 1 ? '1 turn' : `${row.turns} turns`}</span>
                {row.facts.map((fact) => (
                  <span key={fact}>{fact}</span>
                ))}
              </div>
              {expanded && (
                <div className="wfr-outputs">
                  {row.error && (
                    <ErrorNote error={row.error.charAt(0).toUpperCase() + row.error.slice(1)} />
                  )}
                  {row.checkTail !== null && (
                    <>
                      <span className="wfe-label">Check output (the last lines)</span>
                      <pre>{row.checkTail}</pre>
                    </>
                  )}
                  {row.files.length > 0 && (
                    <>
                      <span className="wfe-label">Files changed</span>
                      <ul className="wf-fact-files">
                        {row.files.map((f) => (
                          <li key={f}>
                            <code>{f}</code>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {row.reply !== null && (
                    <>
                      <span className="wfe-label">
                        Reply (shown as text, never used to decide anything)
                      </span>
                      <pre>{row.reply}</pre>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
