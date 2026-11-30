import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Copy, LayoutDashboard, Trash2, X } from 'lucide-react';
import {
  MAX_WORKFLOW_NAME,
  flattenSteps,
  hasErrors,
  isActiveRun,
  needsUnavailableFeature,
  validateWorkflow,
  type Workflow,
} from '@shared/workflow';
import { alarmFor } from '@shared/workflowAlarm';
import { triggerSentence } from '@shared/workflowTriggerOptions';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useOwnAgents } from '../../shared/useAgents';
import { useAutomation, useWorkflowRuns, useWorkflows } from '../../shared/useWorkflows';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { Presence } from './Presence';
import { Tip } from './Tip';
import { AlarmClock } from './AlarmClock';
import { ArmSheetView, AutomationStrip, HistoryList } from './WorkflowAutomation';
import { WorkflowGallery } from './WorkflowGallery';
import { WorkflowOutlineEditor } from './WorkflowOutlineEditor';
import { WorkflowRunCard } from './WorkflowRunCard';
import { WorkflowRunDialog } from './WorkflowRunDialog';
import { ExpandControl } from './panelChrome/ExpandControl';
import { usePanelSize } from './panelChrome/useExpandable';
import { openBoard, replayRun } from './workflowBoardState';
import { closeWorkflowPanel, useWorkflowPanel } from './workflowPanelState';
import { closeSession, getSession, openSession, sessionDirty } from './workflowSession';
import { useWorkflowEffects } from './workflowEffects';
import { BackLink } from './nav/BackLink';

type View =
  | { kind: 'list' }
  | { kind: 'edit' }
  | { kind: 'run'; workflow: Workflow }
  | { kind: 'arm'; workflow: Workflow }
  | { kind: 'templates' }
  | { kind: 'history' };

export function WorkflowPanel() {
  const panel = useWorkflowPanel();
  return (
    <Presence show={panel.open} exit="--dur-base" panel>
      {panel.open && <PanelBody key={panel.openCount} runId={panel.runId} />}
    </Presence>
  );
}

function PanelBody({ runId }: { runId: string | null }) {
  const agents = useOwnAgents();
  const workflows = useWorkflows();
  const runs = useWorkflowRuns();
  const automation = useAutomation();
  // An open draft (from the whiteboard Outline toggle) opens straight into the editor.
  const [view, setView] = useState<View>(() =>
    getSession().open ? { kind: 'edit' } : { kind: 'list' },
  );
  const fx = useWorkflowEffects();
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const highlightRef = useRef<HTMLElement | null>(null);
  const setHighlight = (el: HTMLElement | null) => {
    highlightRef.current = el;
  };

  // Closing the drawer forgets a clean draft; a changed one stays for when the editor opens again
  const closePanel = () => {
    if (!sessionDirty()) closeSession();
    closeWorkflowPanel();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && view.kind === 'list' && !renaming) closePanel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view.kind, renaming]);

  useEffect(() => {
    highlightRef.current?.scrollIntoView({ block: 'nearest' });
  }, [runId]);

  const agentIds = useMemo(() => agents.map((a) => a.config.id), [agents]);
  const nameOf = (agentId: string) =>
    agents.find((a) => a.config.id === agentId)?.config.name ?? null;

  const activeRuns = runs.filter(isActiveRun);
  const finishedRuns = runs
    .filter((r) => !isActiveRun(r))
    .slice(-3)
    .reverse();
  const runningIds = new Set(activeRuns.map((r) => r.workflowId));

  const act = async (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setError(null);
    try {
      const result = await fn();
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  // the shared expand control (Esc restores the size before it closes the drawer)
  const { size, setSize } = usePanelSize('workflows');

  return (
    <aside
      className="wf-panel"
      aria-label="Workflows"
      data-wide={view.kind === 'edit' || view.kind === 'templates' || undefined}
      data-size={size}
    >
      <header className="wf-panel-head">
        <BackLink panel />
        <strong className="wf-panel-title">
          {view.kind === 'edit'
            ? getSession().workflowId
              ? 'Edit workflow'
              : 'New workflow'
            : view.kind === 'run'
              ? `Run: ${view.workflow.name}`
              : view.kind === 'arm'
                ? `Arm: ${view.workflow.name}`
                : view.kind === 'templates'
                  ? 'Templates'
                  : view.kind === 'history'
                    ? 'Run history'
                    : 'Workflows'}
        </strong>
        <ExpandControl size={size} onChange={setSize} subject="workflows" />
        <button
          type="button"
          className="ghost icon-button"
          onClick={closePanel}
          aria-label="Close workflows"
          {...tip('Close')}
        >
          <Icon icon={X} />
        </button>
      </header>

      <div className="wf-panel-body">
        {view.kind === 'edit' && (
          <WorkflowOutlineEditor
            onBack={() => setView({ kind: 'list' })}
            onSaved={() => setView({ kind: 'list' })}
            onOpenBoard={() => {
              // The same draft, the other editor.
              closeWorkflowPanel();
              openBoard({ view: { kind: 'workflow' } });
            }}
          />
        )}

        {view.kind === 'arm' && (
          <ArmSheetView
            workflowId={view.workflow.id}
            onBack={() => setView({ kind: 'list' })}
            onDone={() => setView({ kind: 'list' })}
          />
        )}

        {view.kind === 'templates' && (
          <WorkflowGallery
            variant="panel"
            onBack={() => setView({ kind: 'list' })}
            onInstalled={() => setView({ kind: 'list' })}
          />
        )}

        {view.kind === 'history' && (
          <HistoryList
            onBack={() => setView({ kind: 'list' })}
            onReplay={(runId) => {
              closeWorkflowPanel();
              openBoard({ view: { kind: 'workflow' } });
              replayRun(runId);
            }}
          />
        )}

        {view.kind === 'run' && (
          <WorkflowRunDialog
            workflow={view.workflow}
            onBack={() => setView({ kind: 'list' })}
            onStarted={() => setView({ kind: 'list' })}
          />
        )}

        {view.kind === 'list' && (
          <>
            <AutomationStrip />
            {activeRuns.length > 0 && (
              <section aria-label="Running workflows" className="wf-section">
                <h3>Running</h3>
                {activeRuns.map((run) => (
                  <div key={run.id} ref={run.id === runId ? setHighlight : undefined}>
                    <WorkflowRunCard run={run} highlighted={run.id === runId} />
                  </div>
                ))}
              </section>
            )}

            <section aria-label="Saved workflows" className="wf-section">
              <h3>Saved</h3>
              {workflows.length === 0 && (
                <div className="wf-empty">
                  <p>No workflows yet. A workflow passes work from one agent to the next.</p>
                </div>
              )}
              <ul className="wf-list">
                {workflows.map((workflow) => {
                  const issues = validateWorkflow(workflow, agentIds);
                  const broken = hasErrors(issues);
                  const running = runningIds.has(workflow.id);
                  return (
                    <li key={workflow.id} className="wf-item" data-broken={broken || undefined}>
                      {renaming?.id === workflow.id ? (
                        <form
                          className="wf-rename"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const next = renaming.name.trim();
                            if (next === '') return;
                            void act(() => window.crew.renameWorkflow(workflow.id, next)).then(() =>
                              setRenaming(null),
                            );
                          }}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={renaming.name}
                            maxLength={MAX_WORKFLOW_NAME}
                            onChange={(e) => setRenaming({ id: workflow.id, name: e.target.value })}
                            aria-label="New workflow name"
                          />
                          <button type="submit" className="compact">
                            Save
                          </button>
                          <button
                            type="button"
                            className="secondary compact"
                            onClick={() => setRenaming(null)}
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <strong className="wf-item-name">{workflow.name}</strong>
                      )}
                      <div className="wf-route">
                        {workflow.steps.length === 0 && (
                          <span className="muted small">no steps</span>
                        )}
                        {flattenSteps(workflow.steps)
                          .filter(({ depth }) => depth === 0)
                          .map(({ step }, index) => {
                            const agentId =
                              step.kind === 'agent' && step.agent.mode === 'fixed'
                                ? step.agent.agentId
                                : null;
                            const agentName = agentId !== null ? nameOf(agentId) : null;
                            return (
                              <span key={step.id} className="wf-route-step">
                                {index > 0 && <Icon icon={ArrowRight} />}
                                {step.kind !== 'agent' ? (
                                  <span className="muted">{step.kind}</span>
                                ) : agentName ? (
                                  <span>{agentName}</span>
                                ) : (
                                  <span className="wf-invalid" {...tip('This agent was removed')}>
                                    {agentId === null ? 'rotation' : 'removed agent'}
                                  </span>
                                )}
                              </span>
                            );
                          })}
                      </div>
                      <div className="muted small wfp-trigger">
                        <AlarmClock
                          alarm={alarmFor(workflow.id, automation)}
                          size={22}
                          ringing={fx.ringing.has(workflow.id)}
                        />
                        {triggerSentence(workflow.trigger)}
                        {(() => {
                          const grant = automation.grants.find(
                            (g) => g.grant.workflowId === workflow.id,
                          );
                          return grant && grant.grant.status !== 'disarmed'
                            ? ` · ${grant.grant.status === 'armed' ? (grant.quietNow ? 'armed, quiet hours' : 'armed') : 'snoozed'} · ${grant.turnsToday}/${grant.grant.perDayBudget} turns today`
                            : '';
                        })()}
                      </div>
                      {needsUnavailableFeature(issues) && (
                        <div className="muted small">
                          {needsUnavailableFeature(issues)?.message}
                        </div>
                      )}
                      {broken && (
                        <ErrorNote
                          error={`${issues.find((i) => i.severity === 'error')?.message ?? 'This workflow has a problem.'} Edit it to fix this; it can’t run until then.`}
                        />
                      )}
                      <div className="wf-item-actions">
                        <Tip
                          text={
                            running
                              ? 'This workflow is already running.'
                              : broken
                                ? 'Fix the workflow first.'
                                : 'Start a run.'
                          }
                        >
                          <button
                            type="button"
                            className="compact"
                            disabled={broken || running}
                            onClick={() => setView({ kind: 'run', workflow })}
                          >
                            Run…
                          </button>
                        </Tip>
                        {workflow.trigger.kind !== 'manual' &&
                          (automation.grants.some(
                            (g) =>
                              g.grant.workflowId === workflow.id && g.grant.status !== 'disarmed',
                          ) ? (
                            <button
                              type="button"
                              className="secondary compact"
                              onClick={() =>
                                void act(() => window.crew.disarmWorkflow(workflow.id))
                              }
                            >
                              Disarm
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="secondary compact"
                              disabled={broken}
                              onClick={() => setView({ kind: 'arm', workflow })}
                            >
                              Arm…
                            </button>
                          ))}
                        <button
                          type="button"
                          className="secondary compact"
                          onClick={() => {
                            openSession(workflow, { fresh: true });
                            setView({ kind: 'edit' });
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="ghost compact icon-button"
                          aria-label="Open on the whiteboard"
                          {...tip('Open on the whiteboard')}
                          onClick={() => {
                            openSession(workflow, { fresh: true });
                            closeWorkflowPanel();
                            openBoard({ view: { kind: 'workflow' } });
                          }}
                        >
                          <Icon icon={LayoutDashboard} />
                        </button>
                        <button
                          type="button"
                          className="ghost compact"
                          onClick={() => setRenaming({ id: workflow.id, name: workflow.name })}
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          className="ghost compact icon-button"
                          aria-label="Duplicate"
                          {...tip('Make a copy')}
                          onClick={() => void act(() => window.crew.duplicateWorkflow(workflow.id))}
                        >
                          <Icon icon={Copy} />
                        </button>
                        <Tip text={running ? 'Stop its run first.' : 'Delete this workflow.'}>
                          <button
                            type="button"
                            className="ghost compact icon-button remove-link"
                            aria-label="Delete"
                            disabled={running}
                            onClick={() => setConfirmDelete(workflow.id)}
                          >
                            <Icon icon={Trash2} />
                          </button>
                        </Tip>
                      </div>
                      {confirmDelete === workflow.id && (
                        <div
                          className="confirm-box"
                          role="alertdialog"
                          aria-label="Delete workflow"
                        >
                          <strong>Delete “{workflow.name}”?</strong>
                          <p>
                            The workflow and its run history go away. Your agents aren’t touched.
                          </p>
                          <div className="confirm-actions">
                            <button
                              type="button"
                              className="danger compact"
                              onClick={() => {
                                setConfirmDelete(null);
                                void act(() => window.crew.deleteWorkflow(workflow.id));
                              }}
                            >
                              Delete workflow
                            </button>
                            <button
                              type="button"
                              className="secondary compact"
                              onClick={() => setConfirmDelete(null)}
                            >
                              Keep it
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="wf-actions">
                <button
                  type="button"
                  className="compact"
                  onClick={() => {
                    openSession(null, { fresh: true });
                    setView({ kind: 'edit' });
                  }}
                  disabled={agents.length === 0}
                  {...tip(agents.length === 0 ? 'Hire an agent first.' : 'Build a new workflow.')}
                >
                  New workflow
                </button>
                <button
                  type="button"
                  className="secondary compact"
                  onClick={() => setView({ kind: 'templates' })}
                  disabled={agents.length === 0}
                >
                  Templates
                </button>
                <button
                  type="button"
                  className="ghost compact"
                  onClick={() => setView({ kind: 'history' })}
                >
                  History
                </button>
              </div>
            </section>

            {finishedRuns.length > 0 && (
              <section aria-label="Finished runs" className="wf-section">
                <h3>Recent runs</h3>
                {finishedRuns.map((run) => (
                  <details
                    key={run.id}
                    className="wf-finished"
                    open={run.id === runId}
                    ref={run.id === runId ? setHighlight : undefined}
                  >
                    <summary>
                      {run.workflowName} · {run.status}
                    </summary>
                    <WorkflowRunCard run={run} highlighted={run.id === runId} />
                  </details>
                ))}
              </section>
            )}
          </>
        )}
        {error && <ErrorNote error={error} />}
      </div>
    </aside>
  );
}
