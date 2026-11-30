import {
  DEFAULT_CHECK_TIMEOUT_SECONDS,
  DEFAULT_LOOP_MAX,
  MAX_CHECK_TIMEOUT_SECONDS,
  STAGE_ACTIONS,
  normalizeSteps,
  type AgentRef,
  type GateMode,
  type NotifyChannel,
  type Step,
  type WaitSpec,
} from './workflow';
import {
  CONDITION_FACT_NAMES,
  type Condition,
  type ConditionFact,
  type ConditionOp,
} from './workflowFacts';
import { MANUAL_TRIGGER, triggerProblem, type Trigger } from './workflowTriggers';

const MAX_DEPTH = 4;
const MAX_NODES = 200;
const MAX_TEXT = 100_000;

export interface WorkflowDefinition {
  steps: Step[];
  trigger: Trigger;
  workspacePath: string;
  templateId: string | null;
}

export type SanitizeResult<T> = { ok: true; value: T } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = MAX_TEXT, fallback = ''): string =>
  typeof v === 'string' ? v.slice(0, max) : fallback;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

function sanitizeRef(raw: unknown): AgentRef {
  if (!isObject(raw)) return { mode: 'fixed', agentId: '' };
  if (raw.mode === 'rotation' && Array.isArray(raw.agentIds)) {
    return {
      mode: 'rotation',
      agentIds: raw.agentIds.filter((x): x is string => typeof x === 'string').slice(0, 12),
    };
  }
  if (raw.mode === 'role') {
    return {
      mode: 'role',
      role: str(raw.role, 40),
      ...(raw.rotation === true ? { rotation: true } : {}),
    };
  }
  return { mode: 'fixed', agentId: str(raw.agentId, 200) };
}

function sanitizeCondition(raw: unknown): Condition {
  const c = isObject(raw) ? raw : {};
  const fact = (CONDITION_FACT_NAMES as readonly string[]).includes(String(c.fact))
    ? (c.fact as ConditionFact)
    : 'check.passed';
  const value =
    typeof c.value === 'boolean' || typeof c.value === 'number'
      ? c.value
      : typeof c.value === 'string'
        ? c.value.slice(0, 200)
        : true;
  return {
    fact,
    op: str(c.op, 20, 'is') as ConditionOp,
    value,
    ...(typeof c.of === 'string' && c.of !== '' ? { of: c.of.slice(0, 64) } : {}),
  };
}

function sanitizeWait(raw: unknown): WaitSpec {
  if (isObject(raw) && raw.mode === 'until') return { mode: 'until', time: str(raw.time, 5) };
  const seconds = isObject(raw) && typeof raw.seconds === 'number' ? raw.seconds : 60;
  return { mode: 'delay', seconds };
}

export function sanitizeSteps(raw: unknown): SanitizeResult<Step[]> {
  let nodes = 0;
  let failure: string | null = null;
  const fail = (message: string) => {
    failure ??= message;
    return [] as Step[];
  };
  const visit = (list: unknown, depth: number): Step[] => {
    if (!Array.isArray(list)) return fail('The steps are not a list.');
    if (depth > MAX_DEPTH) return fail('The steps are nested too deeply.');
    const out: Step[] = [];
    for (const item of list) {
      if (++nodes > MAX_NODES) return fail('There are too many steps.');
      if (!isObject(item)) return fail('A step is not valid.');
      const base = { id: str(item.id, 64), name: str(item.name, 64) };
      switch (item.kind) {
        case 'agent':
          out.push({
            ...base,
            kind: 'agent',
            agent: sanitizeRef(item.agent),
            instruction: str(item.instruction),
          });
          break;
        case 'check': {
          const t =
            typeof item.timeoutSeconds === 'number'
              ? Math.floor(item.timeoutSeconds)
              : DEFAULT_CHECK_TIMEOUT_SECONDS;
          out.push({
            ...base,
            kind: 'check',
            command: str(item.command, 400),
            expect: oneOf(item.expect, ['pass', 'fail', 'any'] as const, 'any'),
            timeoutSeconds: Math.min(MAX_CHECK_TIMEOUT_SECONDS, Math.max(1, t)),
          });
          break;
        }
        case 'gate':
          out.push({
            ...base,
            kind: 'gate',
            mode: oneOf<GateMode>(item.mode, ['approve', 'review', 'pick'], 'approve'),
            prompt: str(item.prompt, 4000),
            onNegative: oneOf(item.onNegative, ['stop', 'continue'] as const, 'stop'),
          });
          break;
        case 'condition':
          out.push({
            ...base,
            kind: 'condition',
            when: sanitizeCondition(item.when),
            then: visit(item.then ?? [], depth + 1),
            else: visit(item.else ?? [], depth + 1),
          });
          break;
        case 'fanout':
          out.push({
            ...base,
            kind: 'fanout',
            lanes: Array.isArray(item.lanes) ? item.lanes.slice(0, 8).map(sanitizeRef) : [],
            instruction: str(item.instruction),
            check: item.check === null || item.check === undefined ? null : str(item.check, 400),
          });
          break;
        case 'loop':
          out.push({
            ...base,
            kind: 'loop',
            max: typeof item.max === 'number' ? item.max : DEFAULT_LOOP_MAX,
            until: sanitizeCondition(item.until),
            body: visit(item.body ?? [], depth + 1),
          });
          break;
        case 'wait':
          out.push({ ...base, kind: 'wait', wait: sanitizeWait(item.wait) });
          break;
        case 'notify':
          out.push({
            ...base,
            kind: 'notify',
            channel: oneOf<NotifyChannel>(item.channel, ['buddy', 'call', 'sound', 'os'], 'buddy'),
            text: str(item.text, 4000),
          });
          break;
        case 'handoff':
          out.push({
            ...base,
            kind: 'handoff',
            room: str(item.room, 1000),
            agentId: str(item.agentId, 200),
            note: str(item.note, 4000),
          });
          break;
        case 'stage':
          out.push({
            ...base,
            kind: 'stage',
            action: oneOf(item.action, STAGE_ACTIONS, 'branch'),
            text: str(item.text, 4000),
          });
          break;
        default:
          return fail('A step has an unknown type.');
      }
    }
    return out;
  };
  const steps = visit(raw, 0);
  return failure === null
    ? { ok: true, value: normalizeSteps(steps) }
    : { ok: false, error: failure };
}

export function sanitizeTrigger(raw: unknown): SanitizeResult<Trigger> {
  if (raw === undefined) return { ok: true, value: MANUAL_TRIGGER };
  const problem = triggerProblem(raw);
  if (problem) return { ok: false, error: problem.message };
  // triggerProblem proved the shape; copy only the known fields
  const t = raw as Record<string, unknown>;
  switch (t.kind) {
    case 'schedule':
      return { ok: true, value: { kind: 'schedule', cron: str(t.cron, 100).trim() } };
    case 'tests':
      return { ok: true, value: { kind: 'tests', on: t.on === 'green' ? 'green' : 'red' } };
    case 'folder':
      return {
        ok: true,
        value: { kind: 'folder', path: str(t.path, 1000), glob: str(t.glob, 200) },
      };
    case 'branch':
      return {
        ok: true,
        value: { kind: 'branch', repo: str(t.repo, 1000), branch: str(t.branch, 200) },
      };
    case 'review':
      return {
        ok: true,
        value: {
          kind: 'review',
          on: oneOf(t.on, ['new', 'accepted', 'sent_back'] as const, 'accepted'),
        },
      };
    case 'terminal':
      return { ok: true, value: { kind: 'terminal' } };
    case 'task':
      return {
        ok: true,
        value: {
          kind: 'task',
          lane: str(t.lane, 100),
          ...(t.requireNext === true ? { requireNext: true } : {}),
        },
      };
    case 'github':
      return {
        ok: true,
        value: {
          kind: 'github',
          event: oneOf(
            t.event,
            ['issue_labelled', 'pr_opened', 'ci_failed'] as const,
            'issue_labelled',
          ),
          label: str(t.label, 100),
        },
      };
    case 'linear':
      return { ok: true, value: { kind: 'linear', event: str(t.event, 100) } };
    default:
      return { ok: true, value: MANUAL_TRIGGER };
  }
}

export function serializeDefinition(def: WorkflowDefinition): string {
  return JSON.stringify(def);
}

export function parseDefinition(json: string): WorkflowDefinition | null {
  try {
    const raw: unknown = JSON.parse(json);
    if (!isObject(raw)) return null;
    const steps = sanitizeSteps(raw.steps);
    const trigger = sanitizeTrigger(raw.trigger);
    if (!steps.ok || !trigger.ok) return null;
    return {
      steps: steps.value,
      trigger: trigger.value,
      workspacePath: str(raw.workspacePath, 1000),
      templateId: typeof raw.templateId === 'string' ? raw.templateId : null,
    };
  } catch {
    return null;
  }
}

export interface V1Step {
  id: string;
  agentId: string;
  instructionTemplate: string;
}

export function v1StepsToV2(steps: readonly V1Step[]): WorkflowDefinition {
  return {
    steps: normalizeSteps(
      steps.map((s, i): Step => ({
        id: s.id,
        name: `step_${i + 1}`,
        kind: 'agent',
        agent: { mode: 'fixed', agentId: s.agentId },
        instruction: s.instructionTemplate,
      })),
    ),
    trigger: MANUAL_TRIGGER,
    workspacePath: '',
    templateId: null,
  };
}
