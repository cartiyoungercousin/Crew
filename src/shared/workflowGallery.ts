import {
  normalizeSteps,
  DEFAULT_CHECK_TIMEOUT_SECONDS,
  type AgentRef,
  type SaveWorkflowInput,
  type Step,
} from './workflow';
import type { Trigger } from './workflowTriggers';

export interface TemplateRole {
  id: string;
  label: string;
  hint: string;
  multiple?: boolean;
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  summary: string;
  roles: TemplateRole[];
  trigger: Trigger;
  // The suggested arming budget: turns per run, and per day (null = manual only, no day budget).
  budget: { perRun: number; perDay: number | null };
  /** True for the templates that start no agent turns at all */
  zeroTurn: boolean;
  needs: ('github' | 'rooms')[];
  steps: Step[];
}

// ---- tiny builders (names are the `{steps.<name>.<output>}` handles)

const role = (id: string): AgentRef => ({ mode: 'role', role: id });
const rotation = (id: string): AgentRef => ({ mode: 'role', role: id, rotation: true });

const agent = (name: string, ref: AgentRef, instruction: string): Step => ({
  id: '',
  name,
  kind: 'agent',
  agent: ref,
  instruction,
});
const check = (name: string, command = '', expect: 'pass' | 'fail' | 'any' = 'any'): Step => ({
  id: '',
  name,
  kind: 'check',
  command,
  expect,
  timeoutSeconds: DEFAULT_CHECK_TIMEOUT_SECONDS,
});
const gate = (
  name: string,
  mode: 'approve' | 'review' | 'pick',
  prompt: string,
  onNegative: 'stop' | 'continue' = mode === 'review' ? 'continue' : 'stop',
): Step => ({ id: '', name, kind: 'gate', mode, prompt, onNegative });
const notify = (name: string, channel: 'buddy' | 'call' | 'sound' | 'os', text: string): Step => ({
  id: '',
  name,
  kind: 'notify',
  channel,
  text,
});

export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    id: 'plan-build-test-review',
    name: 'Plan → Build → Test → Review',
    summary:
      'A planner writes the plan, you approve it, a builder builds it, Crew runs the tests, you review.',
    roles: [
      { id: 'planner', label: 'Planner', hint: 'Writes the plan' },
      { id: 'builder', label: 'Builder', hint: 'Builds it' },
    ],
    trigger: { kind: 'manual' },
    budget: { perRun: 2, perDay: null },
    zeroTurn: false,
    needs: [],
    steps: [
      agent('plan', role('planner'), 'Write a short plan for this:\n\n{input}'),
      gate('approve_plan', 'approve', 'Approve the plan before anything gets built.'),
      agent('build', role('builder'), 'Build this plan:\n\n{steps.plan.reply}'),
      check('test'),
      gate('review_build', 'review', 'Review the build. The test result is on the desk light.'),
    ],
  },
  {
    id: 'fix-ci-until-green',
    name: 'Fix CI until green',
    summary: 'When the tests go red: Crew checks, a fixer tries up to 3 times, you review.',
    roles: [{ id: 'fixer', label: 'Fixer', hint: 'Fixes the failing tests' }],
    trigger: { kind: 'tests', on: 'red' },
    budget: { perRun: 3, perDay: 6 },
    zeroTurn: false,
    needs: [],
    steps: [
      check('first_check'),
      {
        id: '',
        name: 'fix_loop',
        kind: 'loop',
        max: 3,
        until: { fact: 'check.passed', op: 'is', value: true },
        body: [
          agent(
            'fix',
            role('fixer'),
            'The tests are failing. Fix them without changing what they test.\n\nLatest output:\n{check.tail}',
          ),
          check('recheck'),
        ],
      },
      notify('tell_me', 'buddy', 'The fix loop finished: tests passed = {check.passed}.'),
      gate('review_fix', 'review', 'Review the fix.'),
    ],
  },
  {
    id: 'bug-triage-loop',
    name: 'Bug triage loop',
    summary:
      'A reproducer writes a failing test, the check must fail, a fixer loops up to 3 times, you review.',
    roles: [
      { id: 'reproducer', label: 'Reproducer', hint: 'Writes a failing test' },
      { id: 'fixer', label: 'Fixer', hint: 'Fixes the bug' },
    ],
    trigger: { kind: 'manual' },
    budget: { perRun: 4, perDay: 8 },
    zeroTurn: false,
    needs: [],
    steps: [
      agent(
        'reproduce',
        role('reproducer'),
        'Write a failing test that reproduces this bug. Do not fix it:\n\n{input}',
      ),
      check('must_fail', '', 'fail'),
      {
        id: '',
        name: 'fix_loop',
        kind: 'loop',
        max: 3,
        until: { fact: 'check.passed', op: 'is', value: true },
        body: [
          agent(
            'fix',
            role('fixer'),
            'Fix the bug so the failing test passes.\n\nLatest test output:\n{check.tail}',
          ),
          check('verify'),
        ],
      },
      gate('review_fix', 'review', 'Review the fix.'),
    ],
  },
  {
    id: 'issue-to-pr',
    name: 'Issue → PR',
    summary:
      'A labelled GitHub issue becomes a plan, a build, a check and a PR you confirm. (Needs the GitHub integration.)',
    roles: [
      { id: 'planner', label: 'Planner', hint: 'Plans the fix' },
      { id: 'builder', label: 'Builder', hint: 'Builds it' },
    ],
    trigger: { kind: 'github', event: 'issue_labelled', label: 'crew' },
    budget: { perRun: 2, perDay: 6 },
    zeroTurn: false,
    needs: ['github'],
    steps: [
      agent(
        'plan',
        role('planner'),
        'Plan a fix for this issue.\n\nTitle: {trigger.issue.title}\n\n{trigger.issue.body}',
      ),
      gate('approve_plan', 'approve', 'Approve the plan.'),
      agent('build', role('builder'), 'Build this plan:\n\n{steps.plan.reply}'),
      check('test'),
      gate('review_build', 'review', 'Review the build before a PR is opened.'),
      { id: '', name: 'open_pr', kind: 'stage', action: 'pr', text: '{trigger.issue.title}' },
    ],
  },
  {
    id: 'docs-writer',
    name: 'Docs writer',
    summary: 'After a review is accepted, if source files changed, a writer updates the docs.',
    roles: [{ id: 'writer', label: 'Writer', hint: 'Updates the docs' }],
    trigger: { kind: 'review', on: 'accepted' },
    budget: { perRun: 1, perDay: 5 },
    zeroTurn: false,
    needs: [],
    steps: [
      {
        id: '',
        name: 'src_changed',
        kind: 'condition',
        when: { fact: 'files.match', op: 'matches', value: 'src/**' },
        then: [
          agent(
            'write_docs',
            role('writer'),
            'These files changed: {trigger.files}\n\nUpdate the docs to match.',
          ),
          gate('review_docs', 'review', 'Review the docs.'),
        ],
        else: [],
      },
    ],
  },
  {
    id: 'release-checklist',
    name: 'Release checklist',
    summary: 'Tests and build must pass, a writer drafts the changelog, you approve, Crew tags it.',
    roles: [{ id: 'writer', label: 'Writer', hint: 'Writes the changelog' }],
    trigger: { kind: 'manual' },
    budget: { perRun: 1, perDay: null },
    zeroTurn: false,
    needs: [],
    steps: [
      check('tests', '', 'pass'),
      check('build', 'npm run build', 'pass'),
      agent(
        'changelog',
        role('writer'),
        'Write a changelog entry from the commits since the last tag.',
      ),
      gate('approve_release', 'approve', 'Approve the changelog and the tag.'),
      { id: '', name: 'tag_release', kind: 'stage', action: 'tag', text: 'release-{date}' },
      notify('done', 'buddy', 'Release {date} is tagged.'),
    ],
  },
  {
    id: 'daily-standup-digest',
    name: 'Daily standup digest',
    summary: 'Zero turns. Every weekday at 9:00 a templated note from yesterday’s recorded events.',
    roles: [],
    trigger: { kind: 'schedule', cron: '0 9 * * 1-5' },
    budget: { perRun: 0, perDay: 0 },
    zeroTurn: true,
    needs: [],
    steps: [notify('digest', 'buddy', 'Standup for {date}:\n{recap}')],
  },
  {
    id: 'refactor-with-tests-guard',
    name: 'Refactor with tests guard',
    summary:
      'The tests must be green first; after the refactor, red offers a rewind, green goes to review.',
    roles: [{ id: 'refactorer', label: 'Refactorer', hint: 'Does the refactor' }],
    trigger: { kind: 'manual' },
    budget: { perRun: 1, perDay: null },
    zeroTurn: false,
    needs: [],
    steps: [
      check('green_first', '', 'pass'),
      agent('refactor', role('refactorer'), '{input}'),
      check('after'),
      {
        id: '',
        name: 'tests_red',
        kind: 'condition',
        when: { fact: 'check.passed', op: 'is', value: false },
        then: [
          gate(
            'offer_rewind',
            'approve',
            'The tests are red after the refactor. Use the rewind button on the agent to undo it, then reject here.',
          ),
        ],
        else: [gate('review_refactor', 'review', 'The tests are green. Review the refactor.')],
      },
    ],
  },
  {
    id: 'research-write-edit',
    name: 'Research → Write → Edit',
    summary: 'A researcher gathers, a writer drafts, an editor polishes, you review.',
    roles: [
      { id: 'researcher', label: 'Researcher', hint: 'Gathers the facts' },
      { id: 'writer', label: 'Writer', hint: 'Writes the draft' },
      { id: 'editor', label: 'Editor', hint: 'Polishes it' },
    ],
    trigger: { kind: 'manual' },
    budget: { perRun: 3, perDay: null },
    zeroTurn: false,
    needs: [],
    steps: [
      agent('research', role('researcher'), 'Research this and list the key facts:\n\n{input}'),
      agent('draft', role('writer'), ''),
      agent('edit', role('editor'), ''),
      gate('review_piece', 'review', 'Review the finished piece.'),
    ],
  },
  {
    id: 'code-review-rotation',
    name: 'Code review rotation',
    summary:
      'When the review desk gets a folder, the next reviewer in the rotation reads it; you see the notes and may send it back.',
    roles: [
      { id: 'reviewers', label: 'Reviewers', hint: 'Take turns reviewing', multiple: true },
      { id: 'author', label: 'Author', hint: 'Handles a send-back' },
    ],
    trigger: { kind: 'review', on: 'new' },
    budget: { perRun: 2, perDay: 8 },
    zeroTurn: false,
    needs: [],
    steps: [
      agent(
        'review',
        rotation('reviewers'),
        'Review the changes in these files and list problems:\n\n{trigger.files}',
      ),
      gate('notes', 'review', 'Reviewer notes:\n\n{steps.review.reply}'),
      {
        id: '',
        name: 'sent_back',
        kind: 'condition',
        when: { fact: 'gate.decision', op: 'is', value: 'sent_back' },
        then: [agent('address', role('author'), 'Address these review notes:\n\n{gate.note}')],
        else: [],
      },
    ],
  },
  {
    id: 'dependency-update',
    name: 'Dependency update with tests',
    summary: 'Mondays 10:00: update, check, and if red a fixer tries up to twice, then you review.',
    roles: [
      { id: 'updater', label: 'Updater', hint: 'Updates the dependencies' },
      { id: 'fixer', label: 'Fixer', hint: 'Fixes what broke' },
    ],
    trigger: { kind: 'schedule', cron: '0 10 * * 1' },
    budget: { perRun: 3, perDay: 3 },
    zeroTurn: false,
    needs: [],
    steps: [
      agent(
        'update',
        role('updater'),
        'Update the project dependencies to their latest compatible versions.',
      ),
      check('after_update'),
      {
        id: '',
        name: 'tests_red',
        kind: 'condition',
        when: { fact: 'check.passed', op: 'is', value: false },
        then: [
          {
            id: '',
            name: 'fix_loop',
            kind: 'loop',
            max: 2,
            until: { fact: 'check.passed', op: 'is', value: true },
            body: [
              agent(
                'fix',
                role('fixer'),
                'The update broke the tests. Fix it.\n\nLatest output:\n{check.tail}',
              ),
              check('recheck'),
            ],
          },
        ],
        else: [],
      },
      gate('review_update', 'review', 'Review the dependency update.'),
    ],
  },
  {
    id: 'weekly-cleanup',
    name: 'Weekly cleanup',
    summary: 'Fridays 16:00: lint, a cleaner fixes what lint found, lint again, you review.',
    roles: [{ id: 'cleaner', label: 'Cleaner', hint: 'Cleans up lint problems' }],
    trigger: { kind: 'schedule', cron: '0 16 * * 5' },
    budget: { perRun: 1, perDay: 1 },
    zeroTurn: false,
    needs: [],
    steps: [
      check('lint', 'npm run lint'),
      agent(
        'clean',
        role('cleaner'),
        'Fix these lint problems without changing behaviour:\n\n{check.tail}',
      ),
      check('lint_again', 'npm run lint'),
      gate('review_cleanup', 'review', 'Review the cleanup.'),
    ],
  },
  {
    id: 'bake-off',
    name: 'Bake-off',
    summary:
      'The same task to three agents, each in its own worktree; Crew checks each, you pick the winner.',
    roles: [
      { id: 'contender_a', label: 'Contender A', hint: 'Works in its own worktree' },
      { id: 'contender_b', label: 'Contender B', hint: 'Works in its own worktree' },
      { id: 'contender_c', label: 'Contender C', hint: 'Works in its own worktree' },
    ],
    trigger: { kind: 'manual' },
    budget: { perRun: 3, perDay: null },
    zeroTurn: false,
    needs: [],
    steps: [
      {
        id: '',
        name: 'bake',
        kind: 'fanout',
        lanes: [role('contender_a'), role('contender_b'), role('contender_c')],
        instruction: '{input}',
        check: '',
      },
      gate(
        'pick_winner',
        'pick',
        'Pick the version to keep. The others stay until you discard them.',
      ),
    ],
  },
  {
    id: 'inbox-drain',
    name: 'Inbox drain',
    summary:
      'When an agent finishes a task card, the next card in the inbox goes to the agent and then to review.',
    roles: [{ id: 'worker', label: 'Worker', hint: 'Takes the next card' }],
    trigger: { kind: 'task', lane: '', requireNext: true },
    budget: { perRun: 1, perDay: 6 },
    zeroTurn: false,
    needs: [],
    steps: [
      agent('next_card', role('worker'), 'Pick up the next task:\n\n{trigger.next_task}'),
      gate('review_card', 'review', 'Review the finished card.'),
    ],
  },
  {
    id: 'night-watch',
    name: 'Night watch',
    summary: 'Zero turns. A call when a terminal session finishes.',
    roles: [],
    trigger: { kind: 'terminal' },
    budget: { perRun: 0, perDay: 0 },
    zeroTurn: true,
    needs: [],
    steps: [notify('ring', 'call', 'A terminal session finished: {trigger.summary}')],
  },
];

export const templateById = (id: string): WorkflowTemplate | undefined =>
  WORKFLOW_TEMPLATES.find((t) => t.id === id);

export type InstallResult = { ok: true; input: SaveWorkflowInput } | { ok: false; error: string };

export function installTemplate(
  template: WorkflowTemplate,
  assignments: Readonly<Record<string, readonly string[]>>,
  workspacePath = '',
): InstallResult {
  for (const r of template.roles) {
    const ids = assignments[r.id] ?? [];
    if (ids.length === 0 || ids.some((id) => id === '')) {
      return { ok: false, error: `Pick an agent for the "${r.label}" role.` };
    }
    if (!r.multiple && ids.length > 1) {
      return { ok: false, error: `The "${r.label}" role takes one agent.` };
    }
  }
  const resolve = (ref: AgentRef): AgentRef => {
    if (ref.mode !== 'role') return ref;
    const ids = [...(assignments[ref.role] ?? [])];
    return ref.rotation || ids.length > 1
      ? { mode: 'rotation', agentIds: ids }
      : { mode: 'fixed', agentId: ids[0] ?? '' };
  };
  const convert = (list: readonly Step[]): Step[] =>
    list.map((raw): Step => {
      const step = structuredClone(raw);
      if (step.kind === 'agent') step.agent = resolve(step.agent);
      else if (step.kind === 'fanout') {
        step.lanes = step.lanes.map((lane) => {
          const r = resolve(lane);
          return r.mode === 'rotation' ? { mode: 'fixed', agentId: r.agentIds[0] ?? '' } : r;
        });
      } else if (step.kind === 'condition') {
        step.then = convert(step.then);
        step.else = convert(step.else);
      } else if (step.kind === 'loop') step.body = convert(step.body);
      return step;
    });
  return {
    ok: true,
    input: {
      name: template.name.slice(0, 60),
      steps: normalizeSteps(convert(template.steps)),
      trigger: structuredClone(template.trigger),
      workspacePath,
      templateId: template.id,
    },
  };
}
