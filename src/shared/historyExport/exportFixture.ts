// Recorded turns for the history export's tests: the same events the agents send, folded by the
// real RunBuilder.

import type { AgentEvent } from '../events';
import { EventScript } from '../runFixture';
import { RunBuilder, type RunTurn } from '../runRecord';
import type { ExportContext } from './types';

export const DAY = new Date(2026, 10, 24, 9, 41, 0).getTime();

export function record(
  script: EventScript,
  meta = { agentName: 'Maria', roomId: 'room-1', terminal: false },
): RunTurn {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, meta);
  for (const event of script.events.slice(1)) builder.push(event);
  return builder.turn;
}

export function ctx(overrides: Partial<ExportContext> = {}): ExportContext {
  return {
    scope: 'project',
    name: 'Billing',
    rangeLabel: 'Last 7 days',
    projectRoot: 'C:\\Users\\maria\\code\\billing',
    now: DAY + 5 * 3600_000,
    colors: { 'agent-1': '#f28b82', 'agent-2': '#74b9e8' },
    ...overrides,
  };
}

// A turn with everything the export condenses
export function richTurn(
  options: {
    agentId?: string;
    turnId?: string;
    agentName?: string;
    start?: number;
    prompt?: string;
    outcome?: 'done' | 'error' | 'stopped';
  } = {},
): RunTurn {
  const s = new EventScript(
    options.agentId ?? 'agent-1',
    options.turnId ?? 'turn-1',
    options.start ?? DAY,
  );
  s.start(options.prompt ?? 'Fix the login redirect on Safari');
  s.push('model_info', { model: 'claude-sonnet-5-5' });
  for (const f of [
    'README.md',
    'src/auth/session.ts',
    'src/auth/login.tsx',
    'package.json',
    'src/lib/format.ts',
    'tests/session.test.ts',
  ])
    s.tool('Read', 'read', `C:\\Users\\maria\\code\\billing\\${f.replace(/\//g, '\\')}`, {
      ms: 300,
    });
  for (const q of ['redirect', 'safari', 'location.href']) s.tool('Grep', 'read', q, { ms: 400 });
  for (const f of [
    'src/auth/session.ts',
    'tests/session.test.ts',
    'src/auth/login.tsx',
    'src/ui/theme.css',
  ]) {
    s.tool('Edit', 'edit', `C:\\Users\\maria\\code\\billing\\${f.replace(/\//g, '\\')}`, {
      ms: 500,
    });
    s.push('file_write', { path: `C:\\Users\\maria\\code\\billing\\${f.replace(/\//g, '\\')}` });
  }
  const test1 = s.tool('Bash', 'command', 'npm test', {
    ms: 4000,
    ok: false,
    error: 'Exit code 1\n2 tests failed',
    output: 'Tests  2 failed | 10 passed (12)',
  });
  s.push('test_result', { toolUseId: test1, command: 'npm test', passed: false });
  const npm = s.ask('Bash', 'command', 'npm install left-pad', 'allow_once', {
    waitMs: 6000,
    dangerReason: 'installs a package',
  });
  s.begin('Bash', 'command', 'npm install left-pad', undefined, npm.toolUseId);
  s.wait(1500);
  s.finish(npm.toolUseId);
  const rm = s.ask('Bash', 'command', 'rm -rf build', 'deny', {
    waitMs: 3000,
    dangerReason: 'deletes files',
  });
  void rm;
  const helper = s.helper('Check how other pages redirect');
  s.tool('Read', 'read', 'C:\\Users\\maria\\code\\billing\\src\\pages\\home.tsx', {
    ms: 300,
    parent: helper,
  });
  s.tool(
    'WebFetch',
    'web',
    'https://developer.mozilla.org/en-US/docs/Web/API/Location/href?utm=1',
    {
      ms: 800,
      parent: helper,
    },
  );
  s.endHelper(helper, true);
  const test2 = s.tool('Bash', 'command', 'npm test', {
    ms: 3500,
    output: 'Tests  12 passed (12)',
  });
  s.push('test_result', { toolUseId: test2, command: 'npm test', passed: true });
  s.say('The redirect now keeps the path. I also fixed the flaky test.');
  s.wait(300);
  s.push('turn_end', {
    reason: options.outcome ?? 'done',
    usage: { input: 1200, cacheRead: 150_000, cacheWrite: 8000, output: 2500 },
  });
  return record(s, { agentName: options.agentName ?? 'Maria', roomId: 'room-1', terminal: false });
}

// A short turn that changes one file (for the multi-agent hand-off cases).
export function shortTurn(options: {
  agentId: string;
  turnId: string;
  agentName: string;
  start: number;
  prompt: string;
  edits?: string[];
  reads?: string[];
  outcome?: 'done' | 'error';
}): RunTurn {
  const s = new EventScript(options.agentId, options.turnId, options.start);
  s.start(options.prompt);
  for (const f of options.reads ?? []) s.tool('Read', 'read', f, { ms: 400 });
  for (const f of options.edits ?? []) {
    s.tool('Edit', 'edit', f, { ms: 600 });
    s.push('file_write', { path: f });
  }
  s.say('Done.');
  s.wait(200);
  s.push('turn_end', { reason: options.outcome ?? 'done' });
  return record(s, { agentName: options.agentName, roomId: 'room-1', terminal: false });
}
