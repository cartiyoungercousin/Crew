// The plan checklist from the tool events

import { describe, expect, it } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import { createAgentState, reduceAgent } from '@shared/agentReducer';
import type { AgentEvent, RawAgentEvent } from '@shared/events';
import { buildPlanView } from '@shared/planChecklist';
import { StreamParser } from './streamParser';

const config: AgentConfig = {
  id: 'a1',
  name: 'Nova',
  role: 'Lead',
  color: '#f28b82',
  voice: null,
  voiceMuted: false,
  workspacePath: 'C:\\ws',
  model: null,
  adapter: 'claude-cli',
  permissionProfile: 'ask',
};

const line = (o: unknown) => JSON.stringify(o) + '\n';
let messageCounter = 0;
const assistant = (content: unknown[], extra: Record<string, unknown> = {}) =>
  line({
    type: 'assistant',
    message: { id: `msg_${++messageCounter}`, role: 'assistant', content },
    ...extra,
  });
const toolUse = (id: string, name: string, input: Record<string, unknown>) => ({
  type: 'tool_use',
  id,
  name,
  input,
});
const created = (toolUseId: string, taskId: string) =>
  line({
    type: 'user',
    message: {
      content: [
        { type: 'tool_result', tool_use_id: toolUseId, content: `Task #${taskId} created` },
      ],
    },
    tool_use_result: { task: { id: taskId, subject: 's' } },
    parent_tool_use_id: null,
  });

function run(chunks: string[], initial = createAgentState(config)) {
  const raw: RawAgentEvent[] = [];
  const parser = new StreamParser({
    agentId: 'a1',
    turnId: 't1',
    workspace: 'C:\\ws',
    profile: 'ask',
    emit: (e) => raw.push(e),
    now: () => 1_700_000_000_000,
  });
  const states = [initial];
  let seq = 0;
  const feed = (chunk: string) => {
    const before = raw.length;
    parser.push(chunk);
    for (const e of raw.slice(before)) {
      seq += 1;
      states.push(
        reduceAgent(states.at(-1)!, { ...e, seq, ts: 1_700_000_000_000 + seq } as AgentEvent),
      );
    }
  };
  chunks.forEach(feed);
  return { states, final: states.at(-1)!, feed };
}

/** the checklist after each event, without the repeats (events that did not touch the plan) */
const viewsOf = (states: { todos: Parameters<typeof buildPlanView>[0] }[]) => {
  const out: NonNullable<ReturnType<typeof buildPlanView>>[] = [];
  for (const s of states) {
    const view = buildPlanView(s.todos);
    if (view === null) continue;
    if (JSON.stringify(out.at(-1)) !== JSON.stringify(view)) out.push(view);
  }
  return out;
};

describe('the plan checklist from TodoWrite', () => {
  const plan = (statuses: ('pending' | 'in_progress' | 'completed')[]) =>
    assistant([
      toolUse(`t${messageCounter}`, 'TodoWrite', {
        todos: [
          { content: 'Read the code', status: statuses[0], activeForm: 'Reading the code' },
          { content: 'Fix the bug', status: statuses[1], activeForm: 'Fixing the bug' },
          { content: 'Run the tests', status: statuses[2], activeForm: 'Running the tests' },
        ],
      }),
    ]);

  it('shows the plan when the agent writes it, and nothing before', () => {
    const { states } = run([plan(['in_progress', 'pending', 'pending'])]);
    expect(buildPlanView(states[0]!.todos)).toBeNull();
    const view = buildPlanView(states.at(-1)!.todos)!;
    expect(view.summary).toBe('0/3 done');
    expect(view.current?.label).toBe('Reading the code');
  });

  it('follows the updates: each rewrite moves the checklist along, in place', () => {
    const { states, final } = run([
      plan(['in_progress', 'pending', 'pending']),
      plan(['completed', 'in_progress', 'pending']),
      plan(['completed', 'completed', 'in_progress']),
    ]);
    const views = viewsOf(states);
    expect(views.map((v) => v.summary)).toEqual(['0/3 done', '1/3 done', '2/3 done']);
    expect(views.map((v) => v.current?.label)).toEqual([
      'Reading the code',
      'Fixing the bug',
      'Running the tests',
    ]);
    // the same three rows all the way through (what lets the card animate a tick instead of
    // redrawing)
    expect(new Set(views.map((v) => v.items.map((i) => i.key).join('|'))).size).toBe(1);
    expect(buildPlanView(final.todos)!.allDone).toBe(false);
  });

  it('completes: the last rewrite leaves nothing to do', () => {
    const { final } = run([
      plan(['in_progress', 'pending', 'pending']),
      plan(['completed', 'completed', 'completed']),
    ]);
    const view = buildPlanView(final.todos)!;
    expect(view).toMatchObject({ allDone: true, percent: 100, current: null });
  });

  it('keeps the plan after the turn ends (it is still the agent’s plan)', () => {
    const { final } = run([
      plan(['completed', 'in_progress', 'pending']),
      line({ type: 'result', subtype: 'success', is_error: false, result: 'ok' }),
    ]);
    expect(final.busy).toBe(false);
    expect(buildPlanView(final.todos)!.summary).toBe('1/3 done');
  });

  it('ignores a subagent’s own list', () => {
    const { final } = run([
      plan(['in_progress', 'pending', 'pending']),
      assistant(
        [toolUse('s1', 'TodoWrite', { todos: [{ content: 'Other', status: 'pending' }] })],
        {
          parent_tool_use_id: 'task1',
        },
      ),
    ]);
    expect(buildPlanView(final.todos)!.total).toBe(3);
  });
});

describe('the plan checklist from TaskCreate and TaskUpdate (the newer models)', () => {
  const create = (id: string, subject: string, activeForm?: string) =>
    assistant([
      toolUse(id, 'TaskCreate', {
        subject,
        description: 'd',
        ...(activeForm ? { activeForm } : {}),
      }),
    ]);

  it('builds the list as tasks are created and ticks them off with updates', () => {
    const { states, final } = run([
      create('c1', 'Write the parser', 'Writing the parser'),
      created('c1', '1'),
      create('c2', 'Test it'),
      created('c2', '2'),
      assistant([toolUse('u1', 'TaskUpdate', { taskId: '1', status: 'in_progress' })]),
      assistant([toolUse('u2', 'TaskUpdate', { taskId: '1', status: 'completed' })]),
      assistant([toolUse('u3', 'TaskUpdate', { taskId: '2', status: 'in_progress' })]),
      assistant([toolUse('u4', 'TaskUpdate', { taskId: '2', status: 'completed' })]),
    ]);
    const views = viewsOf(states);
    // 1 created, 2 created, 1 in progress, 1 done, 2 in progress, 2 done
    expect(views.map((v) => v.summary)).toEqual([
      '0/1 done',
      '0/2 done',
      '0/2 done',
      '1/2 done',
      '1/2 done',
      '2/2 done',
    ]);
    expect(views.map((v) => v.current?.label ?? null)).toEqual([
      'Write the parser', // the first step, not started
      'Write the parser',
      'Writing the parser',
      'Test it',
      'Test it',
      null,
    ]);
    const view = buildPlanView(final.todos)!;
    expect(view.allDone).toBe(true);
    expect(view.items.map((i) => i.key)).toEqual(['id:1', 'id:2']);
  });

  it('shows the present-tense words for the task in progress', () => {
    const { final } = run([
      create('c1', 'Write the parser', 'Writing the parser'),
      created('c1', '1'),
      assistant([toolUse('u1', 'TaskUpdate', { taskId: '1', status: 'in_progress' })]),
    ]);
    expect(buildPlanView(final.todos)!.current?.label).toBe('Writing the parser');
  });

  it('drops a deleted task from the checklist', () => {
    const { final } = run([
      create('c1', 'A'),
      created('c1', '1'),
      create('c2', 'B'),
      created('c2', '2'),
      assistant([toolUse('u1', 'TaskUpdate', { taskId: '1', status: 'deleted' })]),
    ]);
    expect(buildPlanView(final.todos)!.items.map((i) => i.content)).toEqual(['B']);
  });

  it('keeps a long plan collapsed until it is opened', () => {
    const chunks: string[] = [];
    for (let i = 1; i <= 7; i++) {
      chunks.push(create(`c${i}`, `Step ${i}`), created(`c${i}`, String(i)));
    }
    for (let i = 1; i <= 3; i++)
      chunks.push(
        assistant([toolUse(`u${i}`, 'TaskUpdate', { taskId: String(i), status: 'completed' })]),
      );
    const view = buildPlanView(run(chunks).final.todos)!;
    expect(view.summary).toBe('3/7 done');
    expect(view.longList).toBe(true);
  });
});
