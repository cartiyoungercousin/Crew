import {
  MAX_STEP_NAME,
  MAX_WORKFLOW_STEPS,
  flattenSteps,
  normalizeSteps,
  newStep,
  validateWorkflow,
  worstCaseTurns,
  type AgentRef,
  type GateStep,
  type SaveWorkflowInput,
  type Step,
  type StepKind,
  type ValidateContext,
  type Workflow,
  type WorkflowIssue,
} from './workflow';
import {
  CONDITION_FACTS,
  OPS_BY_KIND,
  describeCondition,
  type Condition,
  type ConditionFact,
  type ConditionOp,
} from './workflowFacts';
import { availableVariables, stepOutputs, type UpstreamStep } from './workflowTemplate';
import { MANUAL_TRIGGER, type Trigger } from './workflowTriggers';

export interface WorkflowDraftModel {
  name: string;
  steps: Step[];
  trigger: Trigger;
  workspacePath: string;
  templateId: string | null;
}

export const NEW_WORKFLOW_NAME = 'New workflow';

export function draftFromWorkflow(workflow: Workflow | null): WorkflowDraftModel {
  if (!workflow) {
    return {
      name: NEW_WORKFLOW_NAME,
      steps: [],
      trigger: structuredClone(MANUAL_TRIGGER),
      workspacePath: '',
      templateId: null,
    };
  }
  return {
    name: workflow.name,
    steps: structuredClone(workflow.steps),
    trigger: structuredClone(workflow.trigger),
    workspacePath: workflow.workspacePath,
    templateId: workflow.templateId,
  };
}

export function draftToSaveInput(draft: WorkflowDraftModel, id?: string): SaveWorkflowInput {
  return {
    ...(id !== undefined ? { id } : {}),
    name: draft.name.trim(),
    steps: normalizeSteps(structuredClone(draft.steps)),
    trigger: structuredClone(draft.trigger),
    workspacePath: draft.workspacePath,
    templateId: draft.templateId,
  };
}

export function definitionKey(draft: WorkflowDraftModel): string {
  return JSON.stringify({
    steps: normalizeSteps(structuredClone(draft.steps)),
    trigger: draft.trigger,
    workspacePath: draft.workspacePath,
    templateId: draft.templateId,
  });
}

// has the draft changed from what was last saved (or opened)?
export function isDirty(draft: WorkflowDraftModel, baseline: WorkflowDraftModel): boolean {
  return draft.name !== baseline.name || definitionKey(draft) !== definitionKey(baseline);
}

export interface StepKindInfo {
  kind: StepKind;
  label: string;
  hint: string;
  turns: string;
}

// In tray order: one slot per step type.
export const STEP_KIND_INFO: readonly StepKindInfo[] = [
  { kind: 'agent', label: 'Agent turn', hint: 'One agent works on it.', turns: '1 turn' },
  { kind: 'check', label: 'Check', hint: 'Crew runs an allowed test command.', turns: '0 turns' },
  { kind: 'gate', label: 'Owner gate', hint: 'You approve, review or pick.', turns: '0 turns' },
  {
    kind: 'condition',
    label: 'Condition',
    hint: 'Go one way or the other on a fact.',
    turns: '0 turns',
  },
  {
    kind: 'fanout',
    label: 'Fan-out',
    hint: 'The same task to 2 to 4 agents, then you pick.',
    turns: 'one per agent',
  },
  { kind: 'loop', label: 'Loop', hint: 'Repeat steps until a fact holds.', turns: 'body x max' },
  { kind: 'wait', label: 'Wait', hint: 'Pause for a while or until a time.', turns: '0 turns' },
  {
    kind: 'notify',
    label: 'Notify',
    hint: 'Tell you: a flag, a call or a sound.',
    turns: '0 turns',
  },
  {
    kind: 'handoff',
    label: 'Room handoff',
    hint: 'Pass the run to an agent in another room.',
    turns: '0 turns',
  },
  { kind: 'stage', label: 'Stage', hint: 'A git step, always behind a gate.', turns: '0 turns' },
];

/** step kinds the editors show greyed out, and why */
export const UNAVAILABLE_KINDS: Partial<Record<StepKind, string>> = {};

export const kindUnavailable = (kind: StepKind): string | null => UNAVAILABLE_KINDS[kind] ?? null;

export const kindInfo = (kind: StepKind): StepKindInfo =>
  STEP_KIND_INFO.find((k) => k.kind === kind) ?? STEP_KIND_INFO[0]!;

export const GATE_MODE_LABEL: Record<GateStep['mode'], string> = {
  approve: 'Approve or reject',
  review: 'Review',
  pick: 'Pick one',
};

export const STAGE_LABEL: Record<string, string> = {
  branch: 'Create a branch',
  commit: 'Commit',
  tag: 'Tag',
  pr: 'Open a pull request',
  push: 'Push',
  merge: 'Merge',
  discard: 'Discard work',
  delete_branch: 'Delete a branch',
  publish: 'Publish',
};

export type BranchName = 'then' | 'else' | 'body';

// where a step sits (or goes): inside `parentId`'s branch, or at the top level when `parentId` is
// null.
export interface StepAddress {
  parentId: string | null;
  branch: BranchName | null;
  index: number;
}

export interface Located {
  step: Step;
  address: StepAddress;
  /** The step ids from the top level down to (not including) this step */
  ancestors: string[];
}

function listOf(parent: Step, branch: BranchName): Step[] | null {
  if (parent.kind === 'condition' && (branch === 'then' || branch === 'else'))
    return parent[branch];
  if (parent.kind === 'loop' && branch === 'body') return parent.body;
  return null;
}

/** The steps at a branch (or the top level). Null when the parent or branch does not exist. */
export function stepsAt(
  steps: readonly Step[],
  parentId: string | null,
  branch: BranchName | null,
): Step[] | null {
  if (parentId === null) return branch === null ? (steps as Step[]) : null;
  const parent = locate(steps, parentId)?.step;
  return parent && branch ? listOf(parent, branch) : null;
}

export function locate(steps: readonly Step[], id: string): Located | null {
  const visit = (
    list: readonly Step[],
    parentId: string | null,
    branch: BranchName | null,
    ancestors: string[],
  ): Located | null => {
    for (let index = 0; index < list.length; index++) {
      const step = list[index]!;
      if (step.id === id) return { step, address: { parentId, branch, index }, ancestors };
      const inner: [BranchName, Step[]][] =
        step.kind === 'condition'
          ? [
              ['then', step.then],
              ['else', step.else],
            ]
          : step.kind === 'loop'
            ? [['body', step.body]]
            : [];
      for (const [name, body] of inner) {
        const found = visit(body, step.id, name, [...ancestors, step.id]);
        if (found) return found;
      }
    }
    return null;
  };
  return visit(steps, null, null, []);
}

export const findStep = (steps: readonly Step[], id: string): Step | null =>
  locate(steps, id)?.step ?? null;

export function isInside(steps: readonly Step[], ancestorId: string, maybeDescendant: string) {
  const found = locate(steps, maybeDescendant);
  return found !== null && found.ancestors.includes(ancestorId);
}

function mapTree(steps: readonly Step[], fn: (step: Step) => Step): Step[] {
  return steps.map((raw) => {
    const step = fn(raw);
    if (step.kind === 'condition')
      return { ...step, then: mapTree(step.then, fn), else: mapTree(step.else, fn) };
    if (step.kind === 'loop') return { ...step, body: mapTree(step.body, fn) };
    return step;
  });
}

/** Replace the list at an address with `next(list)` */
function withList(
  steps: readonly Step[],
  parentId: string | null,
  branch: BranchName | null,
  next: (list: Step[]) => Step[],
): Step[] {
  if (parentId === null) return next([...steps]);
  const visit = (list: readonly Step[]): Step[] =>
    list.map((step): Step => {
      if (step.kind === 'condition') {
        return {
          ...step,
          then: step.id === parentId && branch === 'then' ? next([...step.then]) : visit(step.then),
          else: step.id === parentId && branch === 'else' ? next([...step.else]) : visit(step.else),
        };
      }
      if (step.kind === 'loop') {
        return {
          ...step,
          body: step.id === parentId && branch === 'body' ? next([...step.body]) : visit(step.body),
        };
      }
      return step;
    });
  return visit(steps);
}

export function updateStep<T extends Step = Step>(
  steps: readonly Step[],
  id: string,
  change: (step: T) => T,
): Step[] {
  return mapTree(steps, (step) => (step.id === id ? change(step as T) : step));
}

const idNumber = (id: string): number => {
  const m = /^s(\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
};

/** The next free id ("s7"), so a new step never reuses one (a run's history refers to ids) */
export function nextStepId(steps: readonly Step[], reserved: readonly string[] = []): string {
  let max = 0;
  for (const { step } of flattenSteps(steps)) max = Math.max(max, idNumber(step.id));
  for (const id of reserved) max = Math.max(max, idNumber(id));
  return `s${max + 1}`;
}

export function uniqueStepName(
  steps: readonly Step[],
  wanted: string,
  reserved: readonly string[] = [],
): string {
  const used = new Set([...flattenSteps(steps).map((f) => f.step.name), ...reserved]);
  const base =
    wanted
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^[^a-z]+/, '')
      .replace(/_+$/g, '')
      .slice(0, MAX_STEP_NAME - 3) || 'step';
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
  return name;
}

export function createStep(
  steps: readonly Step[],
  kind: StepKind,
  agentId = '',
  reserved: { ids: string[]; names: string[] } = { ids: [], names: [] },
): Step {
  const step = newStep(kind, agentId);
  step.id = nextStepId(steps, reserved.ids);
  step.name = uniqueStepName(steps, kind === 'agent' ? 'step' : kind, reserved.names);
  return step;
}

export type EditResult =
  { ok: true; steps: Step[]; focusId: string; notes: string[] } | { ok: false; error: string };

const fail = (error: string): EditResult => ({ ok: false, error });

const isPickGate = (s: Step | undefined): s is GateStep => s?.kind === 'gate' && s.mode === 'pick';

export function snapGlue(
  list: readonly Step[],
  index: number,
): { index: number; note: string | null } {
  const prev = list[index - 1];
  const next = list[index];
  if (prev?.kind === 'fanout' && isPickGate(next)) {
    return {
      index: index + 1,
      note: 'Placed after the Pick gate: a fan-out and its Pick gate stay together.',
    };
  }
  if (
    next?.kind === 'stage' &&
    prev?.kind === 'gate' &&
    (prev.mode === 'approve' || prev.mode === 'review')
  ) {
    return {
      index: index - 1,
      note: 'Placed before the gate: the gate has to stay right in front of the git step.',
    };
  }
  return { index, note: null };
}

// the index range [start, end] of the unit at `index`: a fan-out and its Pick gate move and go
// together
function unitRange(list: readonly Step[], index: number): [number, number] {
  const step = list[index];
  if (step?.kind === 'fanout' && isPickGate(list[index + 1])) return [index, index + 1];
  return [index, index];
}

export function ensureRequiredGates(steps: readonly Step[]): { steps: Step[]; notes: string[] } {
  const notes: string[] = [];
  const names = new Set(flattenSteps(steps).map((f) => f.step.name));
  let maxId = Math.max(0, ...flattenSteps(steps).map((f) => idNumber(f.step.id)));
  const freshId = (): string => `s${++maxId}`;
  const freshName = (base: string): string => {
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base}_${n}`;
    names.add(name);
    return name;
  };
  const gate = (mode: GateStep['mode'], base: string, prompt: string): GateStep => ({
    id: freshId(),
    name: freshName(base),
    kind: 'gate',
    mode,
    prompt,
    onNegative: 'stop',
  });

  const visit = (list: readonly Step[]): Step[] => {
    const out: Step[] = [];
    list.forEach((raw, index) => {
      let step: Step = raw;
      if (step.kind === 'condition')
        step = { ...step, then: visit(step.then), else: visit(step.else) };
      else if (step.kind === 'loop') step = { ...step, body: visit(step.body) };
      if (step.kind === 'stage') {
        const before = out[out.length - 1];
        if (!(before?.kind === 'gate' && (before.mode === 'approve' || before.mode === 'review'))) {
          out.push(
            gate(
              'approve',
              'approve_git',
              `Approve before Crew does this: ${(STAGE_LABEL[step.action] ?? step.action).toLowerCase()}.`,
            ),
          );
          notes.push('Added an approval gate before the git step. It always needs one.');
        }
      }
      out.push(step);
      if (step.kind === 'fanout' && !isPickGate(list[index + 1])) {
        out.push(gate('pick', 'pick', 'Pick the version you want to keep.'));
        notes.push('Added a Pick gate after the fan-out. It always needs one.');
      }
    });
    return out;
  };
  return { steps: visit(steps), notes };
}

function insideLoop(steps: readonly Step[], parentId: string | null): boolean {
  if (parentId === null) return false;
  const parent = locate(steps, parentId);
  if (!parent) return false;
  return (
    parent.step.kind === 'loop' ||
    parent.ancestors.some((id) => findStep(steps, id)?.kind === 'loop')
  );
}

const containsLoop = (step: Step): boolean =>
  flattenSteps([step]).some((f) => f.step.kind === 'loop');

/** Add a step (and the gate it needs) at an address */
export function insertStep(steps: readonly Step[], at: StepAddress, step: Step): EditResult {
  const target = stepsAt(steps, at.parentId, at.branch);
  if (!target) return fail('That place is gone.');
  const incoming = flattenSteps([step]).length;
  if (flattenSteps(steps).length + incoming > MAX_WORKFLOW_STEPS) {
    return fail(`A workflow can have at most ${MAX_WORKFLOW_STEPS} steps.`);
  }
  if (containsLoop(step) && insideLoop(steps, at.parentId)) {
    return fail('A loop cannot go inside another loop.');
  }
  const snapped = snapGlue(target, Math.max(0, Math.min(at.index, target.length)));
  const index = snapped.index;
  const withStep = withList(steps, at.parentId, at.branch, (list) => {
    list.splice(index, 0, step);
    return list;
  });
  const ensured = ensureRequiredGates(withStep);
  return {
    ok: true,
    steps: ensured.steps,
    focusId: step.id,
    notes: [...(snapped.note ? [snapped.note] : []), ...ensured.notes],
  };
}

export function removeStep(steps: readonly Step[], id: string): EditResult {
  const at = locate(steps, id);
  if (!at) return fail('That step is gone.');
  const list = stepsAt(steps, at.address.parentId, at.address.branch) ?? [];
  const [start, end] = unitRange(list, at.address.index);
  const next = withList(steps, at.address.parentId, at.address.branch, (l) => {
    l.splice(start, end - start + 1);
    return l;
  });
  const sibling = list[start - 1] ?? list[end + 1];
  // A gate that a Stage or a fan-out depends on cannot be removed on its own: a fresh one is put
  // back.
  const ensured = ensureRequiredGates(next);
  return {
    ok: true,
    steps: ensured.steps,
    focusId: sibling?.id ?? at.address.parentId ?? '',
    notes: ensured.notes,
  };
}

export function moveStep(steps: readonly Step[], id: string, at: StepAddress): EditResult {
  const from = locate(steps, id);
  if (!from) return fail('That step is gone.');
  if (at.parentId !== null && (at.parentId === id || isInside(steps, id, at.parentId))) {
    return fail('A step cannot go inside itself.');
  }
  const source = stepsAt(steps, from.address.parentId, from.address.branch) ?? [];
  if (isPickGate(source[from.address.index]) && source[from.address.index - 1]?.kind === 'fanout') {
    return fail('A Pick gate stays with its fan-out. Move the fan-out and the gate goes along.');
  }
  const [start, end] = unitRange(source, from.address.index);
  const moved = source.slice(start, end + 1);
  if (moved.some(containsLoop) && insideLoop(steps, at.parentId)) {
    return fail('A loop cannot go inside another loop.');
  }
  const sameList = at.parentId === from.address.parentId && at.branch === from.address.branch;
  const targetNow = stepsAt(steps, at.parentId, at.branch);
  const snapped = targetNow
    ? snapGlue(targetNow, Math.max(0, Math.min(at.index, targetNow.length)))
    : { index: at.index, note: null };
  let index = snapped.index;
  if (sameList) {
    if (index >= start && index <= end + 1)
      return { ok: true, steps: [...steps], focusId: id, notes: [] };
    if (index > end) index -= end - start + 1;
  }
  const removed = withList(steps, from.address.parentId, from.address.branch, (l) => {
    l.splice(start, end - start + 1);
    return l;
  });
  const target = stepsAt(removed, at.parentId, at.branch);
  if (!target) return fail('That place is gone.');
  index = Math.max(0, Math.min(index, target.length));
  const placed = withList(removed, at.parentId, at.branch, (l) => {
    l.splice(index, 0, ...moved);
    return l;
  });
  const ensured = ensureRequiredGates(placed);
  return {
    ok: true,
    steps: ensured.steps,
    focusId: id,
    notes: [...(snapped.note ? [snapped.note] : []), ...ensured.notes],
  };
}

export function nudgeStep(steps: readonly Step[], id: string, delta: -1 | 1): EditResult {
  const at = locate(steps, id);
  if (!at) return fail('That step is gone.');
  const list = stepsAt(steps, at.address.parentId, at.address.branch) ?? [];
  const [start, end] = unitRange(list, at.address.index);
  if (delta < 0) {
    if (start === 0) return fail('It is already first.');
    const before =
      isPickGate(list[start - 1]) && list[start - 2]?.kind === 'fanout' ? start - 2 : start - 1;
    return moveStep(steps, id, { ...at.address, index: before });
  }
  if (end >= list.length - 1) return fail('It is already last.');
  let [, nextEnd] = unitRange(list, end + 1);
  // A gate that sits right before a Stage step goes over together with it (a step cannot sit
  // between them)
  const gate = list[end + 1];
  if (gate?.kind === 'gate' && gate.mode !== 'pick' && list[end + 2]?.kind === 'stage')
    nextEnd = end + 2;
  return moveStep(steps, id, { ...at.address, index: nextEnd + 1 });
}

export function duplicateStep(steps: readonly Step[], id: string): EditResult {
  const at = locate(steps, id);
  if (!at) return fail('That step is gone.');
  const reserved = { ids: [] as string[], names: [] as string[] };
  const copy = (step: Step): Step => {
    const clone = structuredClone(step);
    const fresh = (s: Step): Step => {
      const nextId = nextStepId(steps, reserved.ids);
      reserved.ids.push(nextId);
      const nextName = uniqueStepName(steps, `${s.name}_copy`, reserved.names);
      reserved.names.push(nextName);
      const withIds: Step = { ...s, id: nextId, name: nextName };
      if (withIds.kind === 'condition')
        return { ...withIds, then: withIds.then.map(fresh), else: withIds.else.map(fresh) };
      if (withIds.kind === 'loop') return { ...withIds, body: withIds.body.map(fresh) };
      return withIds;
    };
    return fresh(clone);
  };
  if (at.step.kind === 'fanout') return fail('Copy the lanes by editing the fan-out instead.');
  if (isPickGate(at.step)) {
    const list = stepsAt(steps, at.address.parentId, at.address.branch) ?? [];
    if (list[at.address.index - 1]?.kind === 'fanout')
      return fail('The Pick gate belongs to its fan-out; a second one would have nothing to pick.');
  }
  return insertStep(steps, { ...at.address, index: at.address.index + 1 }, copy(at.step));
}

/** A fixed agent ref that is not set yet (the editors show "Choose an agent") */
export const unsetAgent = (): AgentRef => ({ mode: 'fixed', agentId: '' });

export function stepAgentIds(step: Step): string[] {
  const take = (ref: AgentRef): string[] =>
    ref.mode === 'fixed' ? [ref.agentId] : ref.mode === 'rotation' ? ref.agentIds : [];
  if (step.kind === 'agent') return take(step.agent).filter((id) => id !== '');
  if (step.kind === 'fanout') return step.lanes.flatMap(take).filter((id) => id !== '');
  if (step.kind === 'handoff' && step.agentId !== '') return [step.agentId];
  return [];
}

// Give a step an agent (a character sticker dropped on a card)
export function assignAgent(steps: readonly Step[], id: string, agentId: string): EditResult {
  const found = findStep(steps, id);
  if (!found) return fail('That step is gone.');
  if (found.kind === 'agent') {
    return {
      ok: true,
      steps: updateStep<Step>(steps, id, (s) =>
        s.kind === 'agent' ? { ...s, agent: { mode: 'fixed', agentId } } : s,
      ),
      focusId: id,
      notes: [],
    };
  }
  if (found.kind === 'fanout') {
    if (found.lanes.some((l) => l.mode === 'fixed' && l.agentId === agentId)) {
      return fail('That agent already has a lane.');
    }
    if (
      found.lanes.length >= 4 &&
      !found.lanes.some((l) => l.mode === 'fixed' && l.agentId === '')
    ) {
      return fail('All four lanes already have an agent. Change one in the card instead.');
    }
    return {
      ok: true,
      steps: updateStep<Step>(steps, id, (s) => {
        if (s.kind !== 'fanout') return s;
        const free = s.lanes.findIndex((l) => l.mode === 'fixed' && l.agentId === '');
        if (free >= 0) {
          const lanes = [...s.lanes];
          lanes[free] = { mode: 'fixed', agentId };
          return { ...s, lanes };
        }
        return s.lanes.length < 4 ? { ...s, lanes: [...s.lanes, { mode: 'fixed', agentId }] } : s;
      }),
      focusId: id,
      notes: [],
    };
  }
  if (found.kind === 'handoff') {
    return {
      ok: true,
      steps: updateStep<Step>(steps, id, (s) => (s.kind === 'handoff' ? { ...s, agentId } : s)),
      focusId: id,
      notes: [],
    };
  }
  return fail('That step does not use an agent.');
}

// A sensible condition for a fact: the first operator that fits, and a starting value.
export function defaultConditionFor(fact: ConditionFact, of?: string): Condition {
  const spec = CONDITION_FACTS[fact];
  const base = { fact, ...(of !== undefined ? { of } : {}) };
  switch (spec.kind) {
    case 'bool':
      return { ...base, op: 'is', value: true };
    case 'number':
      return { ...base, op: fact === 'check.exitCode' ? 'eq' : 'gt', value: 0 };
    case 'glob':
      return { ...base, op: 'matches', value: 'src/**' };
    case 'decision':
      return { ...base, op: 'is', value: 'approved' };
  }
}

export function withFact(condition: Condition, fact: ConditionFact): Condition {
  if (fact === condition.fact) return condition;
  return defaultConditionFor(fact);
}

export const OP_LABEL: Record<ConditionOp, string> = {
  is: 'is',
  is_not: 'is not',
  eq: 'equals',
  ne: 'does not equal',
  gt: 'is more than',
  gte: 'is at least',
  lt: 'is less than',
  lte: 'is at most',
  matches: 'matches',
  not_matches: 'matches nothing in',
};

export const opsFor = (fact: ConditionFact): readonly ConditionOp[] =>
  OPS_BY_KIND[CONDITION_FACTS[fact].kind];

export const DECISION_LABEL: Record<string, string> = {
  approved: 'approved',
  rejected: 'rejected',
  accepted: 'accepted',
  sent_back: 'sent back',
  picked: 'picked',
  continued: 'carried on',
  stopped: 'stopped',
};

export function conditionShort(condition: Condition): string {
  return describeCondition(condition);
}

type Walked = { found: UpstreamStep[] | null; seen: UpstreamStep[] };

const meOf = (step: Step): UpstreamStep => ({
  name: step.name,
  kind: step.kind,
  ...(step.kind === 'gate' ? { gateMode: step.mode } : {}),
});

const dedupe = (list: UpstreamStep[]): UpstreamStep[] => {
  const seen = new Set<string>();
  return list.filter((u) => (seen.has(u.name) ? false : (seen.add(u.name), true)));
};

export function upstreamOf(
  steps: readonly Step[],
  id: string,
  options: { forCondition?: boolean } = {},
): UpstreamStep[] {
  const walk = (list: readonly Step[], upstreamIn: UpstreamStep[]): Walked => {
    let upstream = [...upstreamIn];
    let found: UpstreamStep[] | null = null;
    for (const step of list) {
      const me = meOf(step);
      if (step.id === id && found === null) {
        found =
          options.forCondition && step.kind === 'loop'
            ? dedupe([...upstream, ...flattenSteps(step.body).map((f) => meOf(f.step))])
            : [...upstream];
      }
      if (step.kind === 'condition') {
        const thenWalk = walk(step.then, upstream);
        const elseWalk = walk(step.else, upstream);
        found ??= thenWalk.found ?? elseWalk.found;
        upstream = dedupe([...upstream, me, ...thenWalk.seen, ...elseWalk.seen]);
      } else if (step.kind === 'loop') {
        const later = flattenSteps(step.body).map((f) => meOf(f.step));
        const inner = walk(step.body, dedupe([...upstream, ...later]));
        found ??= inner.found;
        upstream = dedupe([...inner.seen, me]);
      } else {
        upstream = dedupe([...upstream, me]);
      }
    }
    return { found, seen: upstream };
  };
  return walk(steps, []).found ?? [];
}

// The steps a condition can read its fact from (`of`), for a fact: only steps of the right kind.
export function conditionSources(upstream: readonly UpstreamStep[], fact: ConditionFact): string[] {
  const source = CONDITION_FACTS[fact].source;
  const wanted =
    source === 'check' || source === 'agent' || source === 'gate' || source === 'loop'
      ? source
      : null;
  if (wanted === null) return [];
  return upstream
    .filter((u) => u.kind === wanted || (wanted === 'agent' && u.kind === 'fanout'))
    .map((u) => u.name);
}

export interface ChipGroup {
  title: string;
  items: string[];
  untrusted?: boolean;
}

const TRIGGER_CHIPS: Record<Trigger['kind'], string[]> = {
  manual: [],
  schedule: [],
  tests: ['tests'],
  folder: ['file', 'files'],
  branch: ['branch', 'repo'],
  review: ['review', 'files'],
  terminal: ['session', 'agent'],
  task: ['task', 'next_task', 'lane', 'agent'],
  github: ['issue.title', 'issue.body', 'issue.number', 'issue.label', 'pr.title', 'pr.number'],
  linear: [],
};

export function chipGroups(
  steps: readonly Step[],
  id: string,
  trigger: Trigger,
  position: number,
): ChipGroup[] {
  const upstream = upstreamOf(steps, id);
  const available = new Set(availableVariables(upstream));
  const keep = (names: string[]) => names.filter((n) => available.has(n));
  const groups: ChipGroup[] = [];
  const basics =
    position === 0 ? ['input', 'date'] : ['input', 'previousResult', 'previousAgent', 'date'];
  groups.push({ title: 'Run', items: keep([...basics, 'stepNumber', 'room.name']) });

  const latest: string[] = [];
  for (const u of upstream) {
    for (const out of stepOutputs(u.kind, u.gateMode)) latest.push(out);
  }
  const latestNames = [...new Set(latest)];
  if (upstream.some((u) => u.kind === 'agent')) latestNames.unshift('reply');
  if (latestNames.length > 0)
    groups.push({ title: 'Latest', items: keep([...new Set(latestNames)]) });

  const perStep: string[] = [];
  for (const u of upstream) {
    for (const out of stepOutputs(u.kind, u.gateMode)) perStep.push(`steps.${u.name}.${out}`);
  }
  if (perStep.length > 0) groups.push({ title: 'Earlier steps', items: keep(perStep) });

  const triggerNames = [
    'summary',
    ...TRIGGER_CHIPS[trigger.kind].filter((n) => !n.startsWith('issue.') && !n.startsWith('pr.')),
  ].map((n) => `trigger.${n}`);
  if (trigger.kind !== 'manual') groups.push({ title: 'Trigger', items: keep(triggerNames) });
  const outside = TRIGGER_CHIPS[trigger.kind]
    .filter((n) => n.startsWith('issue.') || n.startsWith('pr.'))
    .map((n) => `trigger.${n}`);
  if (outside.length > 0)
    groups.push({ title: 'From GitHub', items: keep(outside), untrusted: true });
  return groups.filter((g) => g.items.length > 0);
}

export interface OutlineContext {
  agentName: (agentId: string) => string | null;
}

export type OutlineRow =
  | {
      kind: 'step';
      key: string;
      stepId: string;
      depth: number;
      // Flat position (the number the run view shows, 1-based in the UI).
      position: number;
      step: Step;
      address: StepAddress;
    }
  | {
      kind: 'branch';
      key: string;
      depth: number;
      parentId: string;
      branch: BranchName;
      label: string;
    }
  | { kind: 'add'; key: string; depth: number; address: StepAddress };

// The rows of the outline, in reading order
export function outlineRows(steps: readonly Step[]): OutlineRow[] {
  const rows: OutlineRow[] = [];
  let position = 0;
  const visit = (
    list: readonly Step[],
    depth: number,
    parentId: string | null,
    branch: BranchName | null,
  ) => {
    list.forEach((step, index) => {
      rows.push({
        kind: 'step',
        key: `step:${step.id}`,
        stepId: step.id,
        depth,
        position: position++,
        step,
        address: { parentId, branch, index },
      });
      if (step.kind === 'condition') {
        rows.push({
          kind: 'branch',
          key: `branch:${step.id}:then`,
          depth: depth + 1,
          parentId: step.id,
          branch: 'then',
          label: 'If it holds',
        });
        visit(step.then, depth + 1, step.id, 'then');
        rows.push({
          kind: 'branch',
          key: `branch:${step.id}:else`,
          depth: depth + 1,
          parentId: step.id,
          branch: 'else',
          label: 'Otherwise',
        });
        visit(step.else, depth + 1, step.id, 'else');
      } else if (step.kind === 'loop') {
        rows.push({
          kind: 'branch',
          key: `branch:${step.id}:body`,
          depth: depth + 1,
          parentId: step.id,
          branch: 'body',
          label: `Repeat up to ${step.max}`,
        });
        visit(step.body, depth + 1, step.id, 'body');
      }
    });
    rows.push({
      kind: 'add',
      key: `add:${parentId ?? 'root'}:${branch ?? 'top'}`,
      depth,
      address: { parentId, branch, index: list.length },
    });
  };
  visit(steps, 0, null, null);
  return rows;
}

const clip = (text: string, n = 44): string => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

export function stepSummary(step: Step, ctx: OutlineContext): string {
  const who = (ref: AgentRef): string => {
    if (ref.mode === 'role') return ref.role || 'a role';
    if (ref.mode === 'rotation')
      return ref.agentIds.length === 0
        ? 'Choose agents'
        : `${ref.agentIds.map((id) => ctx.agentName(id) ?? 'removed agent').join(', ')} in turn`;
    if (ref.agentId === '') return 'Choose an agent';
    return ctx.agentName(ref.agentId) ?? 'Removed agent';
  };
  switch (step.kind) {
    case 'agent':
      return step.instruction.trim() === ''
        ? who(step.agent)
        : `${who(step.agent)}: ${clip(step.instruction, 36)}`;
    case 'check':
      return step.command === '' ? "The room's test command" : clip(step.command);
    case 'gate':
      return GATE_MODE_LABEL[step.mode];
    case 'condition':
      return clip(describeCondition(step.when), 56);
    case 'fanout':
      return `${step.lanes.length} agents: ${step.lanes.map((l) => who(l)).join(', ')}`;
    case 'loop':
      return `Up to ${step.max}, until ${clip(describeCondition(step.until), 40)}`;
    case 'wait':
      return step.wait.mode === 'delay'
        ? `Wait ${formatSeconds(step.wait.seconds)}`
        : `Wait until ${step.wait.time}`;
    case 'notify':
      return step.text.trim() === '' ? `Tell you (${step.channel})` : clip(step.text);
    case 'handoff':
      return step.room === '' ? 'Needs rooms' : `To ${ctx.agentName(step.agentId) ?? 'an agent'}`;
    case 'stage':
      return STAGE_LABEL[step.action] ?? step.action;
  }
}

export function formatSeconds(total: number): string {
  if (!Number.isFinite(total) || total < 1) return '0 s';
  if (total < 60) return `${Math.round(total)} s`;
  if (total < 3600) {
    const m = Math.floor(total / 60);
    const s = Math.round(total % 60);
    return s === 0 ? `${m} min` : `${m} min ${s} s`;
  }
  const h = Math.floor(total / 3600);
  const m = Math.round((total % 3600) / 60);
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export interface DraftIssues {
  all: WorkflowIssue[];
  byStep: Map<string, WorkflowIssue[]>;
  general: WorkflowIssue[];
  errors: number;
  warnings: number;
  worstCase: number;
}

export function issuesOf(draft: WorkflowDraftModel, context: ValidateContext): DraftIssues {
  const all = validateWorkflow(
    { name: draft.name, steps: draft.steps, trigger: draft.trigger },
    context,
  );
  const byStep = new Map<string, WorkflowIssue[]>();
  const general: WorkflowIssue[] = [];
  for (const issue of all) {
    if (issue.stepId === undefined) general.push(issue);
    else byStep.set(issue.stepId, [...(byStep.get(issue.stepId) ?? []), issue]);
  }
  return {
    all,
    byStep,
    general,
    errors: all.filter((i) => i.severity === 'error').length,
    warnings: all.filter((i) => i.severity === 'warning').length,
    worstCase: worstCaseTurns(draft.steps),
  };
}

export function worstCaseText(turns: number): string {
  return `Worst case: ${turns} ${turns === 1 ? 'turn' : 'turns'}`;
}

export interface RouteStop {
  kind: StepKind;
  label: string;
  // The kinds inside a loop body or the branches of a condition, in order (for the little nested
  // row)
  inside: StepKind[];
  stepId: string;
}

export function routePreview(steps: readonly Step[]): RouteStop[] {
  return steps.map((step) => ({
    kind: step.kind,
    stepId: step.id,
    label:
      step.kind === 'loop'
        ? `Loop x${step.max}`
        : step.kind === 'gate'
          ? step.mode === 'review'
            ? 'Review'
            : step.mode === 'pick'
              ? 'Pick'
              : 'Approve'
          : kindInfo(step.kind).label,
    inside:
      step.kind === 'loop'
        ? flattenSteps(step.body).map((f) => f.step.kind)
        : step.kind === 'condition'
          ? [...flattenSteps(step.then), ...flattenSteps(step.else)].map((f) => f.step.kind)
          : [],
  }));
}
