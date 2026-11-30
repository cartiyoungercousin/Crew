import { describe, expect, it } from 'vitest';
import {
  DESTRUCTIVE_STAGE_ACTIONS,
  MAX_WORKFLOW_STEPS,
  STAGE_ACTIONS,
  asLinearAgentSteps,
  confirmStartText,
  countSteps,
  flattenSteps,
  fixed,
  hasErrors,
  isZeroTurn,
  linearAgentSteps,
  needsUnavailableFeature,
  newStep,
  normalizeSteps,
  validateWorkflow,
  worstCaseTurns,
  type AgentStep,
  type Step,
  type WorkflowIssueKind,
} from './workflow';
import { sanitizeSteps } from './workflowDefinition';

const AGENTS = ['a1', 'a2', 'a3', 'a4', 'a5'];

const agent = (name: string, id = 'a1', instruction = ''): Step => ({
  id: '',
  name,
  kind: 'agent',
  agent: fixed(id),
  instruction,
});
const check = (name: string, expect: 'pass' | 'fail' | 'any' = 'any', command = ''): Step => ({
  ...(newStep('check') as Extract<Step, { kind: 'check' }>),
  name,
  expect,
  command,
});
const gate = (name: string, mode: 'approve' | 'review' | 'pick' = 'approve'): Step => ({
  ...(newStep('gate') as Extract<Step, { kind: 'gate' }>),
  name,
  mode,
});
const loop = (name: string, body: Step[], max = 3): Step => ({
  ...(newStep('loop') as Extract<Step, { kind: 'loop' }>),
  name,
  max,
  body,
});
const cond = (name: string, then: Step[], otherwise: Step[] = []): Step => ({
  ...(newStep('condition') as Extract<Step, { kind: 'condition' }>),
  name,
  then,
  else: otherwise,
});
const fanout = (name: string, ids: string[]): Step => ({
  ...(newStep('fanout') as Extract<Step, { kind: 'fanout' }>),
  name,
  lanes: ids.map(fixed),
});
const stage = (name: string, action: (typeof STAGE_ACTIONS)[number]): Step => ({
  ...(newStep('stage') as Extract<Step, { kind: 'stage' }>),
  name,
  action,
  text: 'x',
});

const wf = (steps: Step[], trigger?: Parameters<typeof validateWorkflow>[0]['trigger']) => ({
  name: 'W',
  steps: normalizeSteps(steps),
  ...(trigger ? { trigger } : {}),
});
const kinds = (
  steps: Step[],
  trigger?: Parameters<typeof validateWorkflow>[0]['trigger'],
): WorkflowIssueKind[] => validateWorkflow(wf(steps, trigger), AGENTS).map((i) => i.kind);
const errors = (steps: Step[]) =>
  validateWorkflow(wf(steps), AGENTS)
    .filter((i) => i.severity === 'error')
    .map((i) => i.kind);

describe('worst-case turns', () => {
  it('counts one turn per agent step, a fan-out per lane, a loop as body x max, a condition as its heavier branch', () => {
    expect(worstCaseTurns([])).toBe(0);
    expect(worstCaseTurns([agent('a'), agent('b')])).toBe(2);
    expect(worstCaseTurns([check('c'), gate('g'), newStep('notify'), newStep('wait')])).toBe(0);
    expect(worstCaseTurns([fanout('f', ['a1', 'a2', 'a3'])])).toBe(3);
    expect(worstCaseTurns([loop('l', [agent('fix'), check('c')], 3)])).toBe(3);
    expect(worstCaseTurns([loop('l', [agent('x'), agent('y')], 5)])).toBe(10);
    expect(worstCaseTurns([cond('c', [agent('a'), agent('b')], [agent('c')])])).toBe(2);
    expect(
      worstCaseTurns([agent('plan'), cond('c', [loop('l', [agent('fix')], 2)], []), agent('last')]),
    ).toBe(4);
    expect(isZeroTurn([newStep('notify')])).toBe(true);
    expect(isZeroTurn([agent('a')])).toBe(false);
  });

  it('a rotation is still one turn, and confirm text says "up to N turns"', () => {
    const rot: Step = {
      ...(agent('r') as AgentStep),
      agent: { mode: 'rotation', agentIds: ['a1', 'a2', 'a3'] },
    };
    expect(worstCaseTurns([rot])).toBe(1);
    expect(confirmStartText(1)).toBe('This workflow will start up to 1 agent turn.');
    expect(confirmStartText(4)).toBe('This workflow will start up to 4 agent turns.');
    expect(confirmStartText(0)).toMatch(/no agent turns/);
  });
});

describe('graph validation: the basics', () => {
  it('a good workflow has no issues; a name and at least one step are required', () => {
    expect(validateWorkflow(wf([agent('a'), check('c'), gate('g', 'review')]), AGENTS)).toEqual([]);
    expect(kinds([])).toEqual(['no_steps']);
    expect(
      validateWorkflow({ name: '  ', steps: [agent('a')] }, AGENTS).map((i) => i.kind),
    ).toEqual(['name_empty']);
  });

  it('limits: 24 steps in all (nested ones count), 4 parallel agents (a fan-out sends to 2 to 4)', () => {
    const many = Array.from({ length: MAX_WORKFLOW_STEPS }, (_, i) => agent(`s${i}`));
    expect(validateWorkflow(wf(many), AGENTS)).toEqual([]);
    expect(kinds([...many, agent('one_more')])).toContain('too_many_steps');
    const nested = Array.from({ length: 22 }, (_, i) => agent(`s${i}`));
    expect(kinds([...nested, loop('l', [agent('in1'), agent('in2')])])).toContain('too_many_steps');
    expect(countSteps([loop('l', [agent('x'), cond('c', [agent('y')], [agent('z')])])])).toBe(5);
    expect(errors([fanout('f', ['a1']), gate('p', 'pick')])).toContain('fanout_size');
    expect(errors([fanout('f', ['a1', 'a2', 'a3', 'a4', 'a5']), gate('p', 'pick')])).toContain(
      'fanout_size',
    );
    expect(errors([fanout('f', ['a1', 'a2', 'a3', 'a4']), gate('p', 'pick')])).toEqual([]);
  });

  it('every agent must exist; a role slot left in a saved workflow is an error', () => {
    expect(kinds([agent('a', 'gone')])).toEqual(['missing_agent']);
    expect(kinds([agent('a', '')])).toEqual(['missing_agent']);
    const role: Step = { ...(agent('a') as AgentStep), agent: { mode: 'role', role: 'planner' } };
    expect(kinds([role])).toEqual(['unfilled_role']);
    const rot: Step = {
      ...(agent('a') as AgentStep),
      agent: { mode: 'rotation', agentIds: ['a1', 'gone'] },
    };
    expect(kinds([rot])).toEqual(['missing_agent']);
    const emptyRot: Step = {
      ...(agent('a') as AgentStep),
      agent: { mode: 'rotation', agentIds: [] },
    };
    expect(kinds([emptyRot])).toEqual(['missing_agent']);
  });

  it('names are unique lower-case slugs (they are used in {steps.<name>.<output>})', () => {
    const steps = [agent('same'), agent('same')];
    // normalizeSteps repairs duplicates; validation sees the raw draft too
    expect(validateWorkflow({ name: 'W', steps }, AGENTS).map((i) => i.kind)).toContain(
      'duplicate_name',
    );
    expect(
      validateWorkflow(
        { name: 'W', steps: [{ ...agent('Bad Name'), name: 'Bad Name' }] },
        AGENTS,
      ).map((i) => i.kind),
    ).toContain('bad_name');
    expect(normalizeSteps([agent('same'), agent('same'), agent('')]).map((s) => s.name)).toEqual([
      'same',
      'same_2',
      'agent',
    ]);
    expect(normalizeSteps([agent('x')])[0]?.id).toBe('s1');
  });

  it('template problems: too long is an error, an unavailable variable only a warning', () => {
    const long = agent('a', 'a1', 'x'.repeat(8001));
    expect(errors([long])).toEqual(['template_too_long']);
    const issues = validateWorkflow(wf([agent('a', 'a1', 'use {check.tail}')]), AGENTS);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'unknown_variable', severity: 'warning', step: 0 });
    expect(hasErrors(issues)).toBe(false);
    expect(kinds([check('c'), agent('a', 'a1', 'use {check.tail}')])).toEqual([]);
    expect(kinds([agent('a', 'a1', 'use {steps.later.reply}'), agent('later')])).toEqual([
      'unknown_variable',
    ]);
  });
});

describe('loops: max 1-5, no nesting, a body, and outputs from later laps', () => {
  it('the max must be a whole number from 1 to 5', () => {
    for (const bad of [0, 6, 2.5, -1])
      expect(errors([loop('l', [agent('a'), check('c')], bad)])).toContain('loop_max');
    for (const good of [1, 3, 5])
      expect(errors([loop('l', [agent('a'), check('c')], good)])).toEqual([]);
  });

  it('no loop inside a loop, even through a condition', () => {
    expect(
      errors([loop('outer', [agent('a'), check('c'), loop('inner', [agent('b')])])]),
    ).toContain('nested_loop');
    expect(
      errors([loop('outer', [agent('a'), check('c'), cond('k', [loop('inner', [agent('b')])])])]),
    ).toContain('nested_loop');
    expect(
      errors([loop('one', [agent('a'), check('c')]), loop('two', [agent('b'), check('d')])]),
    ).toEqual([]);
  });

  it('an empty loop is an error; a loop needs a check (a fact) to stop on', () => {
    expect(errors([loop('l', [])])).toContain('loop_empty');
    // until check.passed with no check anywhere upstream or in the body
    expect(errors([loop('l', [agent('a')])])).toContain('condition_no_source');
  });

  it('the body may use outputs the body makes on later laps ({check.tail} in the fixer)', () => {
    expect(kinds([loop('l', [agent('fix', 'a1', 'fix: {check.tail}'), check('c')])])).toEqual([]);
  });

  it('a loop has a max-reached gate: the loop worst case is body x max', () => {
    expect(worstCaseTurns([loop('l', [agent('fix'), check('c')], 5)])).toBe(5);
  });
});

describe('conditions read facts from steps that exist upstream', () => {
  it('a condition needs an earlier step of the right kind (or a named one)', () => {
    expect(errors([cond('c', [agent('a')])])).toContain('condition_no_source');
    expect(errors([check('chk'), cond('c', [agent('a')])])).toEqual([]);
    const named = {
      ...(cond('c', [agent('a')]) as Extract<Step, { kind: 'condition' }>),
      when: { fact: 'check.passed' as const, op: 'is' as const, value: true, of: 'chk' },
    };
    expect(errors([check('chk'), named])).toEqual([]);
    expect(errors([named])).toContain('condition_no_source');
    expect(errors([agent('chk'), named])).toContain('condition_no_source'); // not a check
  });

  it('malformed conditions are errors (unknown fact, wrong comparison, wrong value)', () => {
    const base = cond('c', []) as Extract<Step, { kind: 'condition' }>;
    const bad = (when: unknown) => errors([check('chk'), { ...base, when } as Step]);
    expect(bad({ fact: 'reply.text', op: 'is', value: true })).toContain('condition_invalid');
    expect(bad({ fact: 'check.passed', op: 'gt', value: true })).toContain('condition_invalid');
    expect(bad({ fact: 'check.passed', op: 'is', value: 'yes' })).toContain('condition_invalid');
    expect(bad({ fact: 'check.exitCode', op: 'eq', value: 'zero' })).toContain('condition_invalid');
    expect(bad(undefined)).toContain('condition_invalid');
  });

  it("a files condition may read the trigger's files when no step comes before it", () => {
    const files = {
      ...(cond('c', [agent('a')]) as Extract<Step, { kind: 'condition' }>),
      when: { fact: 'files.match' as const, op: 'matches' as const, value: 'src/**' },
    };
    expect(kinds([files], { kind: 'review', on: 'accepted' })).toEqual([]);
    expect(kinds([files], { kind: 'manual' })).toContain('condition_no_source');
  });
});

describe('fan-out and its mandatory Pick gate', () => {
  it('a fan-out must be followed DIRECTLY by a Pick gate', () => {
    expect(errors([fanout('f', ['a1', 'a2'])])).toContain('fanout_needs_pick');
    expect(errors([fanout('f', ['a1', 'a2']), check('c'), gate('p', 'pick')])).toEqual(
      expect.arrayContaining(['fanout_needs_pick', 'pick_needs_fanout']),
    );
    expect(errors([fanout('f', ['a1', 'a2']), gate('p', 'approve')])).toContain(
      'fanout_needs_pick',
    );
    expect(errors([fanout('f', ['a1', 'a2']), gate('p', 'pick')])).toEqual([]);
  });

  it('a Pick gate only makes sense after a fan-out', () => {
    expect(errors([agent('a'), gate('p', 'pick')])).toContain('pick_needs_fanout');
  });

  it('lanes need different agents, each in its own worktree (folder)', () => {
    expect(errors([fanout('f', ['a1', 'a1']), gate('p', 'pick')])).toContain(
      'fanout_duplicate_agent',
    );
    const shared = validateWorkflow(wf([fanout('f', ['a1', 'a2']), gate('p', 'pick')]), {
      agentIds: AGENTS,
      workspaceOf: () => '/same/folder',
    });
    expect(shared.map((i) => i.kind)).toContain('fanout_shared_workspace');
    const own = validateWorkflow(wf([fanout('f', ['a1', 'a2']), gate('p', 'pick')]), {
      agentIds: AGENTS,
      workspaceOf: (id) => `/ws/${id}`,
    });
    expect(own).toEqual([]);
  });
});

describe('the gate before anything destructive (enforced by validateWorkflow)', () => {
  it.each(STAGE_ACTIONS)('a "%s" stage with no gate directly before it is an error', (action) => {
    expect(errors([agent('a'), stage('s', action)])).toContain('gate_before_destructive');
    expect(errors([stage('s', action)])).toContain('gate_before_destructive');
  });

  it.each(STAGE_ACTIONS)(
    'a "%s" stage directly after an Approve or Review gate has no gate problem',
    (action) => {
      expect(errors([agent('a'), gate('g', 'approve'), stage('s', action)])).not.toContain(
        'gate_before_destructive',
      );
      expect(errors([agent('a'), gate('g', 'review'), stage('s', action)])).not.toContain(
        'gate_before_destructive',
      );
    },
  );

  it('"directly" means the previous step in the same sequence: a step between, or a Pick gate, is not enough', () => {
    expect(errors([gate('g'), check('c'), stage('s', 'push')])).toContain(
      'gate_before_destructive',
    );
    expect(errors([gate('g'), newStep('notify'), stage('s', 'merge')])).toContain(
      'gate_before_destructive',
    );
    expect(errors([fanout('f', ['a1', 'a2']), gate('p', 'pick'), stage('s', 'commit')])).toContain(
      'gate_before_destructive',
    );
  });

  it('a gate outside a branch or loop does not count for a stage inside it', () => {
    expect(errors([gate('g'), check('c'), cond('k', [stage('s', 'publish')])])).toContain(
      'gate_before_destructive',
    );
    expect(errors([check('c'), cond('k', [gate('g'), stage('s', 'publish')])])).not.toContain(
      'gate_before_destructive',
    );
    expect(errors([gate('g'), loop('l', [stage('s', 'discard'), check('c')])])).toContain(
      'gate_before_destructive',
    );
  });

  it('git push, merge, discard, delete and publish are all in the destructive set; only branch, commit and tag run locally', () => {
    for (const a of ['push', 'merge', 'discard', 'delete_branch', 'publish', 'pr'] as const) {
      expect(DESTRUCTIVE_STAGE_ACTIONS).toContain(a);
    }
    for (const a of ['branch', 'commit', 'tag'] as const)
      expect(DESTRUCTIVE_STAGE_ACTIONS).not.toContain(a);
    // an action that needs the integration is flagged
    const issues = validateWorkflow(wf([gate('g'), stage('s', 'push')]), AGENTS);
    expect(issues.find((i) => i.kind === 'needs_integration')?.severity).toBe('warning');
  });
});

describe('other step types', () => {
  it('wait: 1 second to 24 hours, or until a clock time', () => {
    const wait = (w: unknown): Step => ({ ...(newStep('wait') as Step), wait: w }) as Step;
    expect(errors([wait({ mode: 'delay', seconds: 60 })])).toEqual([]);
    expect(errors([wait({ mode: 'delay', seconds: 86_400 })])).toEqual([]);
    expect(errors([wait({ mode: 'delay', seconds: 86_401 })])).toContain('wait_invalid');
    expect(errors([wait({ mode: 'delay', seconds: 0 })])).toContain('wait_invalid');
    expect(errors([wait({ mode: 'until', time: '09:30' })])).toEqual([]);
    expect(errors([wait({ mode: 'until', time: '25:00' })])).toContain('wait_invalid');
    expect(errors([wait({ mode: 'until', time: '9:3' })])).toContain('wait_invalid');
  });

  it('notify text is limited', () => {
    expect(
      errors([
        { ...(newStep('notify') as Extract<Step, { kind: 'notify' }>), text: 'x'.repeat(501) },
      ]),
    ).toContain('notify_invalid');
  });

  describe('a room handoff', () => {
    const handoff = (over: Record<string, string> = {}) =>
      ({ ...newStep('handoff'), room: 'r2', agentId: AGENTS[0]!, ...over }) as Step;
    const kinds = (steps: Step[], context: Parameters<typeof validateWorkflow>[1]) =>
      validateWorkflow(wf(steps), context).map((i) => [i.kind, i.severity]);

    it('needs a room and an agent in it', () => {
      expect(kinds([newStep('handoff')], AGENTS)).toEqual([['handoff_incomplete', 'error']]);
      expect(kinds([handoff({ agentId: '' })], AGENTS)).toEqual([['handoff_incomplete', 'error']]);
    });

    it('is fine when the room exists and the agent is in it (or when rooms are not known)', () => {
      const ctx = {
        agentIds: AGENTS,
        rooms: [{ id: 'r2', name: 'Docs' }],
        roomOf: () => 'r2',
      };
      expect(kinds([handoff()], ctx)).toEqual([]);
      expect(kinds([handoff()], AGENTS)).toEqual([]);
    });

    it('is an error when the room is gone, the agent is gone or the agent moved out', () => {
      const rooms = [{ id: 'r1', name: 'API' }];
      expect(kinds([handoff()], { agentIds: AGENTS, rooms })).toEqual([['handoff_room', 'error']]);
      expect(
        kinds([handoff({ agentId: 'zzz' })], {
          agentIds: AGENTS,
          rooms: [{ id: 'r2', name: 'D' }],
        }),
      ).toEqual([['missing_agent', 'error']]);
      expect(
        kinds([handoff()], {
          agentIds: AGENTS,
          rooms: [{ id: 'r2', name: 'D' }],
          roomOf: () => 'r1',
        }),
      ).toEqual([['handoff_agent_room', 'error']]);
    });

    it('is no longer "unavailable": rooms exist', () => {
      expect(needsUnavailableFeature(validateWorkflow(wf([handoff()]), AGENTS))).toBeUndefined();
    });
  });

  it("a Check not in the room's allow-list is an error (when the list is known)", () => {
    const steps = wf([check('c', 'any', 'rm -rf x')]);
    expect(validateWorkflow(steps, AGENTS)).toEqual([]);
    expect(
      validateWorkflow(steps, { agentIds: AGENTS, allowedChecks: ['npm test'] }).map((i) => i.kind),
    ).toEqual(['check_not_allowed']);
    expect(
      validateWorkflow(wf([check('c', 'any', ' npm   test ')]), {
        agentIds: AGENTS,
        allowedChecks: ['npm test'],
      }),
    ).toEqual([]);
    expect(validateWorkflow(wf([check('c')]), { agentIds: AGENTS, allowedChecks: [] })).toEqual([]);
  });

  it('triggers: invalid ones are errors, GitHub / Linear need an integration, schedules not too often', () => {
    expect(kinds([agent('a')], { kind: 'schedule', cron: 'nonsense' })).toEqual([
      'trigger_invalid',
    ]);
    expect(kinds([agent('a')], { kind: 'schedule', cron: '* * * * *' })).toEqual([
      'trigger_too_frequent',
    ]);
    expect(kinds([agent('a')], { kind: 'schedule', cron: '*/5 * * * *' })).toEqual([]);
    expect(kinds([agent('a')], { kind: 'schedule', cron: '0 9 * * 1-5' })).toEqual([]);
    expect(kinds([agent('a')], { kind: 'github', event: 'issue_labelled', label: 'crew' })).toEqual(
      ['needs_integration'],
    );
    expect(kinds([agent('a')], { kind: 'folder', path: '', glob: '' })).toEqual([
      'trigger_invalid',
    ]);
  });
});

describe('flattening and the simple editor', () => {
  it('flattens depth first with depth and parent', () => {
    const steps = normalizeSteps([
      agent('a'),
      cond('c', [agent('t')], [agent('e')]),
      loop('l', [agent('b'), check('k')]),
    ]);
    expect(flattenSteps(steps).map((f) => [f.step.name, f.depth, f.branch])).toEqual([
      ['a', 0, null],
      ['c', 0, null],
      ['t', 1, 'then'],
      ['e', 1, 'else'],
      ['l', 0, null],
      ['b', 1, 'body'],
      ['k', 1, 'body'],
    ]);
    expect(flattenSteps(steps).map((f) => f.position)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('a linear list of fixed agents converts both ways; anything else is not linear', () => {
    const list = [
      { agentId: 'a1', instructionTemplate: '' },
      { agentId: 'a2', instructionTemplate: 'x {previousResult}' },
    ];
    expect(asLinearAgentSteps(linearAgentSteps(list))).toEqual(list);
    expect(asLinearAgentSteps([agent('a'), check('c')])).toBeNull();
    expect(
      asLinearAgentSteps([
        { ...(agent('a') as AgentStep), agent: { mode: 'rotation', agentIds: ['a1'] } },
      ]),
    ).toBeNull();
  });
});

describe('sanitizeSteps never trusts its input', () => {
  it('copies only known fields with defaults, and rejects unknown kinds and bad nesting', () => {
    const ok = sanitizeSteps([
      {
        kind: 'agent',
        agent: { mode: 'fixed', agentId: 'a1', evil: 1 },
        instruction: 5,
        extra: 'x',
      },
    ]);
    expect(ok.ok && ok.value[0]).toMatchObject({
      kind: 'agent',
      agent: { mode: 'fixed', agentId: 'a1' },
      instruction: '',
    });
    expect(JSON.stringify(ok)).not.toContain('evil');
    expect(sanitizeSteps([{ kind: 'nope' }]).ok).toBe(false);
    expect(sanitizeSteps('x').ok).toBe(false);
    expect(sanitizeSteps([null]).ok).toBe(false);
    let deep: unknown[] = [{ kind: 'notify' }];
    for (let i = 0; i < 8; i++) deep = [{ kind: 'condition', when: {}, then: deep, else: [] }];
    expect(sanitizeSteps(deep).ok).toBe(false);
    const huge = Array.from({ length: 300 }, () => ({ kind: 'notify' }));
    expect(sanitizeSteps(huge).ok).toBe(false);
    const clamped = sanitizeSteps([
      { kind: 'check', command: 'x', expect: 'weird', timeoutSeconds: 99_999 },
    ]);
    expect(clamped.ok && clamped.value[0]).toMatchObject({ expect: 'any', timeoutSeconds: 1800 });
  });
});
