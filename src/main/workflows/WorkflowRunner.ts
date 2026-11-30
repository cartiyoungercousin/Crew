import { randomUUID } from 'node:crypto';
import type { AgentState } from '@shared/agent';
import type { AgentEvent, TurnEndReason } from '@shared/events';
import type { StartHandoffResult } from '@shared/handoff';
import type { SendMessageResult } from '@shared/ipc';
import type { GuardOutcome } from '@shared/guard';
import {
  MAX_WAIT_SECONDS,
  MAX_WORKFLOW_INPUT,
  RESULT_EXCERPT_CHARS,
  flattenSteps,
  hasErrors,
  isActiveRun,
  needsUnavailableFeature,
  validateWorkflow,
  worstCaseTurns,
  EXECUTABLE_STAGE_ACTIONS,
  type AgentRef,
  type CheckStep,
  type ConditionStep,
  type GateDecisionInput,
  type GateKind,
  type HandoffStep,
  type LoopStep,
  type PickOption,
  type RunKind,
  type StageAction,
  type StartWorkflowResult,
  type Step,
  type StepKind,
  type Workflow,
  type WorkflowGateView,
  type WorkflowPause,
  type WorkflowRunStatus,
  type WorkflowRunStepView,
  type WorkflowRunView,
  type WorkflowStepStatus,
  type WorkflowTimelineEntry,
} from '@shared/workflow';
import { allowedCheckCommands, resolveCheckCommand } from '@shared/workflowCheck';
import {
  emptyFacts,
  evaluateCondition,
  recordAgentStep,
  recordCheck,
  recordFailed,
  recordGate,
  recordGuardBlocked,
  recordLoopCount,
  recordTriggerFiles,
  recordUsageLimit,
  type GateDecision,
  type RunFacts,
} from '@shared/workflowFacts';
import { serializeDefinition } from '@shared/workflowDefinition';
import type { RunEventData, RunEventType } from '@shared/workflowHistory';
import { placeholderValues, resolveRoom, roomName } from '@shared/workflowPreview';
import {
  DEFAULT_FIRST_TEMPLATE,
  DEFAULT_NEXT_TEMPLATE,
  renderTemplate,
  type UpstreamStep,
} from '@shared/workflowTemplate';
import type { TriggerFacts } from '@shared/workflowTriggers';
import { log, logError } from '../log';
import type { Scheduler } from '../agents/Scheduler';
import type { UserActionTicket } from '../agents/tickets';
import type { Db } from '../storage';
import {
  appendRunEvent,
  getWorkflow,
  insertRun,
  markInterruptedRuns,
  takeRotationIndex,
  updateRun,
} from '../storage/workflows';
import { runCheckCommand, type CheckRunResult, type RunCheckOptions } from './checkRunner';
import { diffStatText, templateValues, type ContextEntry, type StepOutputs } from './runContext';
import { poolSource, type NoTicketReason, type TicketSource } from './ticketSource';

export interface WorkflowAgents {
  list(): AgentState[];
  get(agentId: string): AgentState | undefined;
  startTurn(
    agentId: string,
    text: string,
    ticket: UserActionTicket | null | undefined,
  ): SendMessageResult;
  stop(agentId: string): unknown;
}

export interface WorkflowHandoffs {
  startWorkflowHandoff(
    input: {
      fromAgentId: string;
      toAgentId: string;
      title: string;
      chute?: { roomName: string };
    },
    onArrived: (handoffId: string) => void,
  ): StartHandoffResult;
  finishWorkflowHandoff(handoffId: string, status: 'started' | 'cancelled' | 'failed'): void;
}

export interface StageRequest {
  action: StageAction;
  text: string;
  workspace: string;
  runId: string;
}
export type StageResult = { ok: true; detail: string } | { ok: false; error: string };

export interface RunDiffFacts {
  diff: string;
  files: number;
  added: number;
  removed: number;
}

export interface RunFactsProvider {
  diff?(agentId: string, turnId: string, files: readonly string[]): Promise<RunDiffFacts | null>;
  branch?(workspace: string): Promise<string | null>;
}

export interface WorkflowNotice {
  runId: string;
  workflowName: string;
  stepName: string;
  channel: 'buddy' | 'call' | 'sound' | 'os';
  text: string;
}

export interface WorkflowRunnerOptions {
  db: Db;
  agents: WorkflowAgents;
  handoffs: WorkflowHandoffs;
  scheduler: Scheduler;
  onChanged: (runs: WorkflowRunView[]) => void;
  now?: () => number;
  newId?: () => string;
  room?: (workspace: string) => { allowed: string[]; testCommand: string };
  guard?: (command: string, workspace: string) => GuardOutcome;
  runCheck?: (options: RunCheckOptions) => Promise<CheckRunResult>;
  notify?: (notice: WorkflowNotice) => void;
  stage?: (request: StageRequest) => Promise<StageResult>;
  facts?: RunFactsProvider;
  usageLimited?: (workspace: string) => boolean;
  /** "{recap}": a templated digest of recorded events */
  recap?: () => string;
  onBudgetReached?: (workflowId: string, reason: NoTicketReason) => void;
  onRunFinished?: (run: WorkflowRunView) => void;
  // the rooms that exist (a Room handoff needs them). Without it a Room handoff step refuses to
  // run.
  rooms?: () => { id: string; name: string }[];
}

export const STEP_START_DELAY_MS = 400;
const MAX_FINISHED_RUNS = 10;
const MAX_NOTE = 4000;

type Op =
  | { kind: 'step'; step: Step }
  | { kind: 'cond'; step: ConditionStep; elseAt: number }
  | { kind: 'jump'; to: number }
  | { kind: 'loop_start'; step: LoopStep }
  | { kind: 'loop_end'; step: LoopStep; bodyStart: number };

export function compileProgram(steps: readonly Step[]): Op[] {
  const ops: Op[] = [];
  const emit = (list: readonly Step[]) => {
    for (const step of list) {
      if (step.kind === 'condition') {
        const cond: Op = { kind: 'cond', step, elseAt: -1 };
        ops.push(cond);
        emit(step.then);
        const jump: Op = { kind: 'jump', to: -1 };
        ops.push(jump);
        cond.elseAt = ops.length;
        emit(step.else);
        jump.to = ops.length;
      } else if (step.kind === 'loop') {
        ops.push({ kind: 'loop_start', step });
        const bodyStart = ops.length;
        emit(step.body);
        ops.push({ kind: 'loop_end', step, bodyStart });
      } else ops.push({ kind: 'step', step });
    }
  };
  emit(steps);
  return ops;
}

interface Instance {
  seq: number;
  step: Step;
  position: number;
  lap: number;
  agentId: string;
  agentName: string;
  status: WorkflowStepStatus;
  startedAt: number | null;
  finishedAt: number | null;
  turnId: string | null;
  turns: number;
  starting: boolean;
  instruction: string | null;
  override: string | null;
  outputs: StepOutputs;
  files: Set<string>;
  guardBlocked: boolean;
  usageLimited: boolean;
  error: string | undefined;
  lane: boolean;
  noFolder: boolean;
}

interface OpenGate {
  seq: number;
  kind: GateKind;
  stepId: string;
  name: string;
  prompt: string;
  options: PickOption[];
  allow: GateDecisionInput['kind'][];
  onNegative: 'stop' | 'continue';
}

interface RunRecord {
  id: string;
  workflowId: string;
  workflowName: string;
  workflow: Workflow;
  room: string;
  input: string;
  kind: RunKind;
  grantId: string | null;
  triggerEventId: string | null;
  trigger: TriggerFacts;
  status: WorkflowRunStatus;
  pause: WorkflowPause | null;
  startedAt: number;
  finishedAt: number | null;
  error: string | undefined;
  ops: Op[];
  flat: ReturnType<typeof flattenSteps>;
  posOf: Map<string, number>;
  pc: number;
  source: TicketSource;
  extra: UserActionTicket[];
  turnsUsed: number;
  worstCase: number;
  facts: RunFacts;
  instances: Instance[];
  nextSeq: number;
  pending: Set<number>;
  inFlight: boolean;
  lapOf: Map<string, number>;
  gate: OpenGate | null;
  // The previous executed op was a gate, and how it went (a Stage step needs a positive one).
  prevGate: { decision: GateDecision } | null;
  handoffId: string | null;
  awaitingAdvance: boolean;
  abort: AbortController;
  timers: Set<unknown>;
  lastAgent: { agentId: string; name: string; reply: string } | null;
  agentStarts: number;
  deliveredTo: string | null;
}

type CheckOutcome =
  | { ok: true; exitCode: number; passed: boolean; tail: string }
  | { ok: false; error: string; blocked: boolean };

export type CanStartResult =
  { ok: true; turns: number; room: string } | { ok: false; error: string };
export type CanRetryResult =
  { ok: true; position: number; turns: number } | { ok: false; error: string };
export type SimpleOk = { ok: true } | { ok: false; error: string };

export interface ArmedMeta {
  grantId: string;
  triggerEventId: string;
  trigger: TriggerFacts;
  input: string;
}

export class WorkflowRunner {
  private readonly runs = new Map<string, RunRecord>();
  private readonly startTimers = new Map<string, unknown>();
  private readonly now: () => number;
  private readonly newId: () => string;
  private disposed = false;

  constructor(private readonly options: WorkflowRunnerOptions) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => randomUUID());
    // A run that was in progress when the app closed cannot continue (tickets are not persisted).
    try {
      const marked = markInterruptedRuns(options.db, this.now());
      if (marked > 0) log(`workflows: ${marked} interrupted run(s) marked stopped`);
    } catch (error) {
      logError('workflows: could not mark interrupted runs:', error);
    }
  }

  // Active runs plus the most recent finished ones of this session, oldest first.
  list(): WorkflowRunView[] {
    return [...this.runs.values()].map((run) => this.view(run));
  }

  get(runId: string): WorkflowRunView | undefined {
    const run = this.runs.get(runId);
    return run ? this.view(run) : undefined;
  }

  hasActiveRun(workflowId: string): boolean {
    return [...this.runs.values()].some((r) => r.workflowId === workflowId && isActiveStatus(r));
  }

  activeRunOf(workflowId: string): WorkflowRunView | undefined {
    const run = [...this.runs.values()].find(
      (r) => r.workflowId === workflowId && isActiveStatus(r),
    );
    return run ? this.view(run) : undefined;
  }

  canStart(workflowId: string, input: string, armed = false): CanStartResult {
    const workflow = this.loadWorkflow(workflowId);
    if (!workflow) return { ok: false, error: 'That workflow is gone.' };
    if (this.hasActiveRun(workflowId)) {
      return {
        ok: false,
        error: 'This workflow is already running. Stop it or wait for it to finish.',
      };
    }
    if (!armed) {
      if (input.trim() === '')
        return { ok: false, error: 'Type what the workflow should work on.' };
      if (input.length > MAX_WORKFLOW_INPUT) {
        return {
          ok: false,
          error: `The input is too long (${MAX_WORKFLOW_INPUT} characters max).`,
        };
      }
    }
    const blocker = this.blockerFor(workflow);
    if (blocker) return { ok: false, error: blocker };
    return { ok: true, turns: worstCaseTurns(workflow.steps), room: this.roomOf(workflow) };
  }

  preflight(workflowId: string): CanStartResult {
    const workflow = this.loadWorkflow(workflowId);
    if (!workflow) return { ok: false, error: 'That workflow is gone.' };
    const blocker = this.blockerFor(workflow);
    if (blocker) return { ok: false, error: blocker };
    return { ok: true, turns: worstCaseTurns(workflow.steps), room: this.roomOf(workflow) };
  }

  start(
    workflowId: string,
    input: string,
    tickets: readonly UserActionTicket[],
  ): StartWorkflowResult {
    const check = this.canStart(workflowId, input);
    if (!check.ok) return check;
    if (tickets.length !== check.turns) {
      return { ok: false, error: 'Internal error: one ticket per possible turn is required.' };
    }
    return this.begin(workflowId, input, poolSource(tickets), 'manual', null, null, {});
  }

  startArmed(workflowId: string, source: TicketSource, meta: ArmedMeta): StartWorkflowResult {
    const check = this.canStart(workflowId, meta.input, true);
    if (!check.ok) return check;
    return this.begin(
      workflowId,
      meta.input,
      source,
      'armed',
      meta.grantId,
      meta.triggerEventId,
      meta.trigger,
    );
  }

  private begin(
    workflowId: string,
    input: string,
    source: TicketSource,
    kind: RunKind,
    grantId: string | null,
    triggerEventId: string | null,
    trigger: TriggerFacts,
  ): StartWorkflowResult {
    const workflow = this.loadWorkflow(workflowId);
    if (!workflow) return { ok: false, error: 'That workflow is gone.' };
    const flat = flattenSteps(workflow.steps);
    const facts = emptyFacts();
    if (trigger.files)
      recordTriggerFiles(
        facts,
        trigger.files.split('\n').filter((f) => f !== ''),
      );
    const run: RunRecord = {
      id: this.newId(),
      workflowId,
      workflowName: workflow.name,
      workflow,
      room: this.roomOf(workflow),
      input,
      kind,
      grantId,
      triggerEventId,
      trigger,
      status: 'running',
      pause: null,
      startedAt: this.now(),
      finishedAt: null,
      error: undefined,
      ops: compileProgram(workflow.steps),
      flat,
      posOf: new Map(flat.map((f) => [f.step.id, f.position])),
      pc: 0,
      source,
      extra: [],
      turnsUsed: 0,
      worstCase: worstCaseTurns(workflow.steps),
      facts,
      instances: [],
      nextSeq: 1,
      pending: new Set(),
      inFlight: false,
      lapOf: new Map(),
      gate: null,
      prevGate: null,
      handoffId: null,
      awaitingAdvance: false,
      abort: new AbortController(),
      timers: new Set(),
      lastAgent: null,
      agentStarts: 0,
      deliveredTo: null,
    };
    this.runs.set(run.id, run);
    try {
      insertRun(this.options.db, {
        id: run.id,
        workflowId,
        workflowName: workflow.name,
        status: 'running',
        kind,
        grantId,
        triggerEventId,
        input,
        startedAt: run.startedAt,
        finishedAt: null,
        error: null,
        turnsUsed: 0,
        worstCaseTurns: run.worstCase,
        definition: serializeDefinition({
          steps: workflow.steps,
          trigger: workflow.trigger,
          workspacePath: workflow.workspacePath,
          templateId: workflow.templateId,
        }),
      });
    } catch (error) {
      logError('workflows: could not save the run:', error);
    }
    this.record(run, 'run_started', null, {
      kind,
      steps: flat.length,
      worstCaseTurns: run.worstCase,
    });
    this.prune();
    this.changed();
    this.drive(run);
    return { ok: true, run: this.view(run) };
  }

  // Pause: the current step finishes, the next one does not start until Resume.
  pause(runId: string, message?: string): SimpleOk {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    if (run.status !== 'running') return { ok: false, error: 'This run is not running.' };
    run.status = 'paused';
    run.pause = {
      reason: 'owner',
      message:
        message ??
        'Paused. Nothing new starts until you press Resume (a step that is running finishes first).',
    };
    this.record(run, 'paused', null, { reason: 'owner' });
    this.save(run);
    this.changed();
    return { ok: true };
  }

  /** Resume every run the user (or Pause all) paused. Returns how many were resumed. */
  resumeAll(): number {
    let n = 0;
    for (const run of [...this.runs.values()]) {
      if (run.status === 'paused' && run.pause?.reason === 'owner' && this.resume(run.id).ok) n++;
    }
    return n;
  }

  pauseAll(): number {
    let n = 0;
    for (const run of this.runs.values()) {
      if (
        run.status === 'running' &&
        this.pause(run.id, 'Paused with Pause all. Nothing new starts until you press Resume.').ok
      )
        n++;
    }
    return n;
  }

  resume(runId: string): SimpleOk {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    const reason = run.pause?.reason;
    if (run.status !== 'paused' || (reason !== 'owner' && reason !== 'guard')) {
      return {
        ok: false,
        error:
          run.status === 'paused'
            ? reason === 'gate'
              ? 'This run is waiting for your decision at a gate.'
              : reason === 'budget'
                ? 'This run is out of turns. Stop it, or top it up.'
                : 'A step failed. Retry the step, skip it, or stop the run.'
            : 'This run is not paused.',
      };
    }
    run.status = 'running';
    run.pause = null;
    this.record(run, 'resumed', null);
    this.save(run);
    this.changed();
    if (run.awaitingAdvance) {
      run.awaitingAdvance = false;
      this.drive(run);
    }
    for (const inst of run.instances) if (inst.status === 'queued') this.tryStart(run, inst);
    return { ok: true };
  }

  stop(runId: string, stopCurrent: boolean): SimpleOk {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    if (!isActiveStatus(run)) return { ok: false, error: 'This run already finished.' };
    this.stopRun(run, undefined, stopCurrent);
    return { ok: true };
  }

  stopAll(reason = 'Stopped with Stop all.'): number {
    let n = 0;
    for (const run of [...this.runs.values()]) {
      if (isActiveStatus(run)) {
        this.stopRun(run, reason, true);
        n++;
      }
    }
    return n;
  }

  decideGate(runId: string, decision: GateDecisionInput): SimpleOk {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    const gate = run.gate;
    if (
      !gate ||
      run.status !== 'paused' ||
      (run.pause?.reason !== 'gate' && run.pause?.reason !== 'budget')
    ) {
      return { ok: false, error: 'This run is not waiting at a gate.' };
    }
    if (!gate.allow.includes(decision.kind)) {
      return { ok: false, error: 'That is not one of the choices at this gate.' };
    }
    if (gate.kind === 'budget') {
      this.stopRun(run, 'You stopped the run: it was out of turns.', false);
      return { ok: true };
    }
    const note = (decision.note ?? '').slice(0, MAX_NOTE);
    const inst = run.instances.find((i) => i.seq === gate.seq);
    if (!inst) return { ok: false, error: 'That gate is gone.' };

    const verdict: Record<GateDecisionInput['kind'], GateDecision> = {
      approve: 'approved',
      reject: 'rejected',
      accept: 'accepted',
      send_back: 'sent_back',
      pick: 'picked',
      continue: 'continued',
      stop: 'stopped',
    };
    const value = verdict[decision.kind];
    let picked: { agent: string; branch: string } | undefined;
    if (decision.kind === 'pick') {
      const option = gate.options.find((o) => o.agentId === decision.agentId);
      if (!option) return { ok: false, error: 'Pick one of the versions on the desk.' };
      picked = { agent: option.agentName, branch: option.branch };
      const lane = run.instances.find(
        (i) =>
          i.lane &&
          i.agentId === option.agentId &&
          i.status === 'done' &&
          i.step.name === this.fanoutBefore(run, gate)?.name,
      );
      if (lane)
        run.lastAgent = {
          agentId: lane.agentId,
          name: lane.agentName,
          reply: lane.outputs.reply ?? '',
        };
      if (lane)
        recordAgentStep(
          run.facts,
          lane.step.name,
          [...lane.files],
          lane.outputs.diffStat
            ? lane.outputs.diffStat.added + lane.outputs.diffStat.removed
            : undefined,
        );
    }

    inst.outputs.gate = { decision: value, note };
    if (picked) inst.outputs.picked = picked;
    inst.status = 'done';
    inst.finishedAt = this.now();
    recordGate(run.facts, gate.name, value);
    this.record(run, 'gate_decided', gate.stepId, { decision: value, hasNote: note !== '' });
    run.gate = null;
    run.pause = null;
    run.status = 'running';

    const negative = value === 'rejected' || value === 'sent_back';
    if (value === 'stopped' || (negative && gate.onNegative === 'stop')) {
      run.prevGate = null;
      this.stopRun(
        run,
        value === 'stopped'
          ? `You stopped the run at "${gate.name}".`
          : `You ${value === 'rejected' ? 'rejected' : 'sent back'} "${gate.name}".`,
        false,
      );
      return { ok: true };
    }
    run.prevGate = { decision: value };
    this.save(run);
    this.changed();
    this.completeOp(run);
    return { ok: true };
  }

  canRetry(runId: string): CanRetryResult {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    if (run.status !== 'paused' || run.pause?.reason !== 'step_failed') {
      return { ok: false, error: 'There is no failed step to retry.' };
    }
    const failed = this.failedInstances(run);
    const first = failed[0];
    if (!first) return { ok: false, error: 'There is no failed step to retry.' };
    for (const inst of failed) {
      if (inst.agentId !== '' && !this.options.agents.get(inst.agentId)) {
        return { ok: false, error: `${inst.agentName} was removed from the office.` };
      }
    }
    const turns = failed.filter((i) => i.step.kind === 'agent' || i.step.kind === 'fanout').length;
    return { ok: true, position: first.position, turns };
  }

  retryStep(
    runId: string,
    tickets: readonly UserActionTicket[],
    overrideInstruction?: string,
  ): SimpleOk {
    const check = this.canRetry(runId);
    if (!check.ok) return check;
    if (tickets.length !== check.turns) {
      return { ok: false, error: 'Internal error: one ticket per retried turn is required.' };
    }
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    run.extra.push(...tickets);
    const failed = this.failedInstances(run);
    const op = run.ops[run.pc];
    if (!op || op.kind !== 'step') return { ok: false, error: 'There is no failed step to retry.' };
    if (overrideInstruction !== undefined && op.step.kind !== 'agent') {
      return { ok: false, error: 'Only an agent step has an instruction to edit.' };
    }
    run.status = 'running';
    run.pause = null;
    run.gate = null;
    this.record(run, 'resumed', op.step.id, { retry: true });
    this.save(run);
    run.inFlight = false;
    if (op.step.kind === 'fanout') {
      // Only the failed lanes run again; the lanes that finished keep their results.
      run.pending = new Set();
      run.inFlight = true;
      const lanes = failed.map((inst) => this.newInstance(run, op.step, inst.agentId, true));
      // All of them are pending before the first begins
      for (const next of lanes) {
        next.noFolder = true;
        run.pending.add(next.seq);
      }
      for (const next of lanes) this.beginInstance(run, next);
    } else {
      this.executeStep(run, op.step, overrideInstruction, true);
    }
    this.changed();
    if (!run.inFlight) this.drive(run);
    return { ok: true };
  }

  skipStep(runId: string): SimpleOk {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    if (run.status !== 'paused' || run.pause?.reason !== 'step_failed') {
      return { ok: false, error: 'There is no failed step to skip.' };
    }
    const op = run.ops[run.pc];
    for (const inst of this.failedInstances(run)) {
      inst.status = 'skipped';
      inst.finishedAt = this.now();
      this.record(run, 'step_finished', inst.step.id, { name: inst.step.name, status: 'skipped' });
    }
    run.status = 'running';
    run.pause = null;
    run.prevGate = null;
    void op;
    this.save(run);
    this.changed();
    this.completeOp(run);
    return { ok: true };
  }

  canTopUp(runId: string): { ok: true; turns: number } | { ok: false; error: string } {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    if (run.status !== 'paused' || run.pause?.reason !== 'budget') {
      return { ok: false, error: 'This run is not out of turns.' };
    }
    return { ok: true, turns: Math.max(1, run.worstCase - run.turnsUsed) };
  }

  topUp(runId: string, tickets: readonly UserActionTicket[]): SimpleOk {
    const check = this.canTopUp(runId);
    if (!check.ok) return check;
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    run.extra.push(...tickets);
    run.gate = null;
    run.status = 'running';
    run.pause = null;
    this.record(run, 'resumed', null, { topUp: tickets.length });
    this.save(run);
    this.changed();
    for (const inst of run.instances) if (inst.status === 'queued') this.tryStart(run, inst);
    return { ok: true };
  }

  handleEvent(event: AgentEvent): void {
    if (this.disposed) return;
    switch (event.type) {
      case 'turn_start': {
        // A synchronous start: startTurn() has not returned yet, so learn the turn id from here.
        for (const run of this.runs.values()) {
          for (const inst of run.instances) {
            if (inst.starting && inst.agentId === event.agentId) inst.turnId = event.turnId;
          }
        }
        return;
      }
      case 'file_write': {
        const inst = this.runningInstance(event.agentId, event.turnId);
        if (inst && event.payload.path !== '') inst.files.add(event.payload.path);
        return;
      }
      case 'guard_block': {
        const inst = this.runningInstance(event.agentId, event.turnId);
        if (inst) inst.guardBlocked = true;
        return;
      }
      case 'usage_limit': {
        const inst = this.runningInstance(event.agentId, event.turnId);
        if (inst && event.payload.status === 'rejected') inst.usageLimited = true;
        return;
      }
      case 'turn_end': {
        for (const run of [...this.runs.values()]) {
          for (const inst of run.instances) {
            if (
              inst.status === 'running' &&
              inst.turnId === event.turnId &&
              inst.agentId === event.agentId &&
              (inst.step.kind === 'agent' || inst.step.kind === 'fanout')
            ) {
              this.onTurnEnded(run, inst, event.payload.reason);
            }
          }
        }
        this.scheduleStartNext(event.agentId);
        return;
      }
      default:
        return;
    }
  }

  agentsChanged(agentIds: readonly string[]): void {
    for (const run of [...this.runs.values()]) {
      if (!isActiveStatus(run)) continue;
      const ahead = new Set<string>();
      run.ops.slice(run.pc).forEach((op) => {
        if (op.kind === 'step') for (const id of agentIdsOfStep(op.step)) ahead.add(id);
      });
      for (const inst of run.instances) {
        if (
          inst.agentId !== '' &&
          ['queued', 'handing_off', 'running', 'failed'].includes(inst.status)
        ) {
          ahead.add(inst.agentId);
        }
      }
      const lost = [...ahead].find((id) => !agentIds.includes(id));
      if (lost !== undefined) {
        const name = this.nameOfAgent(lost, run);
        this.stopRun(run, `${name} was removed from the office.`, false);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.startTimers.values()) this.options.scheduler.clearTimeout(timer);
    this.startTimers.clear();
    for (const run of this.runs.values()) {
      run.source.discard();
      run.extra = [];
      run.abort.abort();
      for (const t of run.timers) this.options.scheduler.clearTimeout(t);
      run.timers.clear();
    }
  }

  private drive(run: RunRecord): void {
    for (let guard = 0; guard < 10_000; guard++) {
      if (this.disposed || !isActiveStatus(run)) return;
      if (run.status === 'paused') {
        run.awaitingAdvance = true;
        return;
      }
      if (run.inFlight) return;
      const op = run.ops[run.pc];
      if (!op) {
        this.finishRun(run);
        return;
      }
      this.executeOp(run, op);
    }
    this.stopRun(run, 'This workflow looped too many times without waiting.', false);
  }

  private completeOp(run: RunRecord): void {
    if (!isActiveStatus(run)) return;
    run.inFlight = false;
    run.pending.clear();
    run.pc++;
    this.changed();
    this.drive(run);
  }

  private executeOp(run: RunRecord, op: Op): void {
    switch (op.kind) {
      case 'jump':
        run.pc = op.to;
        return;
      case 'cond': {
        recordUsageLimit(run.facts, this.options.usageLimited?.(run.room) ?? false);
        const holds = this.safeEvaluate(run, op.step.when);
        const inst = this.newInstance(run, op.step, '', false);
        inst.status = 'done';
        inst.startedAt = inst.finishedAt = this.now();
        this.record(run, 'condition', op.step.id, { name: op.step.name, result: holds });
        run.prevGate = null;
        run.pc = holds ? run.pc + 1 : op.elseAt;
        return;
      }
      case 'loop_start': {
        run.lapOf.set(op.step.id, 0);
        recordLoopCount(run.facts, op.step.name, 0);
        const inst = this.newInstance(run, op.step, '', false);
        inst.status = 'running';
        inst.startedAt = this.now();
        inst.outputs.loop = { count: 0 };
        this.record(run, 'step_started', op.step.id, { name: op.step.name, kind: 'loop' });
        run.prevGate = null;
        run.pc++;
        return;
      }
      case 'loop_end': {
        const laps = (run.lapOf.get(op.step.id) ?? 0) + 1;
        run.lapOf.set(op.step.id, laps);
        recordLoopCount(run.facts, op.step.name, laps);
        const loopInst = [...run.instances].reverse().find((i) => i.step.id === op.step.id);
        if (loopInst) loopInst.outputs.loop = { count: laps };
        recordUsageLimit(run.facts, this.options.usageLimited?.(run.room) ?? false);
        const holds = this.safeEvaluate(run, op.step.until);
        this.record(run, 'loop_lap', op.step.id, { name: op.step.name, lap: laps, done: holds });
        run.prevGate = null;
        if (holds) {
          this.finishLoop(run, loopInst, 'done');
          run.pc++;
        } else if (laps < op.step.max) {
          run.pc = op.bodyStart;
        } else {
          this.finishLoop(run, loopInst, 'done');
          this.openGate(run, {
            kind: 'loop_max',
            step: op.step,
            prompt: `"${op.step.name}" ran ${laps} ${laps === 1 ? 'time' : 'times'} (its limit) and the condition still does not hold. Carry on, or stop the run?`,
            allow: ['continue', 'stop'],
            onNegative: 'stop',
          });
        }
        return;
      }
      case 'step':
        this.executeStep(run, op.step);
        return;
    }
  }

  private finishLoop(run: RunRecord, inst: Instance | undefined, status: 'done'): void {
    if (!inst) return;
    inst.status = status;
    inst.finishedAt = this.now();
    this.record(run, 'step_finished', inst.step.id, {
      name: inst.step.name,
      status,
      laps: inst.outputs.loop?.count ?? 0,
    });
  }

  private safeEvaluate(
    run: RunRecord,
    condition: Parameters<typeof evaluateCondition>[0],
  ): boolean {
    try {
      return evaluateCondition(condition, run.facts);
    } catch (error) {
      logError('workflows: a condition could not be evaluated:', error);
      return false;
    }
  }

  private executeStep(
    run: RunRecord,
    step: Step,
    overrideInstruction?: string,
    retrying = false,
  ): void {
    switch (step.kind) {
      case 'agent': {
        const agentId = this.chooseAgent(run, step.agent, step);
        if (agentId === null) {
          const inst = this.newInstance(run, step, '', false);
          this.failInstance(run, inst, 'No agent is available for this step.');
          return;
        }
        const inst = this.newInstance(run, step, agentId, false);
        inst.noFolder = retrying;
        if (overrideInstruction !== undefined) inst.override = overrideInstruction;
        run.pending = new Set([inst.seq]);
        run.inFlight = true;
        run.prevGate = null;
        this.beginInstance(run, inst);
        return;
      }
      case 'fanout': {
        run.pending = new Set();
        run.inFlight = true;
        run.prevGate = null;
        for (const lane of step.lanes) {
          const agentId = lane.mode === 'fixed' ? lane.agentId : '';
          const inst = this.newInstance(run, step, agentId, true);
          run.pending.add(inst.seq);
        }
        for (const inst of run.instances.filter((i) => run.pending.has(i.seq)))
          this.beginInstance(run, inst);
        return;
      }
      case 'check':
        this.executeCheck(run, step);
        return;
      case 'gate': {
        const fan = step.mode === 'pick' ? this.fanoutOptions(run) : [];
        this.openGate(run, {
          kind: step.mode,
          step,
          prompt: this.renderText(run, step.prompt),
          options: fan,
          allow:
            step.mode === 'approve'
              ? ['approve', 'reject', 'stop']
              : step.mode === 'review'
                ? ['accept', 'send_back', 'stop']
                : ['pick', 'stop'],
          onNegative: step.onNegative,
        });
        return;
      }
      case 'wait': {
        const inst = this.newInstance(run, step, '', false);
        inst.status = 'running';
        inst.startedAt = this.now();
        run.inFlight = true;
        run.prevGate = null;
        const ms = waitMs(step.wait, this.now());
        this.record(run, 'step_started', step.id, {
          name: step.name,
          kind: 'wait',
          seconds: Math.round(ms / 1000),
        });
        const timer = this.options.scheduler.setTimeout(() => {
          run.timers.delete(timer);
          if (!isActiveStatus(run) || inst.status !== 'running') return;
          inst.status = 'done';
          inst.finishedAt = this.now();
          this.record(run, 'step_finished', step.id, { name: step.name, status: 'done' });
          this.completeOp(run);
        }, ms);
        run.timers.add(timer);
        this.changed();
        return;
      }
      case 'notify': {
        const inst = this.newInstance(run, step, '', false);
        inst.startedAt = inst.finishedAt = this.now();
        const text = this.renderText(run, step.text);
        try {
          this.options.notify?.({
            runId: run.id,
            workflowName: run.workflowName,
            stepName: step.name,
            channel: step.channel,
            text,
          });
        } catch (error) {
          logError('workflows: a notification failed:', error);
        }
        inst.status = 'done';
        this.record(run, 'notify', step.id, { name: step.name, channel: step.channel });
        run.prevGate = null;
        run.pc++;
        this.save(run);
        this.changed();
        return;
      }
      case 'handoff':
        this.executeRoomHandoff(run, step);
        return;
      case 'stage':
        this.executeStage(run, step);
        return;
      case 'condition':
      case 'loop':
        // Compiled to jumps; never executed as a step.
        run.pc++;
        return;
    }
  }

  private chooseAgent(run: RunRecord, ref: AgentRef, step: Step): string | null {
    if (ref.mode === 'fixed') return ref.agentId === '' ? null : ref.agentId;
    if (ref.mode === 'rotation') {
      if (ref.agentIds.length === 0) return null;
      try {
        const index = takeRotationIndex(
          this.options.db,
          run.workflowId,
          step.id,
          ref.agentIds.length,
        );
        return ref.agentIds[index] ?? ref.agentIds[0] ?? null;
      } catch (error) {
        logError('workflows: could not read the rotation counter:', error);
        return ref.agentIds[0] ?? null;
      }
    }
    return null;
  }

  private newInstance(run: RunRecord, step: Step, agentId: string, lane: boolean): Instance {
    const inst: Instance = {
      seq: run.nextSeq++,
      step,
      position: run.posOf.get(step.id) ?? 0,
      lap: (run.lapOf.get(this.enclosingLoopId(run, step)) ?? 0) + 1,
      agentId,
      agentName: agentId === '' ? '' : this.nameOfAgent(agentId, run),
      status: step.kind === 'agent' || step.kind === 'fanout' ? 'queued' : 'running',
      startedAt: null,
      finishedAt: null,
      turnId: null,
      turns: 0,
      starting: false,
      instruction: null,
      override: null,
      outputs: {},
      files: new Set(),
      guardBlocked: false,
      usageLimited: false,
      error: undefined,
      lane,
      noFolder: false,
    };
    run.instances.push(inst);
    return inst;
  }

  private enclosingLoopId(run: RunRecord, step: Step): string {
    let current = run.flat.find((f) => f.step.id === step.id);
    while (current?.parentId) {
      const parent = run.flat.find((f) => f.step.id === current?.parentId);
      if (!parent) break;
      if (parent.step.kind === 'loop') return parent.step.id;
      current = parent;
    }
    return '';
  }

  private executeRoomHandoff(run: RunRecord, step: HandoffStep): void {
    const target = step.agentId === '' ? undefined : this.options.agents.get(step.agentId);
    const room = this.options.rooms?.().find((r) => r.id === step.room);
    const inst = this.newInstance(run, step, target?.config.id ?? step.agentId, false);
    inst.status = 'running';
    inst.startedAt = this.now();
    run.inFlight = true;
    run.prevGate = null;
    if (!target || target.config.adapter === 'external') {
      this.failInstance(run, inst, 'The agent for this room handoff was removed.');
      return;
    }
    if (!room) {
      this.failInstance(run, inst, 'The room for this handoff is gone.');
      return;
    }
    if ((target.config.roomId ?? null) !== room.id) {
      this.failInstance(run, inst, `${target.config.name} is no longer in ${room.name}.`);
      return;
    }
    this.record(run, 'step_started', step.id, {
      name: step.name,
      kind: 'handoff',
      room: room.name,
      to: target.config.name,
    });
    const from = run.lastAgent;
    if (!from || from.agentId === target.config.id || !this.options.agents.get(from.agentId)) {
      // Nobody to carry it (the first step, or the same agent): the context is simply there.
      this.finishRoomHandoff(run, inst, step);
      return;
    }
    inst.status = 'handing_off';
    const note = this.renderText(run, step.note).trim();
    const started = this.options.handoffs.startWorkflowHandoff(
      {
        fromAgentId: from.agentId,
        toAgentId: target.config.id,
        title: note !== '' ? note : `${run.workflowName}: to ${room.name}`,
        chute: { roomName: room.name },
      },
      (handoffId) => this.onRoomHandoffArrived(run.id, inst.seq, handoffId),
    );
    if (!started.ok) {
      this.failInstance(run, inst, started.error);
      return;
    }
    run.handoffId = started.handoff.id;
    this.record(run, 'handoff', step.id, { from: from.name, to: target.config.name });
    this.save(run);
    this.changed();
  }

  private onRoomHandoffArrived(runId: string, seq: number, handoffId: string): void {
    const run = this.runs.get(runId);
    if (!run || run.handoffId !== handoffId) return;
    const inst = run.instances.find((i) => i.seq === seq);
    if (!inst || inst.status !== 'handing_off' || inst.step.kind !== 'handoff') return;
    this.finishRoomHandoff(run, inst, inst.step);
  }

  private finishRoomHandoff(run: RunRecord, inst: Instance, step: HandoffStep): void {
    this.closeHandoff(run, 'started');
    inst.status = 'done';
    inst.finishedAt = this.now();
    run.deliveredTo = step.agentId;
    this.record(run, 'step_finished', step.id, { name: step.name, status: 'done' });
    this.completeOp(run);
  }

  // Begin an agent instance: a folder run first (unless it is the same agent or a fan-out lane),
  // then queue
  private beginInstance(run: RunRecord, inst: Instance): void {
    const from = run.lastAgent;
    // A Room handoff already put the folder on this agent's desk: no second folder run (used once).
    const delivered = run.deliveredTo === inst.agentId;
    if (!inst.lane) run.deliveredTo = null;
    if (
      !inst.lane &&
      !inst.noFolder &&
      !delivered &&
      from &&
      from.agentId !== inst.agentId &&
      inst.agentId !== ''
    ) {
      inst.status = 'handing_off';
      const started = this.options.handoffs.startWorkflowHandoff(
        {
          fromAgentId: from.agentId,
          toAgentId: inst.agentId,
          title: `${run.workflowName}: step ${inst.position + 1}`,
        },
        (handoffId) => this.onHandoffArrived(run.id, inst.seq, handoffId),
      );
      if (!started.ok) {
        this.stopRun(run, started.error, false);
        return;
      }
      run.handoffId = started.handoff.id;
      this.record(run, 'handoff', inst.step.id, { from: from.name, to: inst.agentName });
      this.save(run);
      this.changed();
      return;
    }
    inst.status = 'queued';
    this.save(run);
    this.changed();
    // Same agent twice in a row (no run): carry on once its previous turn's end has settled
    if (from && from.agentId === inst.agentId) this.scheduleStartNext(inst.agentId);
    else this.tryStart(run, inst);
  }

  private onHandoffArrived(runId: string, seq: number, handoffId: string): void {
    const run = this.runs.get(runId);
    if (!run || run.handoffId !== handoffId) return;
    const inst = run.instances.find((i) => i.seq === seq);
    if (!inst || inst.status !== 'handing_off') return;
    inst.status = 'queued';
    this.save(run);
    this.changed();
    this.tryStart(run, inst);
  }

  private tryStart(run: RunRecord, inst: Instance): void {
    if (this.disposed || run.status !== 'running') return;
    if (inst.status !== 'queued') return;
    const agent = this.options.agents.get(inst.agentId);
    if (!agent) {
      this.stopRun(run, `${inst.agentName} was removed from the office.`, false);
      return;
    }
    if (agent.busy) return;
    if (run.kind === 'armed' && this.options.usageLimited?.(run.room)) {
      this.park(
        run,
        'usage_limit',
        'The room shows "usage limit reached", so this armed run is waiting. Resume it when the limit is over.',
      );
      return;
    }
    const ticket = this.takeTicket(run);
    if (!ticket.ok) {
      this.park(run, 'budget', ticket.message);
      this.options.onBudgetReached?.(run.workflowId, ticket.reason);
      return;
    }

    const text = this.renderInstruction(run, inst);
    inst.status = 'running';
    inst.starting = true;
    inst.instruction = text;
    inst.startedAt = this.now();
    run.turnsUsed++;
    const result = this.options.agents.startTurn(inst.agentId, text, ticket.ticket);
    inst.starting = false;
    if (!result.ok) {
      inst.instruction = null;
      this.failInstance(run, inst, result.error);
      return;
    }
    inst.turnId ??= result.turnId;
    inst.turns = 1;
    run.agentStarts++;
    this.closeHandoff(run, 'started');
    this.record(run, 'turn_started', inst.step.id, {
      name: inst.step.name,
      agent: inst.agentName,
      lap: inst.lap,
    });
    this.save(run);
    this.changed();
  }

  private takeTicket(
    run: RunRecord,
  ):
    | { ok: true; ticket: UserActionTicket }
    | { ok: false; reason: NoTicketReason; message: string } {
    const own = run.extra.shift();
    if (own) return { ok: true, ticket: own };
    return run.source.take(run.id);
  }

  // Park the run at an user gate because no ticket can be drawn (budget) or the room is out of
  // limit
  private park(run: RunRecord, reason: 'budget' | 'usage_limit', message: string): void {
    if (run.status !== 'running') return;
    run.status = 'paused';
    if (reason === 'budget') {
      run.pause = { reason: 'budget', message };
      run.gate = {
        seq: 0,
        kind: 'budget',
        stepId: '',
        name: 'budget',
        prompt: message,
        options: [],
        allow: ['stop'],
        onNegative: 'stop',
      };
      this.record(run, 'budget', null, { message });
    } else {
      run.pause = { reason: 'owner', message };
    }
    this.save(run);
    this.changed();
  }

  private onTurnEnded(run: RunRecord, inst: Instance, reason: TurnEndReason): void {
    inst.outputs.reply = this.collectReply(inst.agentId, inst.turnId);
    const files = [...inst.files].sort();
    inst.outputs.filesChanged = files;
    inst.outputs.diffStat = { files: files.length, added: 0, removed: 0 };
    inst.finishedAt = this.now();
    this.record(run, 'step_finished', inst.step.id, {
      name: inst.step.name,
      status: reason === 'done' ? 'done' : 'failed',
      reason,
    });

    if (run.status === 'stopped') {
      // The user stopped the run while this turn was still going: just record how it ended.
      inst.status = reason === 'done' ? 'done' : 'failed';
      this.save(run);
      this.changed();
      return;
    }
    if (reason !== 'done') {
      this.failInstance(run, inst, failureText(reason), true);
      return;
    }
    inst.status = 'done';
    inst.error = undefined;
    recordFailed(run.facts, inst.step.name, false);
    recordGuardBlocked(run.facts, inst.step.name, inst.guardBlocked);
    if (inst.usageLimited) recordUsageLimit(run.facts, true);
    void this.finalizeAgent(run, inst);
  }

  private async finalizeAgent(run: RunRecord, inst: Instance): Promise<void> {
    try {
      const files = inst.outputs.filesChanged ?? [];
      const provider = this.options.facts;
      if (provider?.diff && inst.turnId && files.length > 0) {
        const d = await provider.diff(inst.agentId, inst.turnId, files);
        if (d) {
          inst.outputs.diff = d.diff;
          inst.outputs.diffStat = { files: d.files, added: d.added, removed: d.removed };
        }
      }
      if (inst.lane) {
        const agent = this.options.agents.get(inst.agentId);
        const workspace = agent?.config.workspacePath ?? run.room;
        if (provider?.branch) {
          const branch = await provider.branch(workspace);
          if (branch) inst.outputs.picked = { agent: inst.agentName, branch };
        }
        const fan = inst.step.kind === 'fanout' ? inst.step : null;
        if (fan && fan.check !== null) {
          const result = await this.runCheckFor(run, fan.check, workspace, 600);
          if (result.ok)
            inst.outputs.check = {
              exitCode: result.exitCode,
              passed: result.passed,
              tail: result.tail,
            };
        }
      }
    } catch (error) {
      logError('workflows: could not collect the facts of a finished turn:', error);
    }
    if (!isActiveStatus(run) || run.status === 'stopped') return;
    const stat = inst.outputs.diffStat;
    if (!inst.lane) {
      recordAgentStep(
        run.facts,
        inst.step.name,
        inst.outputs.filesChanged ?? [],
        stat ? stat.added + stat.removed : undefined,
      );
      run.lastAgent = {
        agentId: inst.agentId,
        name: inst.agentName,
        reply: inst.outputs.reply ?? '',
      };
    }
    this.afterInstance(run, inst);
  }

  private afterInstance(run: RunRecord, inst: Instance): void {
    run.pending.delete(inst.seq);
    this.save(run);
    this.changed();
    if (run.pending.size > 0) return;
    const step = inst.step;
    if (step.kind === 'fanout') {
      const lanes = run.instances.filter(
        (i) => i.step.id === step.id && i.lap === inst.lap && i.lane,
      );
      const latest = latestPerAgent(lanes);
      if (!latest.some((l) => l.status === 'done')) {
        // Every lane failed: nothing to pick from
        const first = latest[0];
        if (first) this.failInstance(run, first, first.error ?? 'Every lane failed.', true);
        return;
      }
      const last = latest.find((l) => l.status === 'done');
      if (last)
        run.lastAgent = {
          agentId: last.agentId,
          name: last.agentName,
          reply: last.outputs.reply ?? '',
        };
    }
    // A guard block is a readable fact and pauses the run by default, unless a Condition handles it
    // next
    const blocked = run.instances.some(
      (i) => i.step.id === step.id && i.guardBlocked && i.lap === inst.lap,
    );
    if (blocked && !this.nextOpReadsGuard(run)) {
      run.status = 'paused';
      run.pause = {
        reason: 'guard',
        message: `A guard rule blocked something during "${step.name}". Resume to carry on, or stop the run.`,
      };
      this.record(run, 'guard', step.id, { name: step.name });
      run.pc++;
      run.inFlight = false;
      run.pending.clear();
      run.awaitingAdvance = true;
      this.save(run);
      this.changed();
      return;
    }
    this.completeOp(run);
  }

  private nextOpReadsGuard(run: RunRecord): boolean {
    const next = run.ops[run.pc + 1];
    return next?.kind === 'cond' && next.step.when.fact === 'guard.blocked';
  }

  private failInstance(run: RunRecord, inst: Instance, message: string, fromTurn = false): void {
    inst.status = 'failed';
    inst.error = message;
    inst.finishedAt = this.now();
    recordFailed(run.facts, inst.step.name, true);
    this.closeHandoff(run, 'failed');
    if (!isActiveStatus(run) || run.status === 'stopped') return;
    // A fan-out waits for the other lanes before deciding what the failure means
    if (inst.step.kind === 'fanout') {
      run.pending.delete(inst.seq);
      if (run.pending.size > 0) {
        this.save(run);
        this.changed();
        return;
      }
      const lanes = latestPerAgent(
        run.instances.filter((i) => i.step.id === inst.step.id && i.lane),
      );
      if (lanes.some((l) => l.status === 'done')) {
        this.afterInstance(run, lanes.find((l) => l.status === 'done') ?? inst);
        return;
      }
    }
    run.inFlight = true;
    run.status = 'paused';
    run.pause = {
      reason: 'step_failed',
      message: fromTurn
        ? `Step ${inst.position + 1} (${inst.agentName || inst.step.name}) ${message}.`
        : `Step ${inst.position + 1} (${inst.agentName || inst.step.name}) could not ${inst.step.kind === 'agent' || inst.step.kind === 'fanout' ? 'start' : 'run'}: ${message}`,
    };
    this.record(run, 'step_finished', inst.step.id, {
      name: inst.step.name,
      status: 'failed',
      error: message,
    });
    this.record(run, 'paused', inst.step.id, { reason: 'step_failed' });
    this.save(run);
    this.changed();
  }

  private failedInstances(run: RunRecord): Instance[] {
    const op = run.ops[run.pc];
    if (!op || op.kind !== 'step') return [];
    const mine = run.instances.filter(
      (i) =>
        i.step.id === op.step.id &&
        i.lap === (run.lapOf.get(this.enclosingLoopId(run, op.step)) ?? 0) + 1,
    );
    if (op.step.kind === 'fanout') {
      return latestPerAgent(mine.filter((i) => i.lane)).filter((i) => i.status === 'failed');
    }
    const last = mine.at(-1);
    return last && last.status === 'failed' ? [last] : [];
  }

  private executeCheck(run: RunRecord, step: CheckStep): void {
    const inst = this.newInstance(run, step, '', false);
    inst.status = 'running';
    inst.startedAt = this.now();
    run.pending = new Set([inst.seq]);
    run.inFlight = true;
    run.prevGate = null;
    this.record(run, 'step_started', step.id, { name: step.name, kind: 'check' });
    this.changed();
    void this.runCheckFor(run, step.command, run.room, step.timeoutSeconds).then((result) => {
      if (!isActiveStatus(run) || inst.status !== 'running') return;
      inst.finishedAt = this.now();
      if (!result.ok) {
        if (result.blocked) {
          inst.guardBlocked = true;
          recordGuardBlocked(run.facts, step.name, true);
        }
        this.failInstance(run, inst, result.error);
        return;
      }
      inst.outputs.check = { exitCode: result.exitCode, passed: result.passed, tail: result.tail };
      recordCheck(run.facts, step.name, result.exitCode, result.passed);
      this.record(run, 'check', step.id, {
        name: step.name,
        exitCode: result.exitCode,
        passed: result.passed,
      });
      if (step.expect === 'pass' && !result.passed) {
        this.failInstance(run, inst, `The check did not pass (exit code ${result.exitCode}).`);
        return;
      }
      if (step.expect === 'fail' && result.passed) {
        this.failInstance(run, inst, 'The check passed, but it was expected to fail.');
        return;
      }
      inst.status = 'done';
      recordFailed(run.facts, step.name, false);
      this.record(run, 'step_finished', step.id, { name: step.name, status: 'done' });
      this.save(run);
      this.afterInstance(run, inst);
    });
  }

  private async runCheckFor(
    run: RunRecord,
    stepCommand: string,
    workspace: string,
    timeoutSeconds: number,
  ): Promise<CheckOutcome> {
    const room = this.options.room?.(workspace);
    if (!room) {
      return { ok: false, error: 'Checks are not set up for this room.', blocked: false };
    }
    const resolved = resolveCheckCommand(
      stepCommand,
      allowedCheckCommands(
        { checkCommands: { [workspace]: room.allowed }, testCommand: room.testCommand },
        workspace,
      ),
      room.testCommand,
    );
    if (!resolved.ok) return { ok: false, error: resolved.error, blocked: false };
    const verdict = this.options.guard?.(resolved.command, workspace);
    if (verdict && verdict.action !== 'none') {
      return {
        ok: false,
        error:
          verdict.action === 'block'
            ? `A guard rule blocked "${resolved.command}": ${verdict.reason || 'blocked by a guard rule'}`
            : `A guard rule asks for your approval before "${resolved.command}" runs, which an unattended check cannot get.`,
        blocked: true,
      };
    }
    try {
      const result = await (this.options.runCheck ?? runCheckCommand)({
        command: resolved.command,
        cwd: workspace,
        timeoutMs: Math.max(1, timeoutSeconds) * 1000,
        signal: run.abort.signal,
      });
      return result.ok
        ? { ok: true, exitCode: result.exitCode, passed: result.passed, tail: result.tail }
        : { ok: false, error: result.error, blocked: false };
    } catch (error) {
      return { ok: false, error: `The check failed to run: ${errorText(error)}`, blocked: false };
    }
  }

  private openGate(
    run: RunRecord,
    gate: {
      kind: GateKind;
      step: Step;
      prompt: string;
      options?: PickOption[];
      allow: GateDecisionInput['kind'][];
      onNegative: 'stop' | 'continue';
    },
  ): void {
    const inst = this.newInstance(
      run,
      gate.step.kind === 'loop' ? { ...gate.step, name: gate.step.name } : gate.step,
      '',
      false,
    );
    inst.status = 'waiting_owner';
    inst.startedAt = this.now();
    run.inFlight = true;
    run.status = 'paused';
    run.pause = { reason: 'gate', message: gate.prompt || 'Waiting for your decision.' };
    run.gate = {
      seq: inst.seq,
      kind: gate.kind,
      stepId: gate.step.id,
      name: gate.step.name,
      prompt: gate.prompt,
      options: gate.options ?? [],
      allow: gate.allow,
      onNegative: gate.onNegative,
    };
    this.record(run, 'gate_opened', gate.step.id, { name: gate.step.name, kind: gate.kind });
    this.save(run);
    this.changed();
  }

  private fanoutBefore(run: RunRecord, gate: OpenGate): (Step & { kind: 'fanout' }) | undefined {
    const index = run.ops.findIndex((o) => o.kind === 'step' && o.step.id === gate.stepId);
    const prev = run.ops[index - 1];
    return prev?.kind === 'step' && prev.step.kind === 'fanout' ? prev.step : undefined;
  }

  private fanoutOptions(run: RunRecord): PickOption[] {
    const prev = run.ops[run.pc - 1];
    if (prev?.kind !== 'step' || prev.step.kind !== 'fanout') return [];
    const lanes = latestPerAgent(run.instances.filter((i) => i.step.id === prev.step.id && i.lane));
    return lanes
      .filter((l) => l.status === 'done')
      .map((l) => {
        const stat = l.outputs.diffStat ?? { files: 0, added: 0, removed: 0 };
        return {
          agentId: l.agentId,
          agentName: l.agentName,
          branch: l.outputs.picked?.branch ?? '',
          check: l.outputs.check
            ? { passed: l.outputs.check.passed, exitCode: l.outputs.check.exitCode }
            : null,
          filesChanged: l.outputs.filesChanged ?? [],
          added: stat.added,
          removed: stat.removed,
          durationMs:
            l.startedAt !== null && l.finishedAt !== null
              ? Math.max(0, l.finishedAt - l.startedAt)
              : 0,
        };
      });
  }

  private executeStage(run: RunRecord, step: Extract<Step, { kind: 'stage' }>): void {
    const inst = this.newInstance(run, step, '', false);
    inst.startedAt = this.now();
    const gate = run.prevGate;
    if (!gate || (gate.decision !== 'approved' && gate.decision !== 'accepted')) {
      inst.status = 'skipped';
      inst.finishedAt = this.now();
      inst.error = 'Skipped: the gate before it was not approved.';
      this.record(run, 'step_finished', step.id, { name: step.name, status: 'skipped' });
      run.prevGate = null;
      run.pc++;
      return;
    }
    if (!EXECUTABLE_STAGE_ACTIONS.includes(step.action) || !this.options.stage) {
      run.inFlight = true;
      this.failInstance(
        run,
        inst,
        `"${step.action.replace('_', ' ')}" needs an integration that is not available yet.`,
      );
      return;
    }
    inst.status = 'running';
    run.inFlight = true;
    run.pending = new Set([inst.seq]);
    // (the user's yes stays valid for this step until it has worked: a retry after a git error
    // needs it again)
    this.record(run, 'step_started', step.id, {
      name: step.name,
      kind: 'stage',
      action: step.action,
    });
    const text = this.renderText(run, step.text);
    void this.options
      .stage({ action: step.action, text, workspace: run.room, runId: run.id })
      .then((result) => {
        if (!isActiveStatus(run) || inst.status !== 'running') return;
        inst.finishedAt = this.now();
        if (!result.ok) {
          this.failInstance(run, inst, result.error);
          return;
        }
        inst.status = 'done';
        run.prevGate = null;
        this.record(run, 'step_finished', step.id, {
          name: step.name,
          status: 'done',
          detail: result.detail,
        });
        this.afterInstance(run, inst);
      })
      .catch((error: unknown) => {
        if (isActiveStatus(run) && inst.status === 'running')
          this.failInstance(run, inst, errorText(error));
      });
    this.changed();
  }

  private finishRun(run: RunRecord): void {
    if (!isActiveStatus(run)) return;
    run.status = 'done';
    run.pause = null;
    run.finishedAt = this.now();
    run.inFlight = false;
    this.closeHandoff(run, 'started');
    run.source.discard();
    run.extra = [];
    this.record(run, 'run_finished', null, { status: 'done', turns: run.turnsUsed });
    this.save(run);
    this.prune();
    this.changed();
    this.finished(run);
  }

  private stopRun(run: RunRecord, error: string | undefined, stopCurrent: boolean): void {
    if (!isActiveStatus(run)) return;
    run.status = 'stopped';
    run.pause = null;
    run.finishedAt = this.now();
    run.error = error;
    run.awaitingAdvance = false;
    run.inFlight = false;
    run.gate = null;
    this.closeHandoff(run, 'cancelled');
    run.source.discard(); // discard every ticket that is left
    run.extra = [];
    run.abort.abort();
    for (const t of run.timers) this.options.scheduler.clearTimeout(t);
    run.timers.clear();
    for (const inst of run.instances) {
      if (
        inst.status === 'waiting' ||
        inst.status === 'queued' ||
        inst.status === 'handing_off' ||
        inst.status === 'waiting_owner'
      ) {
        inst.status = 'skipped';
      } else if (
        inst.status === 'running' &&
        (inst.step.kind === 'check' ||
          inst.step.kind === 'wait' ||
          inst.step.kind === 'stage' ||
          inst.step.kind === 'loop')
      ) {
        inst.status = 'failed';
        inst.error = 'The run was stopped.';
      } else if (inst.status === 'running' && stopCurrent && inst.agentId !== '') {
        this.options.agents.stop(inst.agentId);
      }
    }
    this.record(run, 'run_finished', null, {
      status: 'stopped',
      reason: error ?? 'stopped by you',
      turns: run.turnsUsed,
    });
    this.save(run);
    this.prune();
    this.changed();
    this.finished(run);
  }

  private finished(run: RunRecord): void {
    try {
      this.options.onRunFinished?.(this.view(run));
    } catch (error) {
      logError('workflows: run-finished hook failed:', error);
    }
  }

  private closeHandoff(run: RunRecord, status: 'started' | 'cancelled' | 'failed'): void {
    if (run.handoffId === null) return;
    const id = run.handoffId;
    run.handoffId = null;
    try {
      this.options.handoffs.finishWorkflowHandoff(id, status);
    } catch (error) {
      logError('workflows: could not close the handoff:', error);
    }
  }

  // A turn ended: shortly afterwards a queued step for that agent may start (oldest run first).
  private scheduleStartNext(agentId: string): void {
    const waiting = [...this.runs.values()].some((r) =>
      r.instances.some((i) => i.status === 'queued' && i.agentId === agentId),
    );
    if (!waiting || this.startTimers.has(agentId)) return;
    this.startTimers.set(
      agentId,
      this.options.scheduler.setTimeout(() => {
        this.startTimers.delete(agentId);
        this.startQueued(agentId);
      }, STEP_START_DELAY_MS),
    );
  }

  private startQueued(agentId: string): void {
    if (this.disposed) return;
    const runs = [...this.runs.values()].sort((a, b) => a.startedAt - b.startedAt);
    for (const run of runs) {
      for (const inst of run.instances) {
        if (inst.status === 'queued' && inst.agentId === agentId) this.tryStart(run, inst);
      }
    }
  }

  private runningInstance(agentId: string, turnId: string): Instance | undefined {
    for (const run of this.runs.values()) {
      if (!isActiveStatus(run)) continue;
      const inst = run.instances.find(
        (i) => i.agentId === agentId && i.turnId === turnId && i.status === 'running',
      );
      if (inst) return inst;
    }
    return undefined;
  }

  private values(run: RunRecord, position: number): Record<string, string> {
    const entries: ContextEntry[] = [];
    const lastByStep = new Map<string, Instance>();
    for (const inst of run.instances) {
      if (inst.status === 'done') lastByStep.set(inst.step.id, inst);
    }
    for (const inst of run.instances) {
      if (lastByStep.get(inst.step.id) === inst)
        entries.push({ name: inst.step.name, kind: inst.step.kind, outputs: inst.outputs });
    }
    const last = run.lastAgent;
    return templateValues({
      input: run.input,
      previousResult: last?.reply ?? '',
      previousAgent: last?.name ?? '',
      stepNumber: position + 1,
      date: localDate(this.now()),
      recap: this.safeRecap(),
      run: { id: run.id, input: run.input, startedAt: new Date(run.startedAt).toISOString() },
      roomName: roomName(run.room),
      trigger: run.trigger,
      entries,
    });
  }

  private safeRecap(): string {
    try {
      return this.options.recap?.() ?? '';
    } catch {
      return '';
    }
  }

  private renderInstruction(run: RunRecord, inst: Instance): string {
    const step = inst.step;
    const template =
      inst.override !== null && inst.override.trim() !== ''
        ? inst.override
        : step.kind === 'agent' || step.kind === 'fanout'
          ? step.instruction.trim() !== ''
            ? step.instruction
            : !run.lastAgent
              ? DEFAULT_FIRST_TEMPLATE
              : DEFAULT_NEXT_TEMPLATE
          : '';
    return renderTemplate(template, this.values(run, inst.position));
  }

  private renderText(run: RunRecord, template: string): string {
    const at = run.ops[run.pc];
    const position = at?.kind === 'step' ? (run.posOf.get(at.step.id) ?? 0) : 0;
    return renderTemplate(template, this.values(run, position), { untrustedNote: false });
  }

  private collectReply(agentId: string, turnId: string | null): string {
    const messages = this.options.agents.get(agentId)?.messages ?? [];
    const start = turnId === null ? -1 : messages.findIndex((m) => m.id === `${turnId}:user`);
    if (start < 0) return '';
    return messages
      .slice(start + 1)
      .filter((m) => m.role === 'assistant')
      .map((m) => m.text.trim())
      .filter((t) => t !== '')
      .join('\n\n');
  }

  private nameOfAgent(agentId: string, run?: RunRecord): string {
    const live = this.options.agents.get(agentId)?.config.name;
    if (live) return live;
    const known = run?.instances.find((i) => i.agentId === agentId && i.agentName !== '');
    return known?.agentName ?? 'agent';
  }

  private view(run: RunRecord): WorkflowRunView {
    const active = isActiveStatus(run);
    const upstreamAll: UpstreamStep[] = run.flat.map((f) => ({
      name: f.step.name,
      kind: f.step.kind,
      ...(f.step.kind === 'gate' ? { gateMode: f.step.mode } : {}),
    }));
    const steps: WorkflowRunStepView[] = run.flat.map((f) => {
      const mine = run.instances.filter((i) => i.step.id === f.step.id);
      const latest = mine.at(-1);
      const lanes = f.step.kind === 'fanout' ? latestPerAgent(mine.filter((i) => i.lane)) : [];
      let status: WorkflowStepStatus = latest?.status ?? 'waiting';
      if (f.step.kind === 'fanout' && lanes.length > 0) status = fanStatus(lanes);
      if (!latest && !active) status = 'skipped';
      const agentId = latest?.agentId ?? firstAgentId(f.step);
      const instruction =
        latest?.instruction ??
        (f.step.kind === 'agent' || f.step.kind === 'fanout'
          ? this.previewInstruction(run, f.step, f.position, upstreamAll)
          : '');
      const reply = latest?.outputs.reply ?? '';
      const error = latest?.error ?? lanes.find((l) => l.error)?.error;
      const check = latest?.outputs.check;
      return {
        position: f.position,
        stepId: f.step.id,
        name: f.step.name,
        kind: f.step.kind,
        depth: f.depth,
        agentId,
        agentName: agentId === '' ? '' : this.nameOfAgent(agentId, run),
        status,
        turnId: latest?.turnId ?? null,
        runs: mine.filter((i) => !i.lane).length || lanes.length,
        instruction,
        instructionFinal: latest?.instruction !== undefined && latest.instruction !== null,
        resultExcerpt: clip(reply, RESULT_EXCERPT_CHARS),
        ...(check ? { check } : {}),
        ...(error !== undefined ? { error } : {}),
      };
    });
    const currentOp = run.ops[run.pc];
    const currentStep = !active
      ? null
      : currentOp
        ? currentOp.kind === 'step' ||
          currentOp.kind === 'cond' ||
          currentOp.kind === 'loop_start' ||
          currentOp.kind === 'loop_end'
          ? (run.posOf.get(currentOp.step.id) ?? 0)
          : (run.posOf.get(nextStepId(run) ?? '') ?? 0)
        : Math.max(0, run.flat.length - 1);
    const timeline: WorkflowTimelineEntry[] = run.instances.map((i) => ({
      seq: i.seq,
      stepId: i.step.id,
      name: i.step.name,
      kind: i.step.kind as StepKind,
      position: i.position,
      lap: i.lap,
      agentId: i.agentId,
      status: i.status,
      startedAt: i.startedAt,
      finishedAt: i.finishedAt,
      turnId: i.turnId,
      turns: i.turns,
      outputs: publicOutputs(i.outputs),
      ...(i.error !== undefined ? { error: i.error } : {}),
    }));
    const gate: WorkflowGateView | null = run.gate
      ? {
          stepId: run.gate.stepId,
          name: run.gate.name,
          kind: run.gate.kind,
          prompt: run.gate.prompt,
          options: run.gate.options,
          allow: run.gate.allow,
        }
      : null;
    return {
      id: run.id,
      workflowId: run.workflowId,
      workflowName: run.workflowName,
      status: run.status,
      pause: run.pause,
      input: run.input,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      ...(run.error !== undefined ? { error: run.error } : {}),
      currentStep,
      steps,
      canRetry: run.status === 'paused' && run.pause?.reason === 'step_failed',
      kind: run.kind,
      grantId: run.grantId,
      triggerEventId: run.triggerEventId,
      turnsUsed: run.turnsUsed,
      worstCaseTurns: run.worstCase,
      turnBudget: run.turnsUsed + run.extra.length + run.source.remaining(run.id),
      gate,
      timeline,
    };
  }

  private previewInstruction(
    run: RunRecord,
    step: Extract<Step, { kind: 'agent' | 'fanout' }>,
    position: number,
    upstreamAll: readonly UpstreamStep[],
  ): string {
    let prev: { position: number; name: string } | null = null;
    for (let i = position - 1; i >= 0 && prev === null; i--) {
      const earlier = run.flat[i]?.step;
      if (earlier && (earlier.kind === 'agent' || earlier.kind === 'fanout')) {
        const id = firstAgentId(earlier);
        prev = { position: i, name: id === '' ? earlier.name : this.nameOfAgent(id, run) };
      }
    }
    const placeholders = placeholderValues(upstreamAll.slice(0, position), {
      input: run.input,
      today: localDate(this.now()),
      room: roomName(run.room),
      previousAgent: prev?.name ?? '',
      stepNumber: position + 1,
      previousName: prev?.name ?? null,
    });
    const values = { ...placeholders, ...this.values(run, position) };
    values.previousAgent = run.lastAgent?.name ?? prev?.name ?? '';
    values.previousResult = run.lastAgent
      ? run.lastAgent.reply
      : prev
        ? `(result of step ${prev.position + 1})`
        : '';
    const template =
      step.instruction.trim() !== ''
        ? step.instruction
        : !run.lastAgent && prev === null
          ? DEFAULT_FIRST_TEMPLATE
          : DEFAULT_NEXT_TEMPLATE;
    return renderTemplate(template, values, { untrustedNote: false });
  }

  private record(
    run: RunRecord,
    type: RunEventType,
    stepId: string | null,
    data: RunEventData = {},
  ): void {
    try {
      appendRunEvent(this.options.db, run.id, this.now(), type, stepId, data);
    } catch (error) {
      logError('workflows: could not record a run event:', error);
    }
  }

  private save(run: RunRecord): void {
    try {
      updateRun(this.options.db, {
        id: run.id,
        status: run.status,
        finishedAt: run.finishedAt,
        error: run.error ?? null,
        turnsUsed: run.turnsUsed,
      });
    } catch (error) {
      logError('workflows: could not save the run:', error);
    }
  }

  private loadWorkflow(workflowId: string): Workflow | null {
    try {
      return getWorkflow(this.options.db, workflowId);
    } catch (error) {
      logError('workflows: could not read the workflow:', error);
      return null;
    }
  }

  private agentList(): {
    id: string;
    name: string;
    workspacePath: string;
    roomId: string | null;
  }[] {
    // Terminal sessions can never be a workflow step: nothing can be sent to them.
    return this.options.agents
      .list()
      .filter((a) => a.config.adapter !== 'external')
      .map((a) => ({
        id: a.config.id,
        name: a.config.name,
        workspacePath: a.config.workspacePath,
        roomId: a.config.roomId ?? null,
      }));
  }

  private roomOf(workflow: Workflow): string {
    return resolveRoom(workflow, this.agentList());
  }

  private blockerFor(workflow: Workflow): string | null {
    const agents = this.agentList();
    const room = this.roomOf(workflow);
    const roomSettings = this.options.room?.(room);
    const issues = validateWorkflow(workflow, {
      agentIds: agents.map((a) => a.id),
      workspaceOf: (id) => agents.find((a) => a.id === id)?.workspacePath,
      ...(this.options.rooms
        ? {
            rooms: this.options.rooms(),
            roomOf: (id: string) => agents.find((a) => a.id === id)?.roomId,
          }
        : {}),
      ...(roomSettings
        ? {
            allowedChecks: allowedCheckCommands(
              {
                checkCommands: { [room]: roomSettings.allowed },
                testCommand: roomSettings.testCommand,
              },
              room,
            ),
          }
        : {}),
    });
    const error = issues.find((i) => i.severity === 'error');
    if (hasErrors(issues) && error) return error.message;
    const unavailable = needsUnavailableFeature(issues);
    if (unavailable) return unavailable.message;
    // A Check with no way to run is caught now, not in the middle of a run.
    for (const { step } of flattenSteps(workflow.steps)) {
      if (step.kind === 'check' || (step.kind === 'fanout' && step.check !== null)) {
        if (!roomSettings) return 'Checks are not set up for this room.';
        const command = step.kind === 'check' ? step.command : (step.check ?? '');
        const resolved = resolveCheckCommand(
          command,
          allowedCheckCommands(
            {
              checkCommands: { [room]: roomSettings.allowed },
              testCommand: roomSettings.testCommand,
            },
            room,
          ),
          roomSettings.testCommand,
        );
        if (!resolved.ok) return `Step "${step.name}": ${resolved.error}`;
      }
    }
    return null;
  }

  private changed(): void {
    try {
      this.options.onChanged(this.list());
    } catch (error) {
      logError('workflows: broadcast failed:', error);
    }
  }

  private prune(): void {
    const finished = [...this.runs.values()]
      .filter((r) => !isActiveStatus(r))
      .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
    for (const run of finished.slice(0, Math.max(0, finished.length - MAX_FINISHED_RUNS))) {
      this.runs.delete(run.id);
    }
  }
}

function isActiveStatus(run: { status: WorkflowRunStatus }): boolean {
  return isActiveRun(run);
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function failureText(reason: TurnEndReason): string {
  switch (reason) {
    case 'error':
      return 'ended with an error';
    case 'denied':
      return 'ended because a request was denied';
    case 'stopped':
      return 'was stopped';
    case 'done':
      return 'finished';
  }
}

function agentIdsOfStep(step: Step): string[] {
  if (step.kind === 'agent')
    return step.agent.mode === 'fixed'
      ? [step.agent.agentId]
      : step.agent.mode === 'rotation'
        ? step.agent.agentIds
        : [];
  if (step.kind === 'fanout')
    return step.lanes.flatMap((l) => (l.mode === 'fixed' ? [l.agentId] : []));
  return [];
}

function firstAgentId(step: Step): string {
  const ids = agentIdsOfStep(step);
  return ids.length === 1 ? (ids[0] ?? '') : '';
}

function latestPerAgent(instances: readonly Instance[]): Instance[] {
  const map = new Map<string, Instance>();
  for (const inst of instances) map.set(inst.agentId, inst);
  return [...map.values()];
}

function fanStatus(lanes: readonly Instance[]): WorkflowStepStatus {
  if (lanes.some((l) => l.status === 'running')) return 'running';
  if (lanes.some((l) => l.status === 'handing_off' || l.status === 'queued')) return 'queued';
  if (lanes.some((l) => l.status === 'done')) return 'done';
  if (lanes.every((l) => l.status === 'failed')) return 'failed';
  return lanes[0]?.status ?? 'waiting';
}

function nextStepId(run: RunRecord): string | null {
  for (let i = run.pc; i < run.ops.length; i++) {
    const op = run.ops[i];
    if (op && op.kind !== 'jump') return op.step.id;
  }
  return null;
}

function publicOutputs(o: StepOutputs): StepOutputs {
  const { reply, diff, ...rest } = o;
  return {
    ...rest,
    ...(reply !== undefined ? { reply: clip(reply, RESULT_EXCERPT_CHARS) } : {}),
    ...(diff !== undefined ? { diff: clip(diff, 2000) } : {}),
  };
}

const pad2 = (n: number) => String(n).padStart(2, '0');
function localDate(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function waitMs(wait: Extract<Step, { kind: 'wait' }>['wait'], now: number): number {
  const cap = MAX_WAIT_SECONDS * 1000;
  if (wait.mode === 'delay') return Math.min(cap, Math.max(1000, Math.round(wait.seconds * 1000)));
  const [h, m] = wait.time.split(':').map(Number);
  const at = new Date(now);
  at.setHours(h ?? 0, m ?? 0, 0, 0);
  if (at.getTime() <= now) at.setDate(at.getDate() + 1);
  return Math.min(cap, at.getTime() - now);
}

export { diffStatText };
