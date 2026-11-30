import { conditionProblem, CONDITION_FACTS, type Condition } from './workflowFacts';
import {
  availableVariables,
  stepOutputs,
  unknownVariables,
  MAX_INSERT_CHARS,
  type UpstreamStep,
} from './workflowTemplate';
import {
  MANUAL_TRIGGER,
  MIN_SCHEDULE_MINUTES,
  minCronGapMinutes,
  triggerNeedsIntegration,
  triggerProblem,
  type Trigger,
} from './workflowTriggers';

export const MAX_WORKFLOW_STEPS = 24;
export const MAX_WORKFLOW_NAME = 60;
export const MAX_TEMPLATE_LENGTH = 8000;
export const MAX_WORKFLOW_INPUT = 20_000;
export const RESULT_EXCERPT_CHARS = 400;
export const MIN_FANOUT = 2;
export const MAX_FANOUT = 4;
export const MIN_LOOP_MAX = 1;
export const MAX_LOOP_MAX = 5;
export const DEFAULT_LOOP_MAX = 3;
export const MAX_WAIT_SECONDS = 24 * 3600;
export const MAX_STEP_NAME = 32;
export const MAX_NOTIFY_TEXT = 500;
// A Check that runs longer than this is stopped.
export const DEFAULT_CHECK_TIMEOUT_SECONDS = 600;
export const MAX_CHECK_TIMEOUT_SECONDS = 1800;
export const CHECK_TAIL_LINES = 60;

export type AgentRef =
  | { mode: 'fixed'; agentId: string }
  | { mode: 'rotation'; agentIds: string[] }
  | { mode: 'role'; role: string; rotation?: boolean };

export const fixed = (agentId: string): AgentRef => ({ mode: 'fixed', agentId });

export type GateMode = 'approve' | 'review' | 'pick';
export type NotifyChannel = 'buddy' | 'call' | 'sound' | 'os';
export type WaitSpec = { mode: 'delay'; seconds: number } | { mode: 'until'; time: string };

export const STAGE_ACTIONS = [
  'branch',
  'commit',
  'tag',
  'pr',
  'push',
  'merge',
  'discard',
  'delete_branch',
  'publish',
] as const;
export type StageAction = (typeof STAGE_ACTIONS)[number];
export const EXECUTABLE_STAGE_ACTIONS: readonly StageAction[] = ['branch', 'commit', 'tag'];
// Actions that publish or destroy something: only ever behind an user gate directly before them.
export const DESTRUCTIVE_STAGE_ACTIONS: readonly StageAction[] = [
  'pr',
  'push',
  'merge',
  'discard',
  'delete_branch',
  'publish',
];

interface StepBase {
  id: string;
  name: string;
}

export interface AgentStep extends StepBase {
  kind: 'agent';
  agent: AgentRef;
  /** '' = the default template for this position (workflowTemplate.ts) */
  instruction: string;
}
export interface CheckStep extends StepBase {
  kind: 'check';
  /** '' = the room's test command. Anything else must be in the room's allow-list. */
  command: string;
  expect: 'pass' | 'fail' | 'any';
  timeoutSeconds: number;
}
export interface GateStep extends StepBase {
  kind: 'gate';
  mode: GateMode;
  prompt: string;
  // What a reject (approve gate) or a send-back (review gate) does: end the run, or carry on.
  onNegative: 'stop' | 'continue';
}
export interface ConditionStep extends StepBase {
  kind: 'condition';
  when: Condition;
  then: Step[];
  else: Step[];
}
export interface FanoutStep extends StepBase {
  kind: 'fanout';
  lanes: AgentRef[];
  instruction: string;
  // Run a Check in each lane after its turn: null = no, '' = the room's test command, else a
  // command
  check: string | null;
}
export interface LoopStep extends StepBase {
  kind: 'loop';
  max: number;
  until: Condition;
  body: Step[];
}
export interface WaitStep extends StepBase {
  kind: 'wait';
  wait: WaitSpec;
}
export interface NotifyStep extends StepBase {
  kind: 'notify';
  channel: NotifyChannel;
  text: string;
}
export interface HandoffStep extends StepBase {
  kind: 'handoff';
  /** The id of the room to hand the run context to ('' = not picked yet) */
  room: string;
  agentId: string;
  note: string;
}
export interface StageStep extends StepBase {
  kind: 'stage';
  action: StageAction;
  text: string;
}

export type Step =
  | AgentStep
  | CheckStep
  | GateStep
  | ConditionStep
  | FanoutStep
  | LoopStep
  | WaitStep
  | NotifyStep
  | HandoffStep
  | StageStep;

export type StepKind = Step['kind'];
export const STEP_KINDS: readonly StepKind[] = [
  'agent',
  'check',
  'gate',
  'condition',
  'fanout',
  'loop',
  'wait',
  'notify',
  'handoff',
  'stage',
];

export interface QuietHours {
  start: number;
  end: number;
}

export interface Workflow {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  steps: Step[];
  trigger: Trigger;
  // The room: the folder Check steps run in. '' = the first fixed agent's folder.
  workspacePath: string;
  templateId: string | null;
}

/** What the editor saves (validated again in main). No `id` creates a new workflow. */
export interface SaveWorkflowInput {
  id?: string;
  name: string;
  steps: Step[];
  trigger?: Trigger;
  workspacePath?: string;
  templateId?: string | null;
}

export type SaveWorkflowResult = { ok: true; workflow: Workflow } | { ok: false; error: string };

export interface FlatStep {
  step: Step;
  // 0-based position in depth-first order: the number the run view uses.
  position: number;
  depth: number;
  parentId: string | null;
  branch: 'then' | 'else' | 'body' | null;
}

export function flattenSteps(steps: readonly Step[]): FlatStep[] {
  const out: FlatStep[] = [];
  const visit = (
    list: readonly Step[],
    depth: number,
    parentId: string | null,
    branch: FlatStep['branch'],
  ) => {
    for (const step of list) {
      out.push({ step, position: out.length, depth, parentId, branch });
      if (step.kind === 'condition') {
        visit(step.then, depth + 1, step.id, 'then');
        visit(step.else, depth + 1, step.id, 'else');
      } else if (step.kind === 'loop') visit(step.body, depth + 1, step.id, 'body');
    }
  };
  visit(steps, 0, null, null);
  return out;
}

export const countSteps = (steps: readonly Step[]): number => flattenSteps(steps).length;

export function agentIdsOf(step: Step): string[] {
  const ids: string[] = [];
  const take = (ref: AgentRef) => {
    if (ref.mode === 'fixed') ids.push(ref.agentId);
    else if (ref.mode === 'rotation') ids.push(...ref.agentIds);
  };
  if (step.kind === 'agent') take(step.agent);
  else if (step.kind === 'fanout') step.lanes.forEach(take);
  return ids;
}

function stepTurns(step: Step): number {
  switch (step.kind) {
    case 'agent':
      return 1;
    case 'fanout':
      return step.lanes.length;
    case 'loop':
      return step.max * sequenceTurns(step.body);
    case 'condition':
      return Math.max(sequenceTurns(step.then), sequenceTurns(step.else));
    default:
      return 0;
  }
}
const sequenceTurns = (steps: readonly Step[]): number =>
  steps.reduce((sum, step) => sum + stepTurns(step), 0);

export const worstCaseTurns = (steps: readonly Step[]): number => sequenceTurns(steps);

// The turn-free workflows ("zero turns"): only Check, Notify, Wait and gates.
export const isZeroTurn = (steps: readonly Step[]): boolean => worstCaseTurns(steps) === 0;

const SLUG = /^[a-z][a-z0-9_]*$/;

function slugFor(kind: string, used: Set<string>, wanted: string): string {
  const cleaned = wanted
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .replace(/_+$/g, '')
    .slice(0, MAX_STEP_NAME);
  const base = cleaned === '' ? kind : cleaned;
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base.slice(0, MAX_STEP_NAME - 3)}_${n}`;
  used.add(name);
  return name;
}

export function normalizeSteps<T extends Step>(steps: readonly T[]): T[] {
  const usedNames = new Set<string>();
  const usedIds = new Set<string>();
  let counter = 0;
  const visit = (list: readonly Step[]): Step[] =>
    list.map((raw) => {
      const step = { ...raw } as Step;
      let id =
        typeof step.id === 'string' && step.id !== '' && !usedIds.has(step.id) ? step.id : '';
      while (id === '') {
        counter++;
        const candidate = `s${counter}`;
        if (!usedIds.has(candidate)) id = candidate;
      }
      usedIds.add(id);
      step.id = id;
      step.name = slugFor(step.kind, usedNames, typeof step.name === 'string' ? step.name : '');
      if (step.kind === 'condition') {
        step.then = visit(step.then ?? []);
        step.else = visit(step.else ?? []);
      } else if (step.kind === 'loop') step.body = visit(step.body ?? []);
      return step;
    });
  return visit(steps) as T[];
}

/** A new step of a kind with sensible defaults (the editors' "add step") */
export function newStep(kind: StepKind, agentId = ''): Step {
  const base = { id: '', name: kind };
  switch (kind) {
    case 'agent':
      return { ...base, kind, agent: fixed(agentId), instruction: '' };
    case 'check':
      return {
        ...base,
        kind,
        command: '',
        expect: 'any',
        timeoutSeconds: DEFAULT_CHECK_TIMEOUT_SECONDS,
      };
    case 'gate':
      return { ...base, kind, mode: 'approve', prompt: '', onNegative: 'stop' };
    case 'condition':
      return {
        ...base,
        kind,
        when: { fact: 'check.passed', op: 'is', value: true },
        then: [],
        else: [],
      };
    case 'fanout':
      return { ...base, kind, lanes: [fixed(agentId), fixed('')], instruction: '', check: null };
    case 'loop':
      return {
        ...base,
        kind,
        max: DEFAULT_LOOP_MAX,
        until: { fact: 'check.passed', op: 'is', value: true },
        body: [],
      };
    case 'wait':
      return { ...base, kind, wait: { mode: 'delay', seconds: 60 } };
    case 'notify':
      return { ...base, kind, channel: 'buddy', text: '' };
    case 'handoff':
      return { ...base, kind, room: '', agentId: '', note: '' };
    case 'stage':
      return { ...base, kind, action: 'branch', text: '' };
  }
}

export type WorkflowIssueKind =
  | 'name_empty'
  | 'no_steps'
  | 'too_many_steps'
  | 'missing_agent'
  | 'unfilled_role'
  | 'template_too_long'
  | 'unknown_variable'
  | 'bad_name'
  | 'duplicate_name'
  | 'fanout_size'
  | 'fanout_duplicate_agent'
  | 'fanout_shared_workspace'
  | 'fanout_needs_pick'
  | 'pick_needs_fanout'
  | 'nested_loop'
  | 'loop_max'
  | 'loop_empty'
  | 'condition_invalid'
  | 'condition_no_source'
  | 'wait_invalid'
  | 'notify_invalid'
  | 'gate_before_destructive'
  | 'handoff_incomplete'
  | 'handoff_room'
  | 'handoff_agent_room'
  | 'needs_integration'
  | 'check_not_allowed'
  | 'trigger_invalid'
  | 'trigger_too_frequent';

export interface WorkflowIssue {
  kind: WorkflowIssueKind;
  step?: number;
  stepId?: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface ValidateContext {
  agentIds: readonly string[];
  // each agent's folder, to catch a fan-out whose lanes share one.
  workspaceOf?: (agentId: string) => string | undefined;
  allowedChecks?: readonly string[];
  rooms?: readonly { id: string; name: string }[];
  roomOf?: (agentId: string) => string | null | undefined;
}

export interface WorkflowDraft {
  name: string;
  steps: readonly Step[];
  trigger?: Trigger;
}

const TRIGGER_WITH_FILES: readonly string[] = ['review', 'folder', 'branch', 'task'];

const GATE_POSITIVE_FOR_STAGE: readonly GateMode[] = ['approve', 'review'];

export function validateWorkflow(
  draft: WorkflowDraft,
  context: ValidateContext | readonly string[],
): WorkflowIssue[] {
  const ctx: ValidateContext = Array.isArray(context)
    ? { agentIds: context as readonly string[] }
    : (context as ValidateContext);
  const issues: WorkflowIssue[] = [];
  const flat = flattenSteps(draft.steps);
  const positionOf = new Map(flat.map((f) => [f.step.id, f.position]));
  const add = (issue: Omit<WorkflowIssue, 'step' | 'stepId'>, step?: Step) =>
    issues.push({
      ...issue,
      ...(step ? { step: positionOf.get(step.id) ?? 0, stepId: step.id } : {}),
    });
  const label = (step: Step) => `Step ${(positionOf.get(step.id) ?? 0) + 1} (${step.name})`;

  if (draft.name.trim() === '') {
    add({ kind: 'name_empty', severity: 'error', message: 'Give the workflow a name.' });
  }
  if (flat.length < 1)
    add({ kind: 'no_steps', severity: 'error', message: 'Add at least one step.' });
  if (flat.length > MAX_WORKFLOW_STEPS) {
    add({
      kind: 'too_many_steps',
      severity: 'error',
      message: `A workflow can have at most ${MAX_WORKFLOW_STEPS} steps.`,
    });
  }

  const trigger = draft.trigger ?? MANUAL_TRIGGER;
  const triggerIssue = triggerProblem(trigger);
  if (triggerIssue) {
    add({ kind: 'trigger_invalid', severity: 'error', message: triggerIssue.message });
  } else if (trigger.kind === 'schedule') {
    const gap = minCronGapMinutes(trigger.cron, Date.UTC(2026, 0, 1));
    if (gap !== null && gap < MIN_SCHEDULE_MINUTES) {
      add({
        kind: 'trigger_too_frequent',
        severity: 'error',
        message: `A schedule can run at most every ${MIN_SCHEDULE_MINUTES} minutes.`,
      });
    }
  }

  const names = new Set<string>();
  for (const { step } of flat) {
    if (!SLUG.test(step.name) || step.name.length > MAX_STEP_NAME) {
      add(
        {
          kind: 'bad_name',
          severity: 'error',
          message: `${label(step)}: names use lower-case letters, digits and underscores, and start with a letter.`,
        },
        step,
      );
    } else if (names.has(step.name)) {
      add(
        {
          kind: 'duplicate_name',
          severity: 'error',
          message: `${label(step)}: another step already has this name.`,
        },
        step,
      );
    }
    names.add(step.name);
  }

  const checkRef = (ref: AgentRef, step: Step, what: string) => {
    if (ref.mode === 'role') {
      add(
        {
          kind: 'unfilled_role',
          severity: 'error',
          message: `${label(step)}: pick an agent for the "${ref.role}" role.`,
        },
        step,
      );
      return;
    }
    const ids = ref.mode === 'fixed' ? [ref.agentId] : ref.agentIds;
    if (ref.mode === 'rotation' && ids.length < 1) {
      add(
        {
          kind: 'missing_agent',
          severity: 'error',
          message: `${label(step)}: pick the agents to rotate through.`,
        },
        step,
      );
    }
    for (const id of ids) {
      if (!ctx.agentIds.includes(id)) {
        add(
          {
            kind: 'missing_agent',
            severity: 'error',
            message:
              id === ''
                ? `${label(step)}: pick an agent${what}.`
                : `${label(step)}: its agent was removed. Pick another one.`,
          },
          step,
        );
      }
    }
  };

  const checkTemplate = (text: string, step: Step, upstream: readonly UpstreamStep[]) => {
    if (text.length > MAX_TEMPLATE_LENGTH) {
      add(
        {
          kind: 'template_too_long',
          severity: 'error',
          message: `${label(step)}: the text is longer than ${MAX_TEMPLATE_LENGTH} characters.`,
        },
        step,
      );
    }
    for (const name of unknownVariables(text, upstream)) {
      add(
        {
          kind: 'unknown_variable',
          severity: 'warning',
          message: `${label(step)}: {${name}} is not available here and will be sent as written.`,
        },
        step,
      );
    }
  };

  const checkCondition = (condition: Condition, step: Step, upstream: readonly UpstreamStep[]) => {
    const problem = conditionProblem(condition);
    if (problem) {
      add(
        {
          kind: 'condition_invalid',
          severity: 'error',
          message: `${label(step)}: ${problem.message}`,
        },
        step,
      );
      return;
    }
    const spec = CONDITION_FACTS[condition.fact];
    const sourceKind =
      spec.source === 'check' ||
      spec.source === 'agent' ||
      spec.source === 'gate' ||
      spec.source === 'loop'
        ? spec.source
        : null;
    if (condition.of !== undefined) {
      const target = upstream.find((u) => u.name === condition.of);
      if (
        !target ||
        (sourceKind !== null &&
          target.kind !== sourceKind &&
          !(sourceKind === 'agent' && target.kind === 'fanout'))
      ) {
        add(
          {
            kind: 'condition_no_source',
            severity: 'error',
            message: `${label(step)}: "${condition.of}" is not an earlier ${sourceKind ?? 'step'} it can read.`,
          },
          step,
        );
      }
    } else if (
      sourceKind !== null &&
      !upstream.some(
        (u) => u.kind === sourceKind || (sourceKind === 'agent' && u.kind === 'fanout'),
      ) &&
      !(condition.fact === 'files.match' && TRIGGER_WITH_FILES.includes(trigger.kind))
    ) {
      add(
        {
          kind: 'condition_no_source',
          severity: 'error',
          message: `${label(step)}: there is no earlier ${sourceKind} step to read "${spec.label}" from.`,
        },
        step,
      );
    }
  };

  // Walks one sequence. `upstream` = the steps that have run before it; returns it extended.
  const walk = (
    list: readonly Step[],
    upstreamIn: readonly UpstreamStep[],
    insideLoop: boolean,
  ): UpstreamStep[] => {
    let upstream = [...upstreamIn];
    list.forEach((step, index) => {
      const previous = index > 0 ? list[index - 1] : undefined;
      const me: UpstreamStep = {
        name: step.name,
        kind: step.kind,
        ...(step.kind === 'gate' ? { gateMode: step.mode } : {}),
      };
      switch (step.kind) {
        case 'agent': {
          checkRef(step.agent, step, '');
          checkTemplate(step.instruction, step, upstream);
          break;
        }
        case 'check': {
          if (
            step.command !== '' &&
            ctx.allowedChecks !== undefined &&
            !ctx.allowedChecks.some(
              (c) => c.trim().replace(/\s+/g, ' ') === step.command.trim().replace(/\s+/g, ' '),
            )
          ) {
            add(
              {
                kind: 'check_not_allowed',
                severity: 'error',
                message: `${label(step)}: "${step.command}" is not in this room's allowed commands.`,
              },
              step,
            );
          }
          break;
        }
        case 'gate': {
          if (step.mode === 'pick' && previous?.kind !== 'fanout') {
            add(
              {
                kind: 'pick_needs_fanout',
                severity: 'error',
                message: `${label(step)}: a Pick gate goes directly after a fan-out.`,
              },
              step,
            );
          }
          checkTemplate(step.prompt, step, upstream);
          break;
        }
        case 'fanout': {
          if (step.lanes.length < MIN_FANOUT || step.lanes.length > MAX_FANOUT) {
            add(
              {
                kind: 'fanout_size',
                severity: 'error',
                message: `${label(step)}: a fan-out sends to ${MIN_FANOUT} to ${MAX_FANOUT} agents.`,
              },
              step,
            );
          }
          step.lanes.forEach((lane) => checkRef(lane, step, ' for each lane'));
          const laneIds = step.lanes.flatMap((l) => (l.mode === 'fixed' ? [l.agentId] : []));
          if (new Set(laneIds).size !== laneIds.length) {
            add(
              {
                kind: 'fanout_duplicate_agent',
                severity: 'error',
                message: `${label(step)}: every lane needs a different agent.`,
              },
              step,
            );
          } else if (ctx.workspaceOf) {
            const folders = laneIds
              .map((id) => ctx.workspaceOf?.(id))
              .filter((f): f is string => !!f);
            if (new Set(folders).size !== folders.length) {
              add(
                {
                  kind: 'fanout_shared_workspace',
                  severity: 'error',
                  message: `${label(step)}: two lanes work in the same folder. Each lane needs its own worktree.`,
                },
                step,
              );
            }
          }
          const next = list[index + 1];
          if (next?.kind !== 'gate' || next.mode !== 'pick') {
            add(
              {
                kind: 'fanout_needs_pick',
                severity: 'error',
                message: `${label(step)}: a fan-out must be followed directly by a Pick gate.`,
              },
              step,
            );
          }
          checkTemplate(step.instruction, step, upstream);
          break;
        }
        case 'loop': {
          if (insideLoop) {
            add(
              {
                kind: 'nested_loop',
                severity: 'error',
                message: `${label(step)}: a loop cannot be inside another loop.`,
              },
              step,
            );
          }
          if (!Number.isInteger(step.max) || step.max < MIN_LOOP_MAX || step.max > MAX_LOOP_MAX) {
            add(
              {
                kind: 'loop_max',
                severity: 'error',
                message: `${label(step)}: a loop repeats ${MIN_LOOP_MAX} to ${MAX_LOOP_MAX} times.`,
              },
              step,
            );
          }
          if (step.body.length === 0) {
            add(
              {
                kind: 'loop_empty',
                severity: 'error',
                message: `${label(step)}: the loop has nothing inside it.`,
              },
              step,
            );
          }
          break;
        }
        case 'condition':
          break;
        case 'wait': {
          const w = step.wait;
          const ok =
            w.mode === 'delay'
              ? Number.isFinite(w.seconds) && w.seconds >= 1 && w.seconds <= MAX_WAIT_SECONDS
              : w.mode === 'until' && /^([01]\d|2[0-3]):[0-5]\d$/.test(w.time);
          if (!ok) {
            add(
              {
                kind: 'wait_invalid',
                severity: 'error',
                message: `${label(step)}: wait between 1 second and 24 hours, or until a clock time (HH:MM).`,
              },
              step,
            );
          }
          break;
        }
        case 'notify': {
          if (step.text.length > MAX_NOTIFY_TEXT) {
            add(
              {
                kind: 'notify_invalid',
                severity: 'error',
                message: `${label(step)}: the text is longer than ${MAX_NOTIFY_TEXT} characters.`,
              },
              step,
            );
          }
          checkTemplate(step.text, step, upstream);
          break;
        }
        case 'handoff': {
          if (step.room === '' || step.agentId === '') {
            add(
              {
                kind: 'handoff_incomplete',
                severity: 'error',
                message: `${label(step)}: pick a room and an agent in it.`,
              },
              step,
            );
            break;
          }
          const room = ctx.rooms?.find((r) => r.id === step.room);
          if (ctx.rooms && !room) {
            add(
              {
                kind: 'handoff_room',
                severity: 'error',
                message: `${label(step)}: that room is gone. Pick another one.`,
              },
              step,
            );
          }
          if (!ctx.agentIds.includes(step.agentId)) {
            add(
              {
                kind: 'missing_agent',
                severity: 'error',
                message: `${label(step)}: its agent was removed. Pick another one.`,
              },
              step,
            );
          } else if (ctx.roomOf && ctx.roomOf(step.agentId) !== step.room) {
            add(
              {
                kind: 'handoff_agent_room',
                severity: 'error',
                message: `${label(step)}: that agent is no longer in ${room?.name ?? 'that room'}. Pick an agent in it.`,
              },
              step,
            );
          }
          checkTemplate(step.note, step, upstream);
          break;
        }
        case 'stage': {
          if (previous?.kind !== 'gate' || !GATE_POSITIVE_FOR_STAGE.includes(previous.mode)) {
            add(
              {
                kind: 'gate_before_destructive',
                severity: 'error',
                message: `${label(step)}: put an owner gate (Approve or Review) directly before this ${
                  DESTRUCTIVE_STAGE_ACTIONS.includes(step.action)
                    ? `"${step.action.replace('_', ' ')}"`
                    : 'git'
                } step.`,
              },
              step,
            );
          }
          if (!EXECUTABLE_STAGE_ACTIONS.includes(step.action)) {
            add(
              {
                kind: 'needs_integration',
                severity: 'warning',
                message: `${label(step)}: "${step.action.replace('_', ' ')}" needs the GitHub integration, which is not available yet.`,
              },
              step,
            );
          }
          checkTemplate(step.text, step, upstream);
          break;
        }
      }

      // Nested sequences
      if (step.kind === 'condition') {
        checkCondition(step.when, step, upstream);
        const thenSeen = walk(step.then, upstream, insideLoop);
        const elseSeen = walk(step.else, upstream, insideLoop);
        upstream = dedupe([...upstream, me, ...thenSeen, ...elseSeen]);
        return;
      }
      if (step.kind === 'loop') {
        // Later laps see what the body made in earlier laps, so the body may use those outputs
        const laterLaps: UpstreamStep[] = flattenSteps(step.body).map(({ step: s }) => ({
          name: s.name,
          kind: s.kind,
          ...(s.kind === 'gate' ? { gateMode: s.mode } : {}),
        }));
        const inner = walk(step.body, dedupe([...upstream, ...laterLaps]), true);
        checkCondition(step.until, step, [...inner, me]);
        upstream = dedupe([...inner, me]);
        return;
      }
      upstream = dedupe([...upstream, me]);
    });
    return upstream;
  };

  walk(draft.steps, [], false);

  if (triggerNeedsIntegration(trigger)) {
    add({
      kind: 'needs_integration',
      severity: 'warning',
      message:
        'This trigger needs an integration that is not available yet. The workflow can be saved but not armed.',
    });
  }
  return issues;
}

function dedupe(list: UpstreamStep[]): UpstreamStep[] {
  const seen = new Set<string>();
  return list.filter((u) => (seen.has(u.name) ? false : (seen.add(u.name), true)));
}

export const hasErrors = (issues: readonly WorkflowIssue[]): boolean =>
  issues.some((i) => i.severity === 'error');

/** A workflow that cannot run or arm until something exists (rooms, an integration) */
export const needsUnavailableFeature = (
  issues: readonly WorkflowIssue[],
): WorkflowIssue | undefined => issues.find((i) => i.kind === 'needs_integration');

export function asLinearAgentSteps(
  steps: readonly Step[],
): { agentId: string; instructionTemplate: string }[] | null {
  const out: { agentId: string; instructionTemplate: string }[] = [];
  for (const step of steps) {
    if (step.kind !== 'agent' || step.agent.mode !== 'fixed') return null;
    out.push({ agentId: step.agent.agentId, instructionTemplate: step.instruction });
  }
  return out;
}

export function linearAgentSteps(
  list: readonly { agentId: string; instructionTemplate: string }[],
): Step[] {
  return normalizeSteps(
    list.map((s): AgentStep => ({
      id: '',
      name: 'step',
      kind: 'agent',
      agent: fixed(s.agentId),
      instruction: s.instructionTemplate,
    })),
  );
}

export type WorkflowStepStatus =
  | 'waiting'
  | 'handing_off'
  | 'queued'
  | 'running'
  | 'waiting_owner'
  | 'done'
  | 'failed'
  | 'skipped';

/** running = going on (or about to); paused = see `pause`; done / stopped = finished */
export type WorkflowRunStatus = 'running' | 'paused' | 'done' | 'stopped';

export interface WorkflowPause {
  reason: 'owner' | 'step_failed' | 'gate' | 'budget' | 'guard';
  message: string;
}

export type RunKind = 'manual' | 'armed';

export interface CheckOutput {
  exitCode: number;
  passed: boolean;
  // The last CHECK_TAIL_LINES lines of output.
  tail: string;
}

export interface StepOutputsView {
  reply?: string;
  filesChanged?: string[];
  diff?: string;
  diffStat?: { files: number; added: number; removed: number };
  check?: CheckOutput;
  gate?: { decision: string; note: string };
  picked?: { agent: string; branch: string };
  loop?: { count: number };
}

export interface WorkflowRunStepView {
  // 0-based flat position of the step in the definition.
  position: number;
  stepId: string;
  name: string;
  kind: StepKind;
  depth: number;
  agentId: string;
  agentName: string;
  status: WorkflowStepStatus;
  turnId: string | null;
  runs: number;
  instruction: string;
  instructionFinal: boolean;
  resultExcerpt: string;
  check?: CheckOutput;
  error?: string;
}

export interface WorkflowTimelineEntry {
  seq: number;
  stepId: string;
  name: string;
  kind: StepKind;
  position: number;
  lap: number;
  agentId: string;
  status: WorkflowStepStatus;
  startedAt: number | null;
  finishedAt: number | null;
  turnId: string | null;
  turns: number;
  outputs: StepOutputsView;
  error?: string;
}

export interface PickOption {
  agentId: string;
  agentName: string;
  branch: string;
  check: { passed: boolean; exitCode: number } | null;
  filesChanged: string[];
  added: number;
  removed: number;
  durationMs: number;
}

export type GateKind = GateMode | 'loop_max' | 'budget' | 'guard';

export interface WorkflowGateView {
  stepId: string;
  name: string;
  kind: GateKind;
  prompt: string;
  options: PickOption[];
  // Which decisions the user may make here.
  allow: GateDecisionInput['kind'][];
}

export type GateDecisionInput =
  | { kind: 'approve'; note?: string }
  | { kind: 'reject'; note?: string }
  | { kind: 'accept'; note?: string }
  | { kind: 'send_back'; note?: string }
  | { kind: 'pick'; agentId: string; note?: string }
  | { kind: 'continue'; note?: string }
  | { kind: 'stop'; note?: string };

export interface WorkflowRunView {
  id: string;
  workflowId: string;
  workflowName: string;
  status: WorkflowRunStatus;
  pause: WorkflowPause | null;
  input: string;
  startedAt: number;
  finishedAt: number | null;
  error?: string;
  // 0-based flat position of the step being driven now, or null when the run is finished.
  currentStep: number | null;
  steps: WorkflowRunStepView[];
  // Retry step is available (paused because a step failed).
  canRetry: boolean;
  kind: RunKind;
  grantId: string | null;
  triggerEventId: string | null;
  /** Agent turns started so far, and the most this run can start (its tickets) */
  turnsUsed: number;
  worstCaseTurns: number;
  turnBudget: number;
  /** The open user gate, if the run is parked on one */
  gate: WorkflowGateView | null;
  timeline: WorkflowTimelineEntry[];
}

export const ACTIVE_RUN_STATUSES: readonly WorkflowRunStatus[] = ['running', 'paused'];

export const isActiveRun = (run: Pick<WorkflowRunView, 'status'>): boolean =>
  ACTIVE_RUN_STATUSES.includes(run.status);

export function confirmStartText(turns: number): string {
  if (turns === 0)
    return 'This workflow starts no agent turns (it only runs checks, waits and notifications).';
  return `This workflow will start up to ${turns} agent ${turns === 1 ? 'turn' : 'turns'}.`;
}

export type StartWorkflowResult = { ok: true; run: WorkflowRunView } | { ok: false; error: string };

export function workflowTagFor(
  runs: readonly Pick<WorkflowRunView, 'workflowName' | 'timeline'>[],
  messageId: string,
): string | null {
  if (!messageId.endsWith(':user')) return null;
  const turnId = messageId.slice(0, -':user'.length);
  for (const run of runs) {
    const entry = run.timeline.find((s) => s.turnId === turnId);
    if (entry) return `Workflow: ${run.workflowName} · step ${entry.position + 1}`;
  }
  return null;
}

export { availableVariables, stepOutputs, MAX_INSERT_CHARS };
