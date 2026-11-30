import { describe, expect, it } from 'vitest';
import {
  flattenSteps,
  hasErrors,
  isZeroTurn,
  needsUnavailableFeature,
  validateWorkflow,
  worstCaseTurns,
  type Step,
} from './workflow';
import { WORKFLOW_TEMPLATES, installTemplate, templateById } from './workflowGallery';
import { buildDryRun } from './workflowPreview';
import { triggerNeedsIntegration } from './workflowTriggers';

function assignAll(templateId: string): { assignments: Record<string, string[]>; ids: string[] } {
  const t = templateById(templateId)!;
  const ids: string[] = [];
  const assignments: Record<string, string[]> = {};
  t.roles.forEach((r, i) => {
    const mine = r.multiple ? [`b${i}x`, `b${i}y`] : [`b${i}`];
    assignments[r.id] = mine;
    ids.push(...mine);
  });
  return { assignments, ids };
}

describe('the templates gallery (15 templates, as data)', () => {
  it('has exactly the fifteen from the spec, in order, with unique ids', () => {
    expect(WORKFLOW_TEMPLATES).toHaveLength(15);
    expect(WORKFLOW_TEMPLATES.map((t) => t.name)).toEqual([
      'Plan → Build → Test → Review',
      'Fix CI until green',
      'Bug triage loop',
      'Issue → PR',
      'Docs writer',
      'Release checklist',
      'Daily standup digest',
      'Refactor with tests guard',
      'Research → Write → Edit',
      'Code review rotation',
      'Dependency update with tests',
      'Weekly cleanup',
      'Bake-off',
      'Inbox drain',
      'Night watch',
    ]);
    expect(new Set(WORKFLOW_TEMPLATES.map((t) => t.id)).size).toBe(15);
  });

  it('ships the budgets from the spec table (per run / per day)', () => {
    const budget = (id: string) => templateById(id)!.budget;
    const rows: [string, number, number | null][] = [
      ['plan-build-test-review', 2, null],
      ['fix-ci-until-green', 3, 6],
      ['bug-triage-loop', 4, 8],
      ['issue-to-pr', 2, 6],
      ['docs-writer', 1, 5],
      ['release-checklist', 1, null],
      ['daily-standup-digest', 0, 0],
      ['refactor-with-tests-guard', 1, null],
      ['research-write-edit', 3, null],
      ['code-review-rotation', 2, 8],
      ['dependency-update', 3, 3],
      ['weekly-cleanup', 1, 1],
      ['bake-off', 3, null],
      ['inbox-drain', 1, 6],
      ['night-watch', 0, 0],
    ];
    for (const [id, perRun, perDay] of rows) expect(budget(id), id).toEqual({ perRun, perDay });
  });

  it("every template's worst case equals its per-run budget, and the two zero-turn ones start no turns", () => {
    for (const t of WORKFLOW_TEMPLATES) {
      expect(worstCaseTurns(t.steps), t.id).toBe(t.budget.perRun);
      expect(isZeroTurn(t.steps), t.id).toBe(t.zeroTurn);
    }
    expect(WORKFLOW_TEMPLATES.filter((t) => t.zeroTurn).map((t) => t.id)).toEqual([
      'daily-standup-digest',
      'night-watch',
    ]);
  });

  it('triggers match the spec: manual, schedules, tests red, folders, review, terminal, task, GitHub', () => {
    const trigger = (id: string) => templateById(id)!.trigger;
    expect(trigger('plan-build-test-review')).toEqual({ kind: 'manual' });
    expect(trigger('fix-ci-until-green')).toEqual({ kind: 'tests', on: 'red' });
    expect(trigger('issue-to-pr')).toMatchObject({
      kind: 'github',
      event: 'issue_labelled',
      label: 'crew',
    });
    expect(trigger('docs-writer')).toEqual({ kind: 'review', on: 'accepted' });
    expect(trigger('daily-standup-digest')).toEqual({ kind: 'schedule', cron: '0 9 * * 1-5' });
    expect(trigger('dependency-update')).toEqual({ kind: 'schedule', cron: '0 10 * * 1' });
    expect(trigger('weekly-cleanup')).toEqual({ kind: 'schedule', cron: '0 16 * * 5' });
    expect(trigger('code-review-rotation')).toEqual({ kind: 'review', on: 'new' });
    expect(trigger('inbox-drain')).toMatchObject({ kind: 'task' });
    expect(trigger('night-watch')).toEqual({ kind: 'terminal' });
  });

  it.each(WORKFLOW_TEMPLATES.map((t) => t.id))(
    '%s installs into a valid workflow with its roles filled (nothing armed)',
    (id) => {
      const t = templateById(id)!;
      const { assignments, ids } = assignAll(id);
      const installed = installTemplate(t, assignments, '/ws');
      expect(installed.ok).toBe(true);
      if (!installed.ok) return;
      const input = installed.input;
      expect(input).toMatchObject({ templateId: id, workspacePath: '/ws', trigger: t.trigger });
      expect(input).not.toHaveProperty('grant');
      // Distinct folders per agent, so a bake-off passes the "own worktree" rule
      const issues = validateWorkflow(
        {
          name: input.name,
          steps: input.steps,
          ...(input.trigger ? { trigger: input.trigger } : {}),
        },
        { agentIds: ids, workspaceOf: (a) => `/ws/${a}` },
      );
      const real = issues.filter((i) => i.severity === 'error');
      expect(real, JSON.stringify(real)).toEqual([]);
      // No role slot is left behind
      expect(JSON.stringify(input.steps)).not.toContain('"mode":"role"');
      // Every step got an id and a unique name
      const flat = flattenSteps(input.steps);
      expect(new Set(flat.map((f) => f.step.id)).size).toBe(flat.length);
      expect(new Set(flat.map((f) => f.step.name)).size).toBe(flat.length);
    },
  );

  it('only the GitHub template cannot be armed yet (it needs the integration)', () => {
    expect(
      WORKFLOW_TEMPLATES.filter((t) => triggerNeedsIntegration(t.trigger)).map((t) => t.id),
    ).toEqual(['issue-to-pr']);
    expect(WORKFLOW_TEMPLATES.filter((t) => t.needs.includes('github')).map((t) => t.id)).toEqual([
      'issue-to-pr',
    ]);
    const t = templateById('issue-to-pr')!;
    const { assignments, ids } = assignAll('issue-to-pr');
    const installed = installTemplate(t, assignments);
    if (!installed.ok) throw new Error('install failed');
    const issues = validateWorkflow(
      {
        name: 'x',
        steps: installed.input.steps,
        ...(installed.input.trigger ? { trigger: installed.input.trigger } : {}),
      },
      ids,
    );
    expect(hasErrors(issues)).toBe(false);
    expect(needsUnavailableFeature(issues)?.kind).toBe('needs_integration');
  });

  it('install maps roles to agents: one agent per role, several for a rotation, and it refuses an unfilled role', () => {
    const rot = installTemplate(templateById('code-review-rotation')!, {
      reviewers: ['r1', 'r2', 'r3'],
      author: ['au'],
    });
    if (!rot.ok) throw new Error('install failed');
    const [review] = rot.input.steps as [Extract<Step, { kind: 'agent' }>];
    expect(review.agent).toEqual({ mode: 'rotation', agentIds: ['r1', 'r2', 'r3'] });

    const bake = installTemplate(templateById('bake-off')!, {
      contender_a: ['x'],
      contender_b: ['y'],
      contender_c: ['z'],
    });
    if (!bake.ok) throw new Error('install failed');
    const fan = bake.input.steps[0] as Extract<Step, { kind: 'fanout' }>;
    expect(fan.lanes).toEqual([
      { mode: 'fixed', agentId: 'x' },
      { mode: 'fixed', agentId: 'y' },
      { mode: 'fixed', agentId: 'z' },
    ]);

    expect(
      installTemplate(templateById('plan-build-test-review')!, { planner: ['a'] }),
    ).toMatchObject({ ok: false, error: expect.stringMatching(/Builder/) });
    expect(
      installTemplate(templateById('plan-build-test-review')!, {
        planner: ['a', 'b'],
        builder: ['c'],
      }),
    ).toMatchObject({ ok: false, error: expect.stringMatching(/one agent/) });
    expect(
      installTemplate(templateById('plan-build-test-review')!, { planner: [''], builder: ['c'] }),
    ).toMatchObject({ ok: false });
    // a template with no roles installs with none
    expect(installTemplate(templateById('night-watch')!, {})).toMatchObject({ ok: true });
  });

  it('installing never mutates the template (it can be installed twice)', () => {
    const t = templateById('plan-build-test-review')!;
    const before = JSON.stringify(t);
    installTemplate(t, { planner: ['a'], builder: ['b'] });
    installTemplate(t, { planner: ['c'], builder: ['d'] });
    expect(JSON.stringify(t)).toBe(before);
  });

  it('the safety rules hold inside the shipped data: the PR is behind a review gate, the tag behind an approve gate', () => {
    const issue = templateById('issue-to-pr')!.steps.map((s) => [
      s.kind,
      s.kind === 'gate' ? s.mode : '',
    ]);
    expect(issue.slice(-2)).toEqual([
      ['gate', 'review'],
      ['stage', ''],
    ]);
    const release = templateById('release-checklist')!.steps.map((s) => s.kind);
    expect(release.indexOf('stage') - 1).toBe(release.indexOf('gate'));
  });

  it('the dry run of an installed template shows the path, instructions, checks and gates', () => {
    const t = templateById('fix-ci-until-green')!;
    const installed = installTemplate(t, { fixer: ['f1'] }, '/ws');
    if (!installed.ok) throw new Error('install failed');
    const workflow = {
      ...installed.input,
      id: 'w',
      createdAt: 0,
      updatedAt: 0,
      trigger: installed.input.trigger!,
      workspacePath: '/ws',
      templateId: t.id,
    };
    const preview = buildDryRun(workflow, {
      agents: [{ id: 'f1', name: 'Fixer', workspacePath: '/ws' }],
      input: '',
      today: '2026-11-18',
      allowedChecksFor: () => ['npm test'],
      testCommandFor: () => 'npm test',
    });
    expect(preview.worstCaseTurns).toBe(3);
    expect(preview.canStart).toBe(true);
    expect(preview.checks.map((c) => c.command)).toEqual(['npm test', 'npm test']);
    expect(preview.gates.map((g) => g.mode)).toEqual(['loop_max', 'review']);
    expect(preview.path.map((p) => p.text)).toEqual(
      expect.arrayContaining([expect.stringMatching(/Repeat up to 3 times/), 'Agent turn: Fixer']),
    );
    expect(preview.instructions[0]?.text).toContain(
      '(check.tail of first_check)'.replace('check.tail of first_check', 'check.tail'),
    );
  });
});
