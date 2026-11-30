// Scripted, realistic event sequences for the mock agent

import { basename, join } from 'node:path';
import type {
  AgentEventPayloads,
  AgentEventType,
  ApprovalDecision,
  RawAgentEvent,
  TodoItem,
  ToolKind,
} from '@shared/events';
import { isTestCommand } from '@shared/testCommand';
import { usageLimitNote } from '@shared/usageLimit';

type Base = Pick<RawAgentEvent, 'agentId' | 'turnId'>;

export type Instr =
  | { op: 'wait'; ms: number }
  | { op: 'emit'; build: (base: Base) => RawAgentEvent }
  | { op: 'approval'; tool: string; kind: ToolKind; target: string; toolUseId: string };

export type Resume = ApprovalDecision | undefined;
export type Script<R = void> = Generator<Instr, R, Resume>;

export interface ScriptContext {
  workspace: string;
  text: string;
  nextToolUseId(): string;
}

export type ScriptName =
  | 'demo'
  | 'error'
  | 'generic'
  | 'ack'
  | 'writeReport'
  | 'readReport'
  | 'subagents'
  | 'limit'
  | 'guard'
  | 'longPlan';

export function pickScript(text: string): ScriptName {
  const t = text.toLowerCase();
  if (text.startsWith('Handoff from')) return 'ack';
  if (t.includes('demo') || t.includes('all states')) return 'demo';
  if (t.includes('long plan')) return 'longPlan';
  if (t.includes('limit')) return 'limit';
  if (t.includes('guard')) return 'guard';
  if (t.includes('error')) return 'error';
  if (t.includes('write report')) return 'writeReport';
  if (t.includes('read report')) return 'readReport';
  if (t.includes('subagent')) return 'subagents';
  return 'generic';
}

export function reportPath(workspace: string, text: string): string {
  const match = /(?:[A-Za-z]:[\\/]|\/)[^\s"'<>|?*]+/.exec(text);
  const candidate = match?.[0].replace(/[.,;:!)\]]+$/, '');
  if (candidate && /\.\w+$/.test(candidate)) return candidate;
  return join(workspace, 'report.md');
}

const wait = (ms: number): Instr => ({ op: 'wait', ms });

function emit<K extends AgentEventType>(
  type: K,
  payload: AgentEventPayloads[K],
  parentId?: string,
): Instr {
  return {
    op: 'emit',
    // One cast here keeps every call site fully typed by event type.
    build: (base) =>
      ({ ...base, type, payload, ...(parentId ? { parentId } : {}) }) as RawAgentEvent,
  };
}

function* think(ms: number, parentId?: string): Script {
  yield emit('thinking', {}, parentId);
  yield wait(ms);
}

function* readFile(c: ScriptContext, path: string, parentId?: string): Script {
  const id = c.nextToolUseId();
  yield emit('tool_start', { toolUseId: id, tool: 'Read', kind: 'read', target: path }, parentId);
  yield wait(800);
  yield emit('file_read', { path }, parentId);
  yield wait(1000);
  yield emit('tool_result', { toolUseId: id, ok: true }, parentId);
  yield wait(500);
}

function* planStep(c: ScriptContext, summary: string, todos: TodoItem[] = []): Script {
  const id = c.nextToolUseId();
  yield emit('tool_start', { toolUseId: id, tool: 'TodoWrite', kind: 'other', target: summary });
  if (todos.length > 0) yield emit('todos_update', { todos });
  yield wait(3400);
  yield emit('tool_result', { toolUseId: id, ok: true });
  yield wait(500);
}

function* webSearch(c: ScriptContext, query: string, parentId?: string): Script {
  const id = c.nextToolUseId();
  yield emit(
    'tool_start',
    { toolUseId: id, tool: 'WebSearch', kind: 'web', target: query },
    parentId,
  );
  yield wait(2200);
  yield emit('tool_result', { toolUseId: id, ok: true }, parentId);
  yield wait(500);
}

function* webFetch(c: ScriptContext, url: string, parentId?: string): Script {
  const id = c.nextToolUseId();
  yield emit('tool_start', { toolUseId: id, tool: 'WebFetch', kind: 'web', target: url }, parentId);
  yield wait(1500);
  yield emit('tool_result', { toolUseId: id, ok: true }, parentId);
  yield wait(500);
}

function* askApproval(
  c: ScriptContext,
  tool: string,
  kind: ToolKind,
  target: string,
): Script<ApprovalDecision> {
  const decision = yield { op: 'approval', tool, kind, target, toolUseId: c.nextToolUseId() };
  return decision ?? 'deny'; // an unanswered/odd resume is treated as "no"
}

function* doEdit(c: ScriptContext, path: string): Script {
  const id = c.nextToolUseId();
  yield emit('tool_start', { toolUseId: id, tool: 'Edit', kind: 'edit', target: path });
  yield wait(2500);
  yield emit('file_write', { path });
  yield wait(400);
  yield emit('tool_result', { toolUseId: id, ok: true });
  yield wait(600);
}

function* runCommand(
  c: ScriptContext,
  command: string,
  ms: number,
  ok: boolean,
  parentId?: string,
  output?: string,
): Script {
  const id = c.nextToolUseId();
  yield emit(
    'tool_start',
    { toolUseId: id, tool: 'Bash', kind: 'command', target: command },
    parentId,
  );
  yield wait(ms);
  // Like the real stream: the output arrives with the result, just before it.
  if (output) {
    yield emit(
      'tool_output',
      { toolUseId: id, tail: output, tool: 'Bash', isError: !ok },
      parentId,
    );
  }
  yield emit(
    'tool_result',
    ok ? { toolUseId: id, ok } : { toolUseId: id, ok, error: 'exit code 1' },
    parentId,
  );
  if (isTestCommand(command)) yield emit('test_result', { toolUseId: id, command, passed: ok });
  yield wait(400);
}

const MOCK_MODEL = 'claude-sonnet-5-5';
const MOCK_WINDOW = 200_000;

function* announceModel(): Script {
  yield emit('model_info', { model: MOCK_MODEL });
}

const contextAt = (used: number) => emit('context_usage', { used, window: MOCK_WINDOW });

const todo = (content: string, status: TodoItem['status'], activeForm?: string): TodoItem => ({
  content,
  status,
  ...(activeForm ? { activeForm } : {}),
});

const DEMO_STEPS: readonly [string, string][] = [
  ['Read the README', 'Reading the README'],
  ['Research VRM practices', 'Researching VRM practices'],
  ['Edit src/app.ts', 'Editing src/app.ts'],
  ['Run the tests', 'Running the tests'],
];
const demoPlan = (done: number): TodoItem[] =>
  DEMO_STEPS.map(([content, active], i) =>
    todo(content, i < done ? 'completed' : i === done ? 'in_progress' : 'pending', active),
  );

const FAILING_TESTS = [
  '> app@1.0.0 test',
  '> vitest run',
  '',
  ' ❯ src/app.test.ts (4 tests | 2 failed)',
  '   ✓ renders the title',
  '   ✓ loads the config',
  '   × saves the draft: expected 2 to be 3',
  '   × rejects an empty name: expected undefined to throw',
  '',
  ' Test Files  1 failed (1)',
  '      Tests  2 failed | 2 passed (4)',
].join('\n');

const PASSING_TESTS = [
  '> app@1.0.0 test',
  '> vitest run',
  '',
  ' ✓ src/app.test.ts (4 tests) 38ms',
  '',
  ' Test Files  1 passed (1)',
  '      Tests  4 passed (4)',
].join('\n');

function* reply(text: string, chunkMs = 220): Script {
  const words = text.split(' ');
  const size = 3;
  for (let i = 0; i < words.length; i += size) {
    const chunk = words.slice(i, i + size).join(' ') + (i + size < words.length ? ' ' : '');
    yield emit('message_delta', { text: chunk });
    yield wait(chunkMs);
  }
  yield emit('message_done', { text });
  yield wait(300);
}

const usage = (total: number, output: number) => {
  const input = Math.round(total * 0.08);
  const cacheWrite = Math.round(total * 0.12);
  return { input, cacheWrite, cacheRead: total - input - cacheWrite, output };
};

const shorten = (text: string, max: number) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? line.slice(0, max - 1).trimEnd() + '…' : line;
};

export function* demoScript(c: ScriptContext): Script {
  yield* announceModel();
  yield emit('instructions_loaded', {
    path: `${c.workspace.replace(/[\\/]+$/, '')}/CLAUDE.md`,
    memory: 'Project',
    reason: 'session_start',
  });
  yield contextAt(24_000);
  yield* think(1800);
  yield* planStep(c, '4 todos: read, research, edit, test', demoPlan(0));
  yield* readFile(c, 'README.md');
  yield emit('todos_update', { todos: demoPlan(1) });
  yield contextAt(38_000);
  yield* think(800);
  yield* webSearch(c, 'VRM character animation best practices');
  yield emit('todos_update', { todos: demoPlan(2) });
  yield contextAt(61_000);
  yield* think(1200);

  yield* reply(
    'I found what I need. Next I will update src/app.ts, which needs your approval, so press Allow when the hand goes up.',
  );
  const edit = yield* askApproval(c, 'Edit', 'edit', 'src/app.ts');
  if (edit === 'deny') {
    yield wait(2000); // blocked state stays visible for a moment
  } else {
    yield* think(800);
    yield* doEdit(c, 'src/app.ts');
    yield emit('todos_update', { todos: demoPlan(3) });
  }
  yield contextAt(88_000);

  yield* runCommand(c, 'npm test', 2200, false, undefined, FAILING_TESTS);
  yield emit('error', { message: '2 tests failed', command: 'npm test' });
  yield contextAt(112_000);
  yield wait(1800);
  yield* think(1000);

  // A subagent does some research; its events carry parentId
  const subId = 'sub-1';
  const taskId = c.nextToolUseId();
  yield emit('tool_start', {
    toolUseId: taskId,
    tool: 'Agent',
    kind: 'subagent',
    target: 'Research VRM licensing',
  });
  yield wait(700);
  yield emit('subagent_start', { subagentId: subId, description: 'Research VRM licensing' });
  yield wait(900);
  yield* think(900, subId);
  yield* readFile(c, 'docs/licenses.md', subId);
  yield* webFetch(c, 'https://vrm.dev/en/licenses/', subId);
  yield emit('subagent_end', { subagentId: subId, ok: true });
  yield wait(300);
  yield emit('tool_result', { toolUseId: taskId, ok: true });
  yield wait(400);

  // The context is nearly full: the CLI compacts the conversation (no model call from Crew)
  yield contextAt(152_000);
  yield emit('compaction', { phase: 'start' });
  yield wait(1800);
  yield emit('compaction', { phase: 'end', preTokens: 152_000 });
  yield contextAt(41_000);

  yield* runCommand(c, 'npm test', 1100, true, undefined, PASSING_TESTS);
  yield emit('todos_update', { todos: demoPlan(4) });
  yield contextAt(47_000);

  yield* reply(
    'The tests pass again after the fix. Last step is git push. Press Deny when it asks to see the blocked state, or Allow to let it run.',
  );
  const push = yield* askApproval(c, 'Bash', 'command', 'git push');
  if (push === 'deny') {
    yield wait(2200);
    yield* think(800);
  } else {
    yield* think(800);
    yield* runCommand(c, 'git push', 2000, true);
  }

  yield* reply(
    `All done. I read README.md, researched VRM licensing, edited src/app.ts and recovered from a failing test. ` +
      `${push === 'deny' ? 'I did not push because you denied it.' : 'The changes are pushed.'} ` +
      `Send any other message for a shorter run.`,
  );
  yield emit('turn_end', { reason: 'done', usage: usage(18_432, 2_210), contextWindow: 200_000 });
}

/** A short turn that fails */
export function* errorScript(c: ScriptContext): Script {
  yield* announceModel();
  yield contextAt(18_000);
  yield* think(1000);
  yield* readFile(c, 'src/index.ts');
  yield* runCommand(
    c,
    'npm run build',
    2200,
    false,
    undefined,
    "src/index.ts(3,20): error TS2307: Cannot find module './util'.",
  );
  yield emit('error', {
    message: "Cannot find module './util'",
    command: 'npm run build',
  });
  yield wait(1500);
  yield emit('turn_end', { reason: 'error', usage: usage(4_120, 310) });
}

/** The default coding turn */
export function* genericScript(c: ScriptContext): Script {
  const steps: readonly [string, string][] = [
    ['Read the code', 'Reading the code'],
    ['Edit src/app.ts', 'Editing src/app.ts'],
    ['Run the tests', 'Running the tests'],
  ];
  const plan = (done: number): TodoItem[] =>
    steps.map(([content, active], i) =>
      todo(content, i < done ? 'completed' : i === done ? 'in_progress' : 'pending', active),
    );
  yield* announceModel();
  yield contextAt(20_000);
  yield* think(1200);
  yield* planStep(c, '3 todos: read, edit, test', plan(0));
  yield* readFile(c, 'src/index.ts');
  yield* readFile(c, 'src/app.ts');
  yield emit('todos_update', { todos: plan(1) });
  yield contextAt(29_000);
  yield* think(1400);

  const edit = yield* askApproval(c, 'Edit', 'edit', 'src/app.ts');
  if (edit === 'deny') {
    yield wait(1800);
    yield* reply('Understood, I will leave src/app.ts as it is.');
    yield emit('turn_end', { reason: 'denied', usage: usage(3_050, 180) });
    return;
  }
  yield* think(700);
  yield* doEdit(c, 'src/app.ts');
  yield emit('todos_update', { todos: plan(2) });
  yield* runCommand(c, 'npm test', 2400, true, undefined, PASSING_TESTS);
  yield emit('todos_update', { todos: plan(3) });
  yield contextAt(34_000);

  yield* reply(
    // The first line is a clear, recognisable result
    `Research notes: ${shorten(c.text, 60)}\n\nI updated src/app.ts and the tests pass.`,
  );
  yield emit('turn_end', { reason: 'done', usage: usage(9_870, 840) });
}

export function* limitScript(c: ScriptContext): Script {
  yield* announceModel();
  yield contextAt(96_000);
  yield* think(1200);
  yield* readFile(c, 'src/index.ts');
  const resetsAt = Date.now() + 150 * 60 * 1000;
  yield emit('usage_limit', { status: 'warning', resetsAt, limitType: 'five_hour' });
  yield* think(1500);
  yield emit('usage_limit', { status: 'rejected', resetsAt, limitType: 'five_hour' });
  yield* reply(usageLimitNote(resetsAt, Date.now()));
  yield emit('turn_end', { reason: 'error', usage: usage(2_200, 40) });
}

export function* guardScript(c: ScriptContext): Script {
  yield* announceModel();
  yield contextAt(31_000);
  yield* think(1400);
  yield* readFile(c, 'src/index.ts');
  yield emit('guard_block', {
    ruleId: 'builtin:git-push',
    reason:
      'git push is blocked by your guard rules. Change the rule to Ask if you want to approve pushes.',
    tool: 'Bash',
    target: 'git push origin main',
  });
  yield wait(2500);
  yield* think(900);
  yield* reply('The push was blocked by a guard rule, so I left the commit local.');
  yield emit('turn_end', { reason: 'done', usage: usage(3_300, 210) });
}

/** Acknowledges a handoff: a short quiet turn (no approvals), so handoffs are easy to try */
export function* ackScript(c: ScriptContext): Script {
  yield* think(1400);
  const sender = /^Handoff from ([^(\n:]+)/.exec(c.text)?.[1]?.trim() ?? 'a teammate';
  yield* reply(`Got it from ${sender}. I read the handoff and I am on it.`);
  yield emit('turn_end', { reason: 'done', usage: usage(1_850, 160) });
}

// Writes report.md: asks first (like a real Write), then emits file_write so others can read it.
export function* writeReportScript(c: ScriptContext): Script {
  const path = reportPath(c.workspace, c.text);
  yield* think(1000);
  const decision = yield* askApproval(c, 'Write', 'edit', path);
  if (decision === 'deny') {
    yield wait(1500);
    yield* reply('Understood, I will not write the report.');
    yield emit('turn_end', { reason: 'denied', usage: usage(1_900, 90) });
    return;
  }
  const id = c.nextToolUseId();
  yield emit('tool_start', { toolUseId: id, tool: 'Write', kind: 'edit', target: path });
  yield wait(1400);
  yield emit('file_write', { path });
  yield wait(400);
  yield emit('tool_result', { toolUseId: id, ok: true });
  yield wait(600);
  yield* reply(
    `I wrote ${basename(path)}. Ask another agent to "read report" to see the delivery.`,
  );
  yield emit('turn_end', { reason: 'done', usage: usage(2_400, 260) });
}

export function* readReportScript(c: ScriptContext): Script {
  const path = reportPath(c.workspace, c.text);
  yield* think(900);
  yield* readFile(c, path);
  yield* think(700);
  yield* reply(`I read ${basename(path)}.`);
  yield emit('turn_end', { reason: 'done', usage: usage(2_100, 140) });
}

export function* subagentsScript(c: ScriptContext): Script {
  const a = 'sub-a';
  const b = 'sub-b';
  yield* think(1000);
  const taskA = c.nextToolUseId();
  const taskB = c.nextToolUseId();
  yield emit('tool_start', {
    toolUseId: taskA,
    tool: 'Agent',
    kind: 'subagent',
    target: 'Survey the docs',
  });
  yield wait(500);
  yield emit('subagent_start', { subagentId: a, description: 'Survey the docs' });
  yield wait(700);
  yield emit('tool_start', {
    toolUseId: taskB,
    tool: 'Agent',
    kind: 'subagent',
    target: 'Check the licensing',
  });
  yield wait(500);
  yield emit('subagent_start', { subagentId: b, description: 'Check the licensing' });
  yield wait(900);

  yield* think(800, a);
  yield* readFile(c, 'docs/overview.md', a);
  yield* think(500, b);
  yield* webSearch(c, 'VRM license terms', b);
  yield* readFile(c, 'docs/notes.md', a);
  yield* webFetch(c, 'https://vrm.dev/en/licenses/', b);
  yield emit('subagent_end', { subagentId: a, ok: true });
  yield wait(300);
  yield emit('tool_result', { toolUseId: taskA, ok: true });
  yield wait(300);
  yield* think(1500, b);
  yield emit('subagent_end', { subagentId: b, ok: true });
  yield wait(300);
  yield emit('tool_result', { toolUseId: taskB, ok: true });
  yield wait(900);

  yield* reply('Both helpers are back. The docs are surveyed and the licensing is clear.');
  yield emit('turn_end', { reason: 'done', usage: usage(6_200, 520) });
}

const LONG_PLAN_STEPS: readonly [string, string][] = [
  ['Read the project notes', 'Reading the project notes'],
  ['Sketch the data model', 'Sketching the data model'],
  ['Write the storage layer', 'Writing the storage layer'],
  ['Build the list screen', 'Building the list screen'],
  ['Add the shopping list view', 'Adding the shopping list view'],
  ['Write the tests', 'Writing the tests'],
  ['Update the README', 'Updating the README'],
];
const longPlan = (done: number): TodoItem[] =>
  LONG_PLAN_STEPS.map(([content, active], i) =>
    todo(content, i < done ? 'completed' : i === done ? 'in_progress' : 'pending', active),
  );

export function* longPlanScript(c: ScriptContext): Script {
  yield* announceModel();
  yield contextAt(18_000);
  yield* think(900);
  yield* planStep(c, '7 todos', longPlan(0));
  for (let done = 1; done <= LONG_PLAN_STEPS.length; done++) {
    yield wait(1700);
    yield emit('todos_update', { todos: longPlan(done) });
  }
  yield wait(600);
  yield* reply('All seven steps are done.');
  yield emit('turn_end', { reason: 'done', usage: usage(3_400, 160) });
}

export const SCRIPTS: Record<ScriptName, (c: ScriptContext) => Script> = {
  demo: demoScript,
  error: errorScript,
  generic: genericScript,
  ack: ackScript,
  writeReport: writeReportScript,
  readReport: readReportScript,
  subagents: subagentsScript,
  limit: limitScript,
  guard: guardScript,
  longPlan: longPlanScript,
};
