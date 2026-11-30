import { LayoutTemplate, Plus } from 'lucide-react';
import {
  flattenSteps,
  isActiveRun,
  worstCaseTurns,
  type Workflow,
  type WorkflowRunView,
} from '@shared/workflow';
import { alarmFor, endingOf } from '@shared/workflowAlarm';
import { routePreview, stepAgentIds } from '@shared/workflowEditorModel';
import { triggerSentence } from '@shared/workflowTriggerOptions';
import { Icon } from '../../shared/theme/Icon';
import { useOwnAgents } from '../../shared/useAgents';
import { useAutomation, useWorkflowRuns, useWorkflows } from '../../shared/useWorkflows';
import { AgentSticker } from './AgentSticker';
import { AlarmClock } from './AlarmClock';
import { tiltFor } from './WorkflowBoardCards';
import { KIND_ICON } from './workflowKinds';
import { showBoardView, watchRun } from './workflowBoardState';
import { openSession } from './workflowSession';
import { useWorkflowEffects } from './workflowEffects';

export function openWorkflowOnBoard(
  workflow: Workflow | null,
  runs: readonly WorkflowRunView[],
): void {
  openSession(workflow, { fresh: true });
  showBoardView({ kind: 'workflow' });
  const active = workflow
    ? runs.find((r) => r.workflowId === workflow.id && isActiveRun(r))
    : undefined;
  if (active) watchRun(active.id);
}

export function WorkflowBoardOverview() {
  const workflows = useWorkflows();
  const runs = useWorkflowRuns();
  const automation = useAutomation();
  const agents = useOwnAgents();
  const fx = useWorkflowEffects();
  const nameOf = (id: string) => agents.find((a) => a.config.id === id)?.config.name ?? null;

  return (
    <div className="wfo" data-testid="board-overview">
      <ul className="wfo-grid">
        {workflows.map((w) => {
          const alarm = alarmFor(w.id, automation);
          const active = runs.find((r) => r.workflowId === w.id && isActiveRun(r));
          const last = [...runs].reverse().find((r) => r.workflowId === w.id && !isActiveRun(r));
          const ending = last ? endingOf(last) : null;
          const stops = routePreview(w.steps);
          const faces = [
            ...new Set(flattenSteps(w.steps).flatMap((f) => stepAgentIds(f.step))),
          ].slice(0, 4);
          const turns = worstCaseTurns(w.steps);
          return (
            <li key={w.id}>
              <button
                type="button"
                className="wfo-card"
                data-armed={alarm.state !== 'none' || undefined}
                data-running={active ? true : undefined}
                style={{ ['--tilt' as string]: `${tiltFor(w.id)}deg` }}
                onClick={() => openWorkflowOnBoard(w, runs)}
                aria-label={`Open ${w.name}`}
              >
                <span className="wfb-pin" aria-hidden="true" />
                <span className="wfo-name">{w.name}</span>
                <span className="wfo-trigger">{triggerSentence(w.trigger)}</span>
                <span className="wfo-route" aria-hidden="true">
                  {stops.slice(0, 9).map((s, i) => (
                    <span key={`${s.stepId}-${i}`} className="wfo-stop" data-kind={s.kind}>
                      <Icon icon={KIND_ICON[s.kind]} />
                    </span>
                  ))}
                  {stops.length > 9 && <span className="wfb-more">+{stops.length - 9}</span>}
                </span>
                <span className="wfo-foot">
                  <span className="wfo-faces">
                    {faces.map((id) => (
                      <AgentSticker
                        key={id}
                        agentId={id}
                        size={26}
                        title={nameOf(id) ?? undefined}
                      />
                    ))}
                  </span>
                  <span className="muted small">
                    {turns === 0 ? 'no turns' : `up to ${turns} ${turns === 1 ? 'turn' : 'turns'}`}
                  </span>
                  {active && <span className="wfo-live">Running</span>}
                  {!active && ending && (
                    <span className="wfo-last" data-ending={ending}>
                      {ending === 'done' ? 'Done' : 'Stopped'}
                    </span>
                  )}
                </span>
                {alarm.state !== 'none' && (
                  <span className="wfb-clip">
                    <AlarmClock alarm={alarm} size={44} ringing={fx.ringing.has(w.id)} />
                  </span>
                )}
              </button>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            className="wfo-card wfo-new"
            disabled={agents.length === 0}
            onClick={() => openWorkflowOnBoard(null, runs)}
          >
            <Icon icon={Plus} size="lg" />
            <span className="wfo-name">New workflow</span>
            <span className="muted small">
              {agents.length === 0 ? 'Hire an agent first' : 'Start with a blank board'}
            </span>
          </button>
        </li>
        <li>
          <button
            type="button"
            className="wfo-card wfo-new"
            onClick={() => showBoardView({ kind: 'gallery' })}
          >
            <Icon icon={LayoutTemplate} size="lg" />
            <span className="wfo-name">Templates</span>
            <span className="muted small">Fifteen ready-made workflows</span>
          </button>
        </li>
      </ul>
      {workflows.length === 0 && (
        <p className="wfo-empty">
          Nothing is pinned yet. Start a blank board, or pick a template to get going.
        </p>
      )}
    </div>
  );
}
