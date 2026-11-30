import { describe, expect, it } from 'vitest';
import {
  MAX_WORKFLOW_STEPS,
  STAGE_ACTIONS,
  fixed,
  flattenSteps,
  hasErrors,
  newStep,
  normalizeSteps,
  validateWorkflow,
  worstCaseTurns,
  type Step,
  type Workflow,
} from './workflow';
import {
  assignAgent,
  chipGroups,
  conditionSources,
  createStep,
  defaultConditionFor,
  definitionKey,
  draftFromWorkflow,
  draftToSaveInput,
  duplicateStep,
  ensureRequiredGates,
  findStep,
  insertStep,
  isDirty,
  kindUnavailable,
  issuesOf,
  locate,
  moveStep,
  nudgeStep,
  opsFor,
  outlineRows,
  removeStep,
  routePreview,
  stepAgentIds,
  stepSummary,
  stepsAt,
  STEP_KIND_INFO,
  upstreamOf,
  withFact,
  worstCaseText,
  type EditResult,
  type StepAddress,
} from './workflowEditorModel';
import { OPS_BY_KIND, CONDITION_FACTS, type ConditionFact } from './workflowFacts';
import { WORKFLOW_TEMPLATES, installTemplate } from './workflowGallery';

const AGENTS = ['a1', 'a2', 'a3', 'a4'];
const CTX = { agentIds: AGENTS };
const top = (index: number): StepAddress => ({ parentId: null, branch: null, index });

function ok(result: EditResult): Extract<EditResult, { ok: true }> {
  if (!result.ok) throw new Error(`edit refused: ${result.error}`);
  return result;
}

function build(kinds: Parameters<typeof createStep>[1][], agent = 'a1'): Step[] {
  let steps: Step[] = [];
  for (const kind of kinds) {
    const step = createStep(steps, kind, agent);
    steps = ok(insertStep(steps, top(steps.length), step)).steps;
  }
  return steps;
}

const asWorkflow = (input: ReturnType<typeof draftToSaveInput>): Workflow => ({
  id: 'w1',
  name: input.name,
  createdAt: 1,
  updatedAt: 2,
  steps: input.steps,
  trigger: input.trigger ?? { kind: 'manual' },
  workspacePath: input.workspacePath ?? '',
  templateId: input.templateId ?? null,
});

describe('the draft round trip (editor to definition and back)', () => {
  for (const template of WORKFLOW_TEMPLATES) {
    it(`${template.name}: a saved workflow opens as the same draft and saves as the same definition`, () => {
      const assignments = Object.fromEntries(
        template.roles.map((r, i) => [r.id, [`a${(i % 4) + 1}`]]),
      );
      const installed = installTemplate(template, assignments, 'C:/rooms/demo');
      expect(installed.ok).toBe(true);
      if (!installed.ok) return;
      const workflow = asWorkflow(installed.input);
      const draft = draftFromWorkflow(workflow);
      expect(draft.steps).toEqual(workflow.steps);
      const saved = draftToSaveInput(draft, workflow.id);
      expect(saved.steps).toEqual(workflow.steps);
      expect(saved.trigger).toEqual(workflow.trigger);
      expect(saved.workspacePath).toBe(workflow.workspacePath);
      expect(saved.templateId).toBe(template.id);
      // Opening it did not change it; editing a copy does not touch the original
      expect(isDirty(draft, draftFromWorkflow(workflow))).toBe(false);
      draft.steps.push(newStep('wait'));
      expect(workflow.steps.length).toBe(saved.steps.length);
    });
  }

  it('a new workflow starts empty and manual, and trims its name when saved', () => {
    const draft = draftFromWorkflow(null);
    expect(draft).toMatchObject({ steps: [], trigger: { kind: 'manual' }, workspacePath: '' });
    expect(draftToSaveInput({ ...draft, name: '  Tidy up  ' }).name).toBe('Tidy up');
    expect(draftToSaveInput(draft).id).toBeUndefined();
    expect(draftToSaveInput(draft, 'abc').id).toBe('abc');
  });

  it('a rename is dirty but does not change the definition key (which is what disarms)', () => {
    const base = draftFromWorkflow(null);
    const renamed = { ...base, name: 'Other' };
    expect(isDirty(renamed, base)).toBe(true);
    expect(definitionKey(renamed)).toBe(definitionKey(base));
    const edited = { ...base, steps: build(['check']) };
    expect(definitionKey(edited)).not.toBe(definitionKey(base));
  });
});

describe('inserting, moving and removing steps', () => {
  it('gives every new step an id and a name nobody uses, without renaming the others', () => {
    let steps = build(['agent', 'check', 'agent']);
    const names = flattenSteps(steps).map((f) => f.step.name);
    expect(new Set(names).size).toBe(3);
    const ids = flattenSteps(steps).map((f) => f.step.id);
    expect(new Set(ids).size).toBe(3);
    const added = createStep(steps, 'agent', 'a2');
    steps = ok(insertStep(steps, top(0), added)).steps;
    // Inserting at the top kept the other names exactly as they were.
    expect(
      flattenSteps(steps)
        .map((f) => f.step.name)
        .slice(1),
    ).toEqual(names);
    expect(normalizeSteps(steps)).toEqual(steps);
  });

  it('adds a Pick gate directly after a fan-out, and takes it away with the fan-out', () => {
    const steps = build(['agent']);
    const fan = createStep(steps, 'fanout', 'a1');
    const inserted = ok(insertStep(steps, top(1), fan));
    expect(inserted.steps.map((s) => s.kind)).toEqual(['agent', 'fanout', 'gate']);
    expect(inserted.steps[2]).toMatchObject({ kind: 'gate', mode: 'pick' });
    expect(inserted.notes.join(' ')).toMatch(/Pick gate/);
    const removed = ok(removeStep(inserted.steps, fan.id));
    expect(removed.steps.map((s) => s.kind)).toEqual(['agent']);
  });

  it('adds an Approve gate before a Stage step, and not when one is already there', () => {
    const steps = build(['agent']);
    const stage = createStep(steps, 'stage');
    const inserted = ok(insertStep(steps, top(1), stage));
    expect(inserted.steps.map((s) => s.kind)).toEqual(['agent', 'gate', 'stage']);
    expect(inserted.steps[1]).toMatchObject({ kind: 'gate', mode: 'approve' });
    // A second stage right after the first gets its own gate (the rule is "directly before").
    const second = createStep(inserted.steps, 'stage');
    const again = ok(insertStep(inserted.steps, top(3), second));
    expect(again.steps.map((s) => s.kind)).toEqual(['agent', 'gate', 'stage', 'gate', 'stage']);
    // with a gate already in place nothing is added
    const ensured = ensureRequiredGates(again.steps);
    expect(ensured.notes).toEqual([]);
    expect(ensured.steps).toEqual(again.steps);
  });

  it('keeps a Review gate that already sits before a stage', () => {
    let steps: Step[] = [];
    const review = {
      ...(createStep(steps, 'gate') as Extract<Step, { kind: 'gate' }>),
      mode: 'review' as const,
    };
    steps = ok(insertStep(steps, top(0), review)).steps;
    const stage = createStep(steps, 'stage');
    const next = ok(insertStep(steps, top(1), stage));
    expect(next.steps.map((s) => s.kind)).toEqual(['gate', 'stage']);
  });

  it('every structural edit leaves a workflow the engine accepts', () => {
    let steps = build(['agent', 'check']);
    steps = ok(insertStep(steps, top(2), createStep(steps, 'fanout', 'a1'))).steps;
    steps = ok(insertStep(steps, top(4), createStep(steps, 'stage'))).steps;
    const fan = steps.find((s) => s.kind === 'fanout');
    if (fan?.kind !== 'fanout') throw new Error('no fan-out');
    steps = updateLanes(steps, fan.id, ['a1', 'a2']);
    const issues = validateWorkflow({ name: 'x', steps }, { agentIds: AGENTS });
    expect(
      issues.filter((i) => i.kind === 'fanout_needs_pick' || i.kind === 'gate_before_destructive'),
    ).toEqual([]);
  });

  it('moves a step to another list, a fan-out together with its Pick gate', () => {
    let steps = build(['agent', 'fanout', 'check']);
    expect(steps.map((s) => s.kind)).toEqual(['agent', 'fanout', 'gate', 'check']);
    const fan = steps[1]!;
    // Drop the check at the very top
    steps = ok(moveStep(steps, steps[3]!.id, top(0))).steps;
    expect(steps.map((s) => s.kind)).toEqual(['check', 'agent', 'fanout', 'gate']);
    // Move the fan-out to the top: its gate follows.
    steps = ok(moveStep(steps, fan.id, top(0))).steps;
    expect(steps.map((s) => s.kind)).toEqual(['fanout', 'gate', 'check', 'agent']);
  });

  it('dropping a step next to itself changes nothing, and the index counts before the move', () => {
    const steps = build(['agent', 'check', 'gate']);
    const id = steps[1]!.id;
    expect(ok(moveStep(steps, id, top(1))).steps).toEqual(steps);
    expect(ok(moveStep(steps, id, top(2))).steps).toEqual(steps);
    // Index 3 = after the last step (counted before the move).
    expect(ok(moveStep(steps, id, top(3))).steps.map((s) => s.kind)).toEqual([
      'agent',
      'gate',
      'check',
    ]);
  });

  it('nudges a step up and down inside its list (the keyboard)', () => {
    let steps = build(['agent', 'check', 'gate']);
    steps = ok(nudgeStep(steps, steps[2]!.id, -1)).steps;
    expect(steps.map((s) => s.kind)).toEqual(['agent', 'gate', 'check']);
    steps = ok(nudgeStep(steps, steps[0]!.id, 1)).steps;
    expect(steps.map((s) => s.kind)).toEqual(['gate', 'agent', 'check']);
    expect(nudgeStep(steps, steps[0]!.id, -1).ok).toBe(false);
    expect(nudgeStep(steps, steps[2]!.id, 1).ok).toBe(false);
  });

  it('refuses a loop inside a loop, a step inside itself, and a 25th step', () => {
    let steps = build(['loop']);
    const loop = steps[0]!;
    const inner = createStep(steps, 'loop');
    const refused = insertStep(steps, { parentId: loop.id, branch: 'body', index: 0 }, inner);
    expect(refused).toEqual({ ok: false, error: 'A loop cannot go inside another loop.' });
    // A loop inside a condition inside a loop is also nested
    steps = ok(
      insertStep(
        steps,
        { parentId: loop.id, branch: 'body', index: 0 },
        createStep(steps, 'condition'),
      ),
    ).steps;
    const cond = flattenSteps(steps).find((f) => f.step.kind === 'condition')!.step;
    expect(
      insertStep(steps, { parentId: cond.id, branch: 'then', index: 0 }, createStep(steps, 'loop'))
        .ok,
    ).toBe(false);
    // A step cannot be moved into itself
    expect(moveStep(steps, loop.id, { parentId: loop.id, branch: 'body', index: 0 }).ok).toBe(
      false,
    );
    expect(moveStep(steps, loop.id, { parentId: cond.id, branch: 'then', index: 0 }).ok).toBe(
      false,
    );
    // 24 steps is the limit
    let full: Step[] = [];
    for (let i = 0; i < MAX_WORKFLOW_STEPS; i++)
      full = ok(insertStep(full, top(i), createStep(full, 'wait'))).steps;
    expect(flattenSteps(full)).toHaveLength(MAX_WORKFLOW_STEPS);
    expect(insertStep(full, top(0), createStep(full, 'wait')).ok).toBe(false);
  });

  it('moves a card into a condition branch and a loop body, and out again', () => {
    let steps = build(['agent', 'condition', 'loop']);
    const [agent, cond, loop] = steps as [Step, Step, Step];
    steps = ok(moveStep(steps, agent.id, { parentId: cond.id, branch: 'then', index: 0 })).steps;
    expect(stepsAt(steps, cond.id, 'then')?.map((s) => s.id)).toEqual([agent.id]);
    expect(locate(steps, agent.id)?.ancestors).toEqual([cond.id]);
    steps = ok(moveStep(steps, agent.id, { parentId: loop.id, branch: 'body', index: 0 })).steps;
    expect(stepsAt(steps, loop.id, 'body')?.map((s) => s.id)).toEqual([agent.id]);
    expect(stepsAt(steps, cond.id, 'then')).toEqual([]);
    steps = ok(moveStep(steps, agent.id, top(0))).steps;
    expect(steps[0]!.id).toBe(agent.id);
  });

  it('copies a step with a fresh id and name', () => {
    const steps = build(['agent', 'check']);
    const copy = ok(duplicateStep(steps, steps[0]!.id));
    expect(copy.steps).toHaveLength(3);
    const ids = new Set(flattenSteps(copy.steps).map((f) => f.step.id));
    expect(ids.size).toBe(3);
    expect(copy.steps[1]!.name).toMatch(/_copy/);
  });

  it('gives a character sticker to a card: an agent turn, or the next free lane of a fan-out', () => {
    let steps = build(['agent']);
    steps = ok(assignAgent(steps, steps[0]!.id, 'a3')).steps;
    expect(stepAgentIds(steps[0]!)).toEqual(['a3']);
    steps = ok(insertStep(steps, top(1), createStep(steps, 'fanout', 'a1'))).steps;
    const fan = steps[1]!;
    steps = ok(assignAgent(steps, fan.id, 'a2')).steps;
    expect(stepAgentIds(findStep(steps, fan.id)!)).toEqual(['a1', 'a2']);
    steps = ok(assignAgent(steps, fan.id, 'a3')).steps;
    steps = ok(assignAgent(steps, fan.id, 'a4')).steps;
    expect(stepAgentIds(findStep(steps, fan.id)!)).toEqual(['a1', 'a2', 'a3', 'a4']);
    expect(assignAgent(steps, fan.id, 'a2').ok).toBe(false);
    expect(assignAgent(steps, steps[0]!.id, 'a1').ok).toBe(true);
    const wait = ok(insertStep(steps, top(0), createStep(steps, 'wait')));
    expect(assignAgent(wait.steps, wait.focusId, 'a1').ok).toBe(false);
  });
});

function updateLanes(steps: Step[], id: string, agents: string[]): Step[] {
  return steps.map((s) =>
    s.id === id && s.kind === 'fanout' ? { ...s, lanes: agents.map((a) => fixed(a)) } : s,
  );
}

describe('conditions', () => {
  it('every fact has a default that is valid and an operator list that fits it', () => {
    for (const fact of Object.keys(CONDITION_FACTS) as ConditionFact[]) {
      const condition = defaultConditionFor(fact);
      expect(opsFor(fact)).toContain(condition.op);
      expect(OPS_BY_KIND[CONDITION_FACTS[fact].kind]).toContain(condition.op);
    }
  });

  it('switching the fact resets the operator and the value to ones that fit', () => {
    const start = defaultConditionFor('check.passed');
    const next = withFact(start, 'files.match');
    expect(next).toMatchObject({ fact: 'files.match', op: 'matches', value: 'src/**' });
    expect(withFact(next, 'files.match')).toBe(next);
    expect(withFact(next, 'gate.decision')).toMatchObject({ op: 'is', value: 'approved' });
  });

  it('offers only earlier steps of the right kind to read a fact from', () => {
    const steps = build(['agent', 'check', 'gate', 'check']);
    const cond = createStep(steps, 'condition');
    const withCond = ok(insertStep(steps, top(4), cond)).steps;
    const upstream = upstreamOf(withCond, cond.id);
    expect(conditionSources(upstream, 'check.passed')).toEqual(['check', 'check_2']);
    expect(conditionSources(upstream, 'files.match')).toEqual(['step']);
    expect(conditionSources(upstream, 'gate.decision')).toEqual(['gate']);
    expect(conditionSources(upstream, 'usage.limit')).toEqual([]);
  });

  it('a loop reads from its own body, so its condition can name the check inside it', () => {
    let steps = build(['loop']);
    const loop = steps[0]!;
    steps = ok(
      insertStep(
        steps,
        { parentId: loop.id, branch: 'body', index: 0 },
        createStep(steps, 'agent', 'a1'),
      ),
    ).steps;
    steps = ok(
      insertStep(
        steps,
        { parentId: loop.id, branch: 'body', index: 1 },
        createStep(steps, 'check'),
      ),
    ).steps;
    const upstream = upstreamOf(steps, loop.id, { forCondition: true });
    expect(conditionSources(upstream, 'check.passed')).toEqual(['check']);
    expect(upstreamOf(steps, loop.id).map((u) => u.name)).toEqual([]);
    expect(
      validateWorkflow({ name: 'x', steps }, CTX).filter((i) => i.kind === 'condition_no_source'),
    ).toEqual([]);
  });
});

describe('template variable chips are scoped to upstream outputs', () => {
  it('the first step only has the run basics', () => {
    const steps = build(['agent', 'check']);
    const groups = chipGroups(steps, steps[0]!.id, { kind: 'manual' }, 0);
    const all = groups.flatMap((g) => g.items);
    expect(all).toContain('input');
    expect(all).not.toContain('previousResult');
    expect(all.some((n) => n.startsWith('steps.'))).toBe(false);
    expect(all).not.toContain('check.tail');
  });

  it('a later step sees the earlier steps outputs by name and as the latest', () => {
    const steps = build(['agent', 'check', 'agent']);
    const groups = chipGroups(steps, steps[2]!.id, { kind: 'manual' }, 2);
    const byTitle = Object.fromEntries(groups.map((g) => [g.title, g.items]));
    expect(byTitle['Latest']).toContain('check.tail');
    expect(byTitle['Latest']).toContain('reply');
    expect(byTitle['Earlier steps']).toContain('steps.step.reply');
    expect(byTitle['Earlier steps']).toContain('steps.check.check.tail');
    expect(byTitle['Run']).toContain('previousResult');
  });

  it('a step does not see its own or later outputs, and trigger chips follow the trigger', () => {
    const steps = build(['agent', 'check', 'agent']);
    const groups = chipGroups(steps, steps[0]!.id, { kind: 'folder', path: 'src', glob: '' }, 0);
    const all = groups.flatMap((g) => g.items);
    expect(all).not.toContain('steps.check.check.tail');
    expect(all).toContain('trigger.file');
    expect(all).not.toContain('trigger.issue.title');
    const github = chipGroups(
      steps,
      steps[0]!.id,
      { kind: 'github', event: 'issue_labelled', label: 'crew' },
      0,
    );
    const outside = github.find((g) => g.title === 'From GitHub');
    expect(outside?.untrusted).toBe(true);
    expect(outside?.items).toContain('trigger.issue.title');
  });

  it('every chip is accepted by the validator as known (no unknown-variable warning)', () => {
    const steps = build(['agent', 'check', 'gate', 'agent']);
    const id = steps[3]!.id;
    const chips = chipGroups(steps, id, { kind: 'manual' }, 3).flatMap((g) => g.items);
    const text = chips.map((c) => `{${c}}`).join(' ');
    const filled = steps.map((s, i) =>
      i === 3 && s.kind === 'agent' ? { ...s, instruction: text } : s,
    );
    const warnings = validateWorkflow({ name: 'x', steps: filled }, CTX).filter(
      (i) => i.kind === 'unknown_variable',
    );
    expect(warnings).toEqual([]);
  });
});

describe('the outline rows', () => {
  it('lists every step in reading order with the same addresses the board uses', () => {
    let steps = build(['agent', 'condition', 'loop']);
    const cond = steps[1]!;
    const loop = steps[2]!;
    steps = ok(
      insertStep(
        steps,
        { parentId: cond.id, branch: 'then', index: 0 },
        createStep(steps, 'notify'),
      ),
    ).steps;
    steps = ok(
      insertStep(
        steps,
        { parentId: loop.id, branch: 'body', index: 0 },
        createStep(steps, 'agent', 'a2'),
      ),
    ).steps;
    const rows = outlineRows(steps);
    const stepRows = rows.filter((r) => r.kind === 'step');
    expect(stepRows.map((r) => r.position)).toEqual(flattenSteps(steps).map((f) => f.position));
    for (const row of stepRows) {
      if (row.kind !== 'step') continue;
      expect(locate(steps, row.stepId)?.address).toEqual(row.address);
    }
    expect(
      rows.filter((r) => r.kind === 'branch').map((r) => (r.kind === 'branch' ? r.label : '')),
    ).toEqual(['If it holds', 'Otherwise', 'Repeat up to 3']);
    // An add row ends every list: the top level, then, else and the loop body.
    expect(rows.filter((r) => r.kind === 'add')).toHaveLength(4);
  });

  it('describes each kind in one short line', () => {
    const ctx = { agentName: (id: string) => ({ a1: 'Maya' })[id] ?? null };
    const steps = build([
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
    ]);
    const lines = steps.map((s) => stepSummary(s, ctx));
    expect(lines[0]).toBe('Maya');
    expect(lines[1]).toBe("The room's test command");
    expect(lines[2]).toBe('Approve or reject');
    expect(lines.every((l) => l.length > 0 && l.length <= 70)).toBe(true);
  });
});

describe('issues for the editors', () => {
  it('groups the validator issues by step and carries the worst case', () => {
    const steps = build(['agent', 'fanout']);
    const draft = { ...draftFromWorkflow(null), name: 'Try', steps };
    const issues = issuesOf(draft, { agentIds: AGENTS });
    expect(issues.worstCase).toBe(worstCaseTurns(steps));
    expect(issues.errors).toBeGreaterThan(0);
    const fan = steps.find((s) => s.kind === 'fanout')!;
    expect(issues.byStep.get(fan.id)?.length).toBeGreaterThan(0);
    expect(issues.general.every((i) => i.stepId === undefined)).toBe(true);
    const clean = issuesOf({ ...draft, steps: build(['agent']) }, { agentIds: AGENTS });
    expect(hasErrors(clean.all)).toBe(false);
  });

  it('says the worst case the way the chalk line does', () => {
    expect(worstCaseText(0)).toBe('Worst case: 0 turns');
    expect(worstCaseText(1)).toBe('Worst case: 1 turn');
    expect(worstCaseText(9)).toBe('Worst case: 9 turns');
  });
});

describe('destructive steps always have their gate', () => {
  it('every git step, destructive or not, is inserted with an approval gate directly before it', () => {
    for (const action of STAGE_ACTIONS) {
      const steps = build(['agent']);
      const stage = { ...(createStep(steps, 'stage') as Extract<Step, { kind: 'stage' }>), action };
      const result = ok(insertStep(steps, top(1), stage));
      const index = result.steps.findIndex((s) => s.id === stage.id);
      expect(result.steps[index - 1], action).toMatchObject({ kind: 'gate', mode: 'approve' });
      const problems = validateWorkflow({ name: 'x', steps: result.steps }, { agentIds: AGENTS });
      expect(
        problems.filter((i) => i.kind === 'gate_before_destructive'),
        action,
      ).toEqual([]);
    }
  });

  it('removing the gate in front of a stage (or the Pick gate of a fan-out) puts a fresh one back', () => {
    let steps = build(['agent']);
    steps = ok(insertStep(steps, top(1), createStep(steps, 'stage'))).steps;
    const gateId = steps[1]!.id;
    const removed = ok(removeStep(steps, gateId));
    expect(removed.steps.map((s) => s.kind)).toEqual(['agent', 'gate', 'stage']);
    expect(removed.notes.join(' ')).toMatch(/approval gate/);

    let fan = build(['agent']);
    fan = ok(insertStep(fan, top(1), createStep(fan, 'fanout', 'a1'))).steps;
    const pick = fan[2]!;
    const again = ok(removeStep(fan, pick.id));
    expect(again.steps.map((s) => s.kind)).toEqual(['agent', 'fanout', 'gate']);
  });

  it('moving a stage away from its gate puts a new gate in front of it', () => {
    let steps = build(['agent', 'check']);
    steps = ok(insertStep(steps, top(2), createStep(steps, 'stage'))).steps;
    expect(steps.map((s) => s.kind)).toEqual(['agent', 'check', 'gate', 'stage']);
    const stage = steps[3]!;
    const moved = ok(moveStep(steps, stage.id, top(0)));
    const index = moved.steps.findIndex((s) => s.id === stage.id);
    expect(moved.steps[index - 1]).toMatchObject({ kind: 'gate', mode: 'approve' });
  });

  it('conditions offer facts only: no fact reads what an agent said', () => {
    for (const fact of Object.keys(CONDITION_FACTS)) {
      expect(fact).not.toMatch(/reply|text|said|message|output/i);
    }
  });
});

describe('step kinds the editors grey out', () => {
  it('every kind can be added (a room handoff needed rooms, which exist now)', () => {
    // rooms exist now: every kind can be added
    for (const info of STEP_KIND_INFO) expect(kindUnavailable(info.kind), info.kind).toBeNull();
    expect(STEP_KIND_INFO.map((k) => k.kind)).toEqual([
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
    ]);
    // One slot per kind, a label of at most three words and a one-line hint
    for (const info of STEP_KIND_INFO) {
      expect(info.label.split(' ').length).toBeLessThanOrEqual(3);
      expect(info.hint.length).toBeGreaterThan(0);
    }
  });
});

describe('the miniature route shown on a card', () => {
  it('lists the top-level steps with short labels and what is inside a loop or a condition', () => {
    const steps = WORKFLOW_TEMPLATES.find((t) => t.id === 'fix-ci-until-green')!;
    const installed = installTemplate(steps, { fixer: ['a1'] });
    if (!installed.ok) throw new Error(installed.error);
    const stops = routePreview(installed.input.steps);
    expect(stops.map((s) => s.label)).toEqual(['Check', 'Loop x3', 'Notify', 'Review']);
    expect(stops[1]!.inside).toEqual(['agent', 'check']);
    expect(stops.every((s) => s.stepId !== '')).toBe(true);
    expect(routePreview([])).toEqual([]);
  });
});

describe('drops next to steps that must stay together (live QA, workflow board)', () => {
  const kinds = (steps: readonly Step[]) => steps.map((s) => s.kind);

  it('a drop between a fan-out and its Pick gate lands after the gate, not as a stray second gate', () => {
    const steps = build(['agent', 'fanout']);
    expect(kinds(steps)).toEqual(['agent', 'fanout', 'gate']);
    const wait = createStep(steps, 'wait');
    const inserted = ok(insertStep(steps, top(2), wait));
    expect(kinds(inserted.steps)).toEqual(['agent', 'fanout', 'gate', 'wait']);
    expect(inserted.notes.join(' ')).toMatch(/stay together/);
    // no second Pick gate, so the engine has nothing to complain about
    const issues = validateWorkflow({ name: 'x', steps: inserted.steps }, { agentIds: AGENTS });
    expect(issues.filter((i) => i.kind === 'pick_needs_fanout')).toEqual([]);
    // a move onto the same slot does the same
    const moved = ok(moveStep(steps, steps[0]!.id, top(2)));
    expect(kinds(moved.steps)).toEqual(['fanout', 'gate', 'agent']);
  });

  it('a drop between an Approve gate and its Stage lands in front of the gate', () => {
    const steps = build(['agent', 'stage']);
    expect(kinds(steps)).toEqual(['agent', 'gate', 'stage']);
    const wait = createStep(steps, 'wait');
    const inserted = ok(insertStep(steps, top(2), wait));
    expect(kinds(inserted.steps)).toEqual(['agent', 'wait', 'gate', 'stage']);
    expect(inserted.notes.join(' ')).toMatch(/in front of the git step/);
  });

  it('Alt+Down on the step before a gate and its Stage goes over both', () => {
    const steps = build(['agent', 'stage']);
    const gateAndStage = steps.slice(1).map((s) => s.id);
    const nudged = ok(nudgeStep(steps, steps[0]!.id, 1));
    expect(kinds(nudged.steps)).toEqual(['gate', 'stage', 'agent']);
    expect(nudged.steps.slice(0, 2).map((s) => s.id)).toEqual(gateAndStage);
  });

  it('a Pick gate cannot be dragged away or copied on its own', () => {
    const steps = build(['agent', 'fanout']);
    const pick = steps[2]!;
    const moved = moveStep(steps, pick.id, top(0));
    expect(moved.ok).toBe(false);
    if (!moved.ok) expect(moved.error).toMatch(/stays with its fan-out/);
    expect(duplicateStep(steps, pick.id).ok).toBe(false);
    expect(nudgeStep(steps, pick.id, -1).ok).toBe(false);
    // an ordinary gate still moves freely
    const plain = build(['agent', 'gate']);
    expect(kinds(ok(moveStep(plain, plain[1]!.id, top(0))).steps)).toEqual(['gate', 'agent']);
  });

  it('a face dropped on a fan-out with four agents says no instead of doing nothing', () => {
    let steps = build(['fanout']);
    const fan = steps[0]!;
    steps = ok(assignAgent(steps, fan.id, 'a2')).steps;
    steps = ok(assignAgent(steps, fan.id, 'a3')).steps;
    steps = ok(assignAgent(steps, fan.id, 'a4')).steps;
    expect(stepAgentIds(findStep(steps, fan.id)!)).toHaveLength(4);
    const refused = assignAgent(steps, fan.id, 'a5');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error).toMatch(/four lanes/);
  });
});
