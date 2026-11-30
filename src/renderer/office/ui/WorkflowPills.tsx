import type { CSSProperties } from 'react';
import { ArrowRight } from 'lucide-react';
import { isActiveRun, type WorkflowRunView } from '@shared/workflow';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useAgents } from '../../shared/useAgents';
import { useWorkflowRuns } from '../../shared/useWorkflows';
import { withLiveNames } from './liveNames';
import { openWorkflowPanel } from './workflowPanelState';
import { AutomationStrip } from './WorkflowAutomation';

export function pillText(run: WorkflowRunView): string {
  const current = run.currentStep ?? 0;
  const here = run.steps[current];
  const next = run.steps[current + 1];
  const route = [here?.agentName || here?.name, next?.agentName || next?.name]
    .filter(Boolean)
    .join(' → ');
  return `${route} · step ${current + 1}/${run.steps.length}`;
}

export function WorkflowPills() {
  const runs = useWorkflowRuns();
  const agents = useAgents();
  const active = runs.filter(isActiveRun).map((run) => withLiveNames(run, agents));
  return (
    <div className="wf-pills">
      <AutomationStrip compact />
      {active.map((run) => {
        const current = run.steps[run.currentStep ?? 0];
        const next = run.steps[(run.currentStep ?? 0) + 1];
        const color = agents.find((a) => a.config.id === current?.agentId)?.config.color;
        const failed =
          run.pause?.reason === 'step_failed' ||
          run.pause?.reason === 'gate' ||
          run.pause?.reason === 'budget';
        return (
          <button
            key={run.id}
            type="button"
            className="secondary compact wf-pill"
            data-status={run.status}
            data-attention={failed || undefined}
            style={color ? ({ '--accent': color } as CSSProperties) : undefined}
            onClick={() => openWorkflowPanel(run.id)}
            aria-label={`${run.workflowName}: ${pillText(run)}`}
            {...tip(`${run.workflowName}: open the queue`, { side: 'bottom' })}
          >
            <span className="dot" aria-hidden="true" />
            <span className="wf-pill-route">
              {current?.agentName || current?.name}
              {next && (
                <>
                  <Icon icon={ArrowRight} />
                  {next.agentName || next.name}
                </>
              )}
            </span>
            <span className="wf-pill-step">
              step {(run.currentStep ?? 0) + 1}/{run.steps.length}
            </span>
            {run.status === 'paused' && (
              <span className="wf-pill-state">{failed ? 'needs you' : 'paused'}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
