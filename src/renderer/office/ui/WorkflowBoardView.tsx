import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { AlarmClockCheck, ArrowLeft, ListTree, Play, Save, X } from 'lucide-react';
import {
  MAX_WORKFLOW_NAME,
  MAX_WORKFLOW_STEPS,
  flattenSteps,
  type Step,
  type StepKind,
  type Workflow,
} from '@shared/workflow';
import { alarmFor } from '@shared/workflowAlarm';
import { layoutBoard, nearestSlot, nodeAt, type BoardLayout } from '@shared/workflowBoardLayout';
import {
  assignAgent,
  createStep,
  duplicateStep,
  insertStep,
  issuesOf,
  kindInfo,
  kindUnavailable,
  locate,
  moveStep,
  nudgeStep,
  removeStep,
  updateStep,
  worstCaseText,
  type StepAddress,
} from '@shared/workflowEditorModel';
import type { RunEvent } from '@shared/workflowHistory';
import { takenEdges, trailFromEvents, trailFromRun } from '@shared/workflowRunTrail';
import { endingOf } from '@shared/workflowAlarm';
import type { Trigger } from '@shared/workflowTriggers';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useOwnAgents } from '../../shared/useAgents';
import { useAutomation, useWorkflowRuns, useWorkflows } from '../../shared/useWorkflows';
import { AgentSticker } from './AgentSticker';
import { AlarmClock } from './AlarmClock';
import { RunEndingMark } from './BoardFlourish';
import { ErrorNote } from './ErrorNote';
import { Modal } from './Modal';
import { Presence } from './Presence';
import { ArmSheetView } from './WorkflowAutomation';
import { WorkflowBoardCanvas, type CanvasHandle, type DragKind } from './WorkflowBoardCanvas';
import { WorkflowBoardTray } from './WorkflowBoardTray';
import { WorkflowReplayBar } from './WorkflowReplayBar';
import { WorkflowRunDialog } from './WorkflowRunDialog';
import { WorkflowRunHistory } from './WorkflowRunHistory';
import { WorkflowRunPanel } from './WorkflowRunPanel';
import { useRooms } from '../../shared/roomStores';
import { WorkflowStepForm, useWorkflowRoom } from './WorkflowStepForm';
import { WorkflowTriggerEditor } from './WorkflowTriggerEditor';
import { KIND_FOR_KEY } from './workflowKinds';
import { replayRun, useBoardState, watchRun } from './workflowBoardState';
import { useWorkflowEffects } from './workflowEffects';
import {
  applyEdit,
  clearNotices,
  closeSession,
  saveSession,
  select,
  sessionDirty,
  historyKey,
  redoEdit,
  undoEdit,
  updateDraft,
  useSession,
} from './workflowSession';

interface Pending {
  what:
    | { type: 'new'; kind: StepKind }
    | { type: 'move'; id: string }
    | { type: 'sticker'; agentId: string };
  started: boolean;
  x: number;
  y: number;
}

type Replay = {
  runId: string;
  workflowId: string;
  name: string;
  events: RunEvent[];
  steps: Step[] | null;
};

interface Props {
  onOverview: () => void;
  onOutline: () => void;
}

export function WorkflowBoardView({ onOverview, onOutline }: Props) {
  const session = useSession();
  const board = useBoardState();
  const workflows = useWorkflows();
  const runs = useWorkflowRuns();
  const automation = useAutomation();
  const agents = useOwnAgents();
  const fx = useWorkflowEffects();
  const canvas = useRef<CanvasHandle>(null);
  const [sideTab, setSideTab] = useState<'card' | 'runs' | null>(null);
  const [modal, setModal] = useState<'run' | 'arm' | null>(null);
  const [replay, setReplay] = useState<Replay | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [drag, setDrag] = useState<Pending | null>(null);
  const [hover, setHover] = useState<{ slotId: string | null; nodeId: string | null }>({
    slotId: null,
    nodeId: null,
  });

  const run = board.runId ? runs.find((r) => r.id === board.runId) : undefined;
  const replaying = replay !== null && replay.runId === board.replayRunId ? replay : null;
  const savedOfRun = run ? workflows.find((w) => w.id === run.workflowId) : undefined;
  const savedOfSession = session.workflowId
    ? workflows.find((w) => w.id === session.workflowId)
    : undefined;
  const saved: Workflow | undefined = savedOfRun ?? savedOfSession;
  const watching = run !== undefined || replaying !== null;
  const replaySaved = replaying ? workflows.find((w) => w.id === replaying.workflowId) : undefined;
  const draftSteps = session.draft.steps;
  const steps: Step[] = useMemo(
    () =>
      replaying
        ? (replaying.steps ?? replaySaved?.steps ?? [])
        : run
          ? (savedOfRun?.steps ?? [])
          : draftSteps,
    [replaying, replaySaved, run, savedOfRun, draftSteps],
  );
  const trigger: Trigger = replaySaved?.trigger ?? savedOfRun?.trigger ?? session.draft.trigger;
  const name = run ? run.workflowName : replaying ? replaying.name : session.draft.name;
  const workflowId = run ? run.workflowId : replaying ? replaying.workflowId : session.workflowId;
  const readOnly = watching;

  const layout: BoardLayout = useMemo(() => layoutBoard(steps), [steps]);
  const trail = useMemo(
    () =>
      run
        ? trailFromRun(run, steps)
        : replaying
          ? trailFromEvents(replaying.events, frame, steps)
          : null,
    [run, replaying, frame, steps],
  );
  const taken = useMemo(() => (trail ? takenEdges(layout.edges, trail) : null), [trail, layout]);

  const agentIds = useMemo(() => agents.map((a) => a.config.id), [agents]);
  const rooms = useRooms();
  const room = useWorkflowRoom({ ...session.draft, steps, trigger }, agents);
  const issues = useMemo(
    () =>
      issuesOf(
        { ...session.draft, steps, trigger },
        {
          agentIds,
          workspaceOf: (id) => agents.find((a) => a.config.id === id)?.config.workspacePath,
          allowedChecks: room.allowed,
          rooms: rooms.map((r) => ({ id: r.id, name: r.name })),
          roomOf: (id) => agents.find((a) => a.config.id === id)?.config.roomId,
        },
      ),
    [session.draft, steps, trigger, agentIds, agents, room.allowed, rooms],
  );
  const dirty = sessionDirty(session);
  const alarm = workflowId ? alarmFor(workflowId, automation) : alarmFor('', automation);
  const ringing = workflowId !== null && fx.ringing.has(workflowId);
  const ending = run ? endingOf(run) : null;
  const justEnded = run && fx.endings.get(run.workflowId)?.runId === run.id;
  const selectedId = readOnly ? null : session.selectedId;
  const total = flattenSteps(steps).length;

  const replayId = board.replayRunId;
  useEffect(() => {
    if (replayId === null) return;
    let cancelled = false;
    void window.crew
      .getWorkflowReplay(replayId)
      .then((result) => {
        if (cancelled || !result.ok) return;
        setReplay({
          runId: replayId,
          workflowId: result.replay.run.workflowId,
          name: result.replay.run.workflowName,
          events: result.replay.events,
          steps: result.replay.steps ?? null,
        });
        setFrame(0);
        setPlaying(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [replayId]);

  // Play: one event every half second (scaled by the speed); stop at the end
  const eventCount = replaying?.events.length ?? 0;
  useEffect(() => {
    if (!playing || replaying === null) return;
    const timer = window.setInterval(() => {
      setFrame((f) => {
        if (f >= eventCount) {
          setPlaying(false);
          return f;
        }
        return f + 1;
      });
    }, 560 / speed);
    return () => window.clearInterval(timer);
  }, [playing, speed, replaying, eventCount]);

  const latest = useRef({ layout, steps, selectedId, agents, readOnly, drag, hover });
  useEffect(() => {
    latest.current = { layout, steps, selectedId, agents, readOnly, drag, hover };
  });
  const suppressClick = useRef(0);
  const dragStart = useRef({ x: 0, y: 0, started: false });

  const addAt = (kind: StepKind, at: StepAddress) => {
    if (kindUnavailable(kind)) return;
    const first = agents[0]?.config.id ?? '';
    const step = createStep(
      session.draft.steps,
      kind,
      kind === 'agent' || kind === 'fanout' ? first : '',
    );
    applyEdit(insertStep(session.draft.steps, at, step));
  };

  const addAfterSelection = (kind: StepKind) => {
    if (performance.now() - suppressClick.current < 120) return;
    const at =
      selectedId && selectedId !== 'trigger' ? locate(session.draft.steps, selectedId) : null;
    addAt(
      kind,
      at
        ? { ...at.address, index: at.address.index + 1 }
        : { parentId: null, branch: null, index: session.draft.steps.length },
    );
  };

  const beginDrag = (what: Pending['what'], event: ReactPointerEvent<HTMLElement>) => {
    if (readOnly || event.button !== 0) return;
    clearNotices();
    dragStart.current = { x: event.clientX, y: event.clientY, started: false };
    setDrag({ what, started: false, x: event.clientX, y: event.clientY });
  };

  const overCanvas = (x: number, y: number): boolean =>
    document.elementFromPoint(x, y)?.closest('.wfb-surface') != null;

  // The drag: window-level pointer events, so it works over the tray, the side sheet and the board
  // alike.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const hoverAt = (x: number, y: number, what: Pending['what']) => {
      const { layout: l } = latest.current;
      if (!canvas.current || !overCanvas(x, y)) {
        setHover({ slotId: null, nodeId: null });
        return;
      }
      const pt = canvas.current.toBoard(x, y);
      if (what.type === 'sticker') {
        const node = nodeAt(l, pt);
        const ok = node && (node.kind === 'agent' || node.kind === 'fanout');
        setHover({ slotId: null, nodeId: ok ? node.id : null });
      } else {
        const slot = nearestSlot(l, pt, 90);
        setHover({ slotId: slot?.id ?? null, nodeId: null });
      }
    };
    const move = (e: PointerEvent) => {
      const start = dragStart.current;
      if (!start.started && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6)
        start.started = true;
      setDrag((d) => (d ? { ...d, started: start.started, x: e.clientX, y: e.clientY } : d));
      const d = latest.current.drag;
      if (start.started && d) hoverAt(e.clientX, e.clientY, d.what);
    };
    const finish = (e: PointerEvent) => {
      const { layout: l, steps: current, drag: d } = latest.current;
      const started = dragStart.current.started;
      setDrag(null);
      setHover({ slotId: null, nodeId: null });
      if (!d || !started) return;
      suppressClick.current = performance.now();
      if (!canvas.current || !overCanvas(e.clientX, e.clientY)) return;
      const pt = canvas.current.toBoard(e.clientX, e.clientY);
      if (d.what.type === 'sticker') {
        const node = nodeAt(l, pt);
        if (node?.stepId)
          applyEdit(assignAgent(current, node.stepId, d.what.agentId), { select: false });
        return;
      }
      const slot = nearestSlot(l, pt, 90);
      const address: StepAddress | null = slot
        ? slot.address
        : d.what.type === 'new'
          ? { parentId: null, branch: null, index: current.length }
          : null;
      if (!address) return;
      if (d.what.type === 'new') {
        const first = latest.current.agents[0]?.config.id ?? '';
        const kind = d.what.kind;
        const step = createStep(current, kind, kind === 'agent' || kind === 'fanout' ? first : '');
        applyEdit(insertStep(current, address, step));
      } else {
        applyEdit(moveStep(current, d.what.id, address));
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDrag(null);
        setHover({ slotId: null, nodeId: null });
      }
    };
    // Near an edge of a board the user has zoomed in on, the board slides so a far slot can still
    // be reached
    let frame = 0;
    const pan = () => {
      const d = latest.current.drag;
      if (d && dragStart.current.started && canvas.current?.edgePan(d.x, d.y)) {
        hoverAt(d.x, d.y, d.what);
      }
      frame = requestAnimationFrame(pan);
    };
    frame = requestAnimationFrame(pan);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', key, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', key, true);
    };
  }, [dragging]);

  const dragKind: DragKind = drag?.started ? drag.what.type : null;

  const onBoardKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select')) return;
    const meta = event.ctrlKey || event.metaKey;
    const history = historyKey(event);
    if (history && !readOnly) {
      event.preventDefault();
      if (history === 'undo') undoEdit();
      else redoEdit();
      return;
    }
    const flat = flattenSteps(steps).map((f) => f.step.id);
    const order = ['trigger', ...flat];
    const at = selectedId === null ? -1 : order.indexOf(selectedId);
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowUp': {
        event.preventDefault();
        const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
        if (event.altKey && !readOnly && selectedId && selectedId !== 'trigger') {
          applyEdit(nudgeStep(steps, selectedId, delta), { select: false });
        } else if (!readOnly) {
          select(order[Math.max(0, Math.min(order.length - 1, at + delta))] ?? null);
        }
        break;
      }
      case 'Escape':
        if (selectedId !== null) {
          event.stopPropagation();
          select(null);
        }
        break;
      case 'Delete':
      case 'Backspace':
        if (!readOnly && selectedId && selectedId !== 'trigger') {
          event.preventDefault();
          if (applyEdit(removeStep(steps, selectedId), { select: false })) select(null);
        }
        break;
      case 'd':
      case 'D':
        if (meta && !readOnly && selectedId && selectedId !== 'trigger') {
          event.preventDefault();
          applyEdit(duplicateStep(steps, selectedId));
        }
        break;
      default: {
        const kind = KIND_FOR_KEY[event.key.toLowerCase()];
        if (kind && !meta && !event.altKey && !readOnly) {
          event.preventDefault();
          addAfterSelection(kind);
        }
      }
    }
  };

  const update = (id: string, change: (s: Step) => Step) =>
    updateDraft((d) => ({ ...d, steps: updateStep(d.steps, id, change) }));

  const save = async () => {
    const first = issues.all.find((i) => i.severity === 'error' && i.stepId !== undefined);
    if (issues.errors > 0 && first?.stepId) select(first.stepId);
    await saveSession(issues.errors > 0);
  };

  const leave = () => {
    if (replaying) replayRun(null);
    if (run) watchRun(null);
    if (!watching) {
      if (dirty && !window.confirm('Discard your changes?')) return;
      closeSession();
    }
    onOverview();
  };

  const selectedStep =
    selectedId && selectedId !== 'trigger'
      ? flattenSteps(steps).find((f) => f.step.id === selectedId)?.step
      : undefined;
  const effectiveTab = sideTab ?? (selectedId ? 'card' : 'runs');
  const stage = run ?? null;
  const runAgentOf = (stepId: string): string | null => {
    const v = stage?.steps.find((s) => s.stepId === stepId)?.agentId;
    return v ? v : null;
  };
  const ghostStep = drag?.started ? drag : null;

  return (
    <div className="wfb-view" data-watching={watching || undefined} data-testid="board-view">
      <header className="wfb-bar">
        <button type="button" className="ghost compact" onClick={leave}>
          <Icon icon={ArrowLeft} /> All workflows
        </button>
        {watching ? (
          <strong className="wfb-name-static">{name}</strong>
        ) : (
          <input
            type="text"
            className="wfb-name"
            value={session.draft.name}
            maxLength={MAX_WORKFLOW_NAME}
            onChange={(e) => updateDraft((d) => ({ ...d, name: e.target.value }))}
            aria-label="Workflow name"
          />
        )}
        <span className="wfb-chalk" data-testid="chalk-line">
          {worstCaseText(issues.worstCase)}
        </span>
        <span className="wfb-bar-space" />
        {issues.errors > 0 && !watching && (
          <button
            type="button"
            className="ghost compact wfb-problems"
            onClick={() => {
              const first = issues.all.find(
                (i) => i.severity === 'error' && i.stepId !== undefined,
              );
              if (first?.stepId) select(first.stepId);
            }}
          >
            {issues.errors === 1 ? '1 problem' : `${issues.errors} problems`}
          </button>
        )}
        {alarm.state !== 'none' && <AlarmClock alarm={alarm} size={30} ringing={ringing} />}
        {watching ? (
          <button
            type="button"
            className="secondary compact"
            onClick={() => {
              replayRun(null);
              watchRun(null);
              setPlaying(false);
            }}
          >
            Back to editing
          </button>
        ) : (
          <>
            <button
              type="button"
              className="secondary compact"
              onClick={onOutline}
              {...tip('Edit the same workflow as an outline')}
            >
              <Icon icon={ListTree} /> Outline
            </button>
            <button
              type="button"
              className="secondary compact"
              disabled={
                workflowId === null || dirty || trigger.kind === 'manual' || issues.errors > 0
              }
              onClick={() => setModal('arm')}
              {...tip(
                trigger.kind === 'manual'
                  ? 'Give it a trigger first.'
                  : dirty
                    ? 'Save your changes first.'
                    : 'Let it start by itself, within a budget.',
              )}
            >
              <Icon icon={AlarmClockCheck} /> {alarm.state === 'none' ? 'Arm…' : 'Arming…'}
            </button>
            <button
              type="button"
              className="secondary compact"
              disabled={workflowId === null || dirty || issues.errors > 0}
              onClick={() => setModal('run')}
              {...tip(
                dirty ? 'Save your changes first.' : 'Start a run. You confirm the turns first.',
              )}
            >
              <Icon icon={Play} /> Run…
            </button>
            <button
              type="button"
              className="compact"
              onClick={() => void save()}
              disabled={session.saving || (!dirty && workflowId !== null)}
            >
              <Icon icon={Save} /> {session.saving ? 'Saving…' : 'Save'}
            </button>
          </>
        )}
      </header>

      <div className="wfb-main">
        <div className="wfb-stage">
          <WorkflowBoardCanvas
            steps={steps}
            trigger={trigger}
            layout={layout}
            agents={agents}
            selectedId={selectedId}
            issuesByStep={issues.byStep}
            alarm={alarm}
            ringing={ringing}
            readOnly={readOnly}
            trail={trail}
            taken={taken}
            runAgentOf={runAgentOf}
            dragKind={dragKind}
            hoverSlotId={hover.slotId}
            hoverNodeId={hover.nodeId}
            liftedId={drag?.started && drag.what.type === 'move' ? drag.what.id : null}
            onSelect={(id) => {
              if (readOnly) return;
              setSideTab(null);
              select(id);
            }}
            onCardPointerDown={(id, e) => {
              const node = layout.nodes.find((n) => n.id === id);
              if (!node || readOnly || !node.stepId) return;
              beginDrag({ type: 'move', id: node.stepId }, e);
            }}
            onKeyDown={onBoardKey}
            handle={canvas}
          />
          {(session.error || session.notes.length > 0) && !watching && (
            // over the top of the board, not above it: a line that pushes the canvas down would
            // refit and rescale every card
            <div className="wfb-notes" role="status" data-testid="board-notice">
              {session.error && <ErrorNote error={session.error} />}
              {session.notes.map((n) => (
                <span key={n} className="wfe-hint">
                  {n}
                </span>
              ))}
            </div>
          )}
          {run && ending && <RunEndingMark ending={ending} celebrate={!!justEnded} />}
          {replaying && frame >= replaying.events.length && trail?.ended === 'done' && (
            <RunEndingMark ending="done" celebrate={false} />
          )}
          {replaying && frame >= replaying.events.length && trail?.ended === 'stopped' && (
            <RunEndingMark ending="failed" celebrate={false} />
          )}
        </div>

        <aside className="wfb-side" aria-label={run ? 'Run' : 'Card details'}>
          {run ? (
            <WorkflowRunPanel run={run} />
          ) : replaying ? (
            <WorkflowRunHistory
              workflowId={workflowId}
              activeReplay={replayId}
              onReplay={(id) => replayRun(id)}
              onWatch={(id) => watchRun(id)}
            />
          ) : (
            <>
              <div className="wfb-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveTab === 'card'}
                  onClick={() => setSideTab('card')}
                >
                  Card
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveTab === 'runs'}
                  onClick={() => setSideTab('runs')}
                >
                  Runs
                </button>
              </div>
              {effectiveTab === 'card' ? (
                selectedId === 'trigger' ? (
                  <div className="wfb-inspector">
                    <header className="wfb-inspector-head">
                      <strong>When it starts</strong>
                      <button
                        type="button"
                        className="ghost compact icon-button"
                        aria-label="Close"
                        onClick={() => select(null)}
                      >
                        <Icon icon={X} />
                      </button>
                    </header>
                    <WorkflowTriggerEditor
                      trigger={session.draft.trigger}
                      room={room.workspace}
                      onChange={(t) => updateDraft((d) => ({ ...d, trigger: t }))}
                    />
                  </div>
                ) : selectedStep ? (
                  <div className="wfb-inspector">
                    <header className="wfb-inspector-head">
                      <strong>{kindInfo(selectedStep.kind).label}</strong>
                      <button
                        type="button"
                        className="ghost compact icon-button"
                        aria-label="Close"
                        onClick={() => select(null)}
                      >
                        <Icon icon={X} />
                      </button>
                    </header>
                    <WorkflowStepForm
                      step={selectedStep}
                      draft={{ ...session.draft, steps, trigger }}
                      agents={agents}
                      issues={issues.byStep.get(selectedStep.id) ?? []}
                      update={update}
                      select={select}
                    />
                  </div>
                ) : (
                  <div className="wfb-empty">
                    <p>
                      Click a card to edit it. Drag cards from the tray, and drag a face onto a card
                      to give it to that agent.
                    </p>
                    <p className="muted small">
                      Arrow keys move between cards, Delete removes one, Ctrl+Z undoes.
                    </p>
                    {issues.general.map((i) => (
                      <p key={i.kind + i.message} className="wfe-error">
                        {i.message}
                      </p>
                    ))}
                  </div>
                )
              ) : (
                <WorkflowRunHistory
                  workflowId={workflowId}
                  activeReplay={replayId}
                  onReplay={(id) => replayRun(id)}
                  onWatch={(id) => watchRun(id)}
                />
              )}
            </>
          )}
        </aside>
      </div>

      {replaying ? (
        <WorkflowReplayBar
          events={replaying.events}
          steps={steps}
          frame={frame}
          playing={playing}
          speed={speed}
          onFrame={setFrame}
          onPlaying={setPlaying}
          onSpeed={setSpeed}
          onExit={() => {
            setPlaying(false);
            replayRun(null);
          }}
        />
      ) : (
        !run && (
          <WorkflowBoardTray
            agents={agents}
            disabled={readOnly}
            full={total >= MAX_WORKFLOW_STEPS}
            onKindPointerDown={(kind, e) => beginDrag({ type: 'new', kind }, e)}
            onKindClick={addAfterSelection}
            onStickerPointerDown={(agentId, e) => beginDrag({ type: 'sticker', agentId }, e)}
          />
        )
      )}

      {ghostStep &&
        createPortal(
          <div
            className="wfb-ghost"
            style={{ left: ghostStep.x, top: ghostStep.y }}
            data-type={ghostStep.what.type}
          >
            {ghostStep.what.type === 'sticker' ? (
              <AgentSticker agentId={ghostStep.what.agentId} size={44} />
            ) : ghostStep.what.type === 'new' ? (
              <span className="wfb-ghost-card">{kindInfo(ghostStep.what.kind).label}</span>
            ) : (
              <span className="wfb-ghost-card">Moving a card</span>
            )}
          </div>,
          document.body,
        )}

      <Presence show={modal !== null}>
        {modal === 'run' && saved && (
          <Modal title={`Run: ${saved.name}`} onClose={() => setModal(null)} wide>
            <WorkflowRunDialog
              workflow={saved}
              onBack={() => setModal(null)}
              onStarted={(started) => {
                setModal(null);
                watchRun(started.id);
              }}
            />
          </Modal>
        )}
        {modal === 'arm' && saved && (
          <Modal title={`Arm: ${saved.name}`} onClose={() => setModal(null)}>
            <ArmSheetView
              workflowId={saved.id}
              onBack={() => setModal(null)}
              onDone={() => setModal(null)}
            />
          </Modal>
        )}
      </Presence>
    </div>
  );
}
