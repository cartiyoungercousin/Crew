import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AgentConfig, PermissionProfile } from '@shared/agent';
import { PERMISSION_PROFILES } from '@shared/agent';
import { CODEX_FORBIDDEN_ARGS, CodexStreamParser, buildCodexArgs } from './codex';
import { GEMINI_FORBIDDEN_ARGS, GeminiStreamParser, buildGeminiArgs } from './gemini';
import { codexUsage, geminiStatsUsage, patchFiles, unwrapShell } from './normalize';
import type { EngineEvent } from './normalize';
import type { EngineStreamOptions } from './streamBase';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

function run(
  Parser: new (o: EngineStreamOptions) => CodexStreamParser | GeminiStreamParser,
  text: string,
  chunk = 0,
  workspace = 'C:\\work\\demo',
) {
  const events: EngineEvent[] = [];
  const onSessionId = vi.fn();
  const onAuthFailure = vi.fn();
  const onSessionLost = vi.fn();
  const parser = new Parser({
    workspace,
    emit: (e) => events.push(e),
    onSessionId,
    onAuthFailure,
    onSessionLost,
  });
  if (chunk > 0) for (let i = 0; i < text.length; i += chunk) parser.push(text.slice(i, i + chunk));
  else parser.push(text);
  parser.end();
  return { events, parser, onSessionId, onAuthFailure, onSessionLost };
}

const types = (events: EngineEvent[]) => events.map((e) => e.type);
const cfg = (profile: PermissionProfile, model: string | null = null) =>
  ({ permissionProfile: profile, model }) as Pick<
    AgentConfig,
    'model' | 'permissionProfile' | 'effort'
  >;

describe('Codex command line', () => {
  it('runs exec with JSON output, the sandbox for the profile and the prompt on stdin', () => {
    expect(buildCodexArgs(cfg('read_only'), null)).toEqual([
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '-',
    ]);
    expect(buildCodexArgs(cfg('ask', 'gpt-5-codex'), 'abc-123')).toEqual([
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      'workspace-write',
      '-m',
      'gpt-5-codex',
      'resume',
      'abc-123',
      '-',
    ]);
  });

  it('never builds a dangerous flag, for any profile, model or session', () => {
    for (const profile of PERMISSION_PROFILES) {
      for (const model of [null, 'gpt-5']) {
        for (const session of [null, 's1']) {
          const args = buildCodexArgs(cfg(profile, model), session);
          for (const bad of CODEX_FORBIDDEN_ARGS) expect(args).not.toContain(bad);
          expect(args.join(' ')).not.toMatch(/danger|yolo|bypass|full-auto/);
        }
      }
    }
  });

  it('refuses a model or session id that could smuggle a flag', () => {
    expect(() => buildCodexArgs(cfg('read_only', '--yolo'), null)).toThrow();
    expect(() => buildCodexArgs(cfg('read_only'), '--last')).toThrow();
  });

  it('sets the effort as model_reasoning_effort for this run, before the sandbox', () => {
    const args = buildCodexArgs({ ...cfg('ask', 'gpt-5'), effort: 'high' }, null);
    expect(args.slice(0, 5)).toEqual([
      'exec',
      '--json',
      '--skip-git-repo-check',
      '-c',
      'model_reasoning_effort=high',
    ]);
    expect(args.indexOf('-c')).toBeLessThan(args.indexOf('--sandbox'));
    expect(buildCodexArgs({ ...cfg('ask'), effort: 'minimal' }, null)).toContain(
      'model_reasoning_effort=minimal',
    );
    // Claude Code's "max" is not a Codex level, and no effort means no -c at all
    expect(buildCodexArgs({ ...cfg('ask'), effort: 'max' }, null)).not.toContain('-c');
    expect(buildCodexArgs(cfg('ask'), null)).not.toContain('-c');
  });

  it('runs a profile Codex does not have in the read-only sandbox', () => {
    for (const profile of ['plan', 'accept_edits', 'auto'] as const) {
      const args = buildCodexArgs(cfg(profile), null);
      expect(args[args.indexOf('--sandbox') + 1]).toBe('read-only');
    }
  });
});

describe('Gemini command line', () => {
  it('runs headless with stream-json and the approval mode for the profile', () => {
    expect(buildGeminiArgs(cfg('read_only'), null)).toEqual([
      '--output-format',
      'stream-json',
      '--approval-mode',
      'default',
    ]);
    expect(buildGeminiArgs(cfg('ask', 'gemini-2.5-pro'), 'u-1')).toEqual([
      '--output-format',
      'stream-json',
      '--approval-mode',
      'auto_edit',
      '-m',
      'gemini-2.5-pro',
      '--resume',
      'u-1',
    ]);
  });

  it('never passes yolo or an allow-list, and never puts the prompt on the command line', () => {
    for (const profile of PERMISSION_PROFILES) {
      const args = buildGeminiArgs(cfg(profile, 'm'), 's');
      for (const bad of GEMINI_FORBIDDEN_ARGS) expect(args).not.toContain(bad);
      expect(args).not.toContain('-p');
      expect(args).not.toContain('--prompt');
    }
  });
});

describe('Codex stream parser', () => {
  it('turns a recorded turn into Crew events, in order', () => {
    const { events, onSessionId } = run(CodexStreamParser, fixture('codex-exec-turn.jsonl'));
    expect(onSessionId).toHaveBeenCalledWith('0199a213-81c0-7800-8aa1-bbab2a035a53');
    expect(types(events)).toEqual([
      'thinking',
      'todos_update',
      'tool_start',
      'tool_output',
      'tool_result',
      'todos_update',
      'tool_start',
      'file_write',
      'tool_result',
      'tool_start',
      'tool_output',
      'test_result',
      'tool_result',
      'todos_update',
      'message_delta',
      'message_done',
      'turn_end',
    ]);
    const starts = events.filter((e) => e.type === 'tool_start').map((e) => e.payload);
    expect(starts).toEqual([
      { toolUseId: 'item_2', tool: 'Bash', kind: 'command', target: 'cat src/sum.test.ts' },
      { toolUseId: 'item_3', tool: 'Edit', kind: 'edit', target: 'src/sum.ts' },
      { toolUseId: 'item_4', tool: 'Bash', kind: 'command', target: 'npm test' },
    ]);
    expect(events.find((e) => e.type === 'test_result')?.payload).toEqual({
      toolUseId: 'item_4',
      command: 'npm test',
      passed: true,
    });
    const end = events.at(-1);
    expect(end).toEqual({
      type: 'turn_end',
      payload: {
        reason: 'done',
        usage: { input: 315, cacheRead: 24448, cacheWrite: 0, output: 122 },
      },
    });
    const todos = events.filter((e) => e.type === 'todos_update').at(-1);
    expect(
      todos?.type === 'todos_update' && todos.payload.todos.every((t) => t.status === 'completed'),
    ).toBe(true);
  });

  it('gives the same events however the stream is chunked', () => {
    const whole = run(CodexStreamParser, fixture('codex-exec-turn.jsonl')).events;
    for (const size of [1, 7, 64]) {
      expect(run(CodexStreamParser, fixture('codex-exec-turn.jsonl'), size).events).toEqual(whole);
    }
  });

  it('shows what the sandbox refused, web searches and MCP calls, and cache writes', () => {
    const { events } = run(CodexStreamParser, fixture('codex-exec-sandbox.jsonl'));
    const results = events.filter((e) => e.type === 'tool_result').map((e) => e.payload);
    expect(results).toEqual([
      { toolUseId: 'item_0', ok: false, error: "Codex's sandbox refused this command." },
      { toolUseId: 'item_1', ok: true },
      { toolUseId: 'item_2', ok: false, error: 'server not reachable' },
    ]);
    const starts = events.filter((e) => e.type === 'tool_start').map((e) => e.payload);
    expect(starts[0]).toMatchObject({ tool: 'PowerShell', target: 'Remove-Item build -Recurse' });
    expect(starts[1]).toMatchObject({ tool: 'WebSearch', kind: 'web' });
    expect(starts[2]).toMatchObject({ tool: 'mcp__docs__search', kind: 'other' });
    expect(events.some((e) => e.type === 'note')).toBe(true);
    expect(events.at(-1)).toEqual({
      type: 'turn_end',
      payload: { reason: 'done', usage: { input: 800, cacheRead: 0, cacheWrite: 200, output: 50 } },
    });
    // Codex never asks Crew: there is no approval card, ever.
    expect(types(events)).not.toContain('tool_request');
  });

  it('says plainly when Codex is not signed in', () => {
    const { events, onAuthFailure, parser } = run(
      CodexStreamParser,
      fixture('codex-exec-auth.jsonl'),
    );
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
    expect(parser.authFailed).toBe(true);
    const error = events.find((e) => e.type === 'error');
    expect(error?.type === 'error' && error.payload.message).toMatch(/codex login/);
    expect(events.at(-1)).toEqual({ type: 'turn_end', payload: { reason: 'error' } });
  });

  it('ignores garbage, unknown types and anything after the end', () => {
    const { events } = run(
      CodexStreamParser,
      'not json\n{"type":"mystery"}\n[1,2]\n{"type":"turn.completed"}\n{"type":"item.completed","item":{"id":"x","type":"agent_message","text":"late"}}\n',
    );
    expect(events).toEqual([{ type: 'turn_end', payload: { reason: 'done' } }]);
  });
});

describe('Gemini stream parser', () => {
  it('turns a recorded turn into Crew events, in order', () => {
    const { events, onSessionId } = run(GeminiStreamParser, fixture('gemini-stream-turn.jsonl'));
    expect(onSessionId).toHaveBeenCalledWith('8f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f');
    expect(types(events)).toEqual([
      'model_info',
      'thinking',
      'tool_start',
      'file_read',
      'tool_output',
      'tool_result',
      'message_delta',
      'message_delta',
      'message_done',
      'tool_start',
      'file_write',
      'tool_output',
      'tool_result',
      'tool_start',
      'tool_output',
      'tool_result',
      'message_delta',
      'message_done',
      'turn_end',
    ]);
    const starts = events.filter((e) => e.type === 'tool_start').map((e) => e.payload);
    expect(starts).toEqual([
      { toolUseId: 'read_file-1', tool: 'Read', kind: 'read', target: 'src\\sum.ts' },
      { toolUseId: 'replace-2', tool: 'Edit', kind: 'edit', target: 'src\\sum.ts' },
      { toolUseId: 'run_shell_command-3', tool: 'Bash', kind: 'command', target: 'npm test' },
    ]);
    expect(events.find((e) => e.type === 'file_write')?.payload).toEqual({ path: 'src\\sum.ts' });
    const denied = events.filter((e) => e.type === 'tool_result').at(-1);
    expect(denied?.payload).toEqual({
      toolUseId: 'run_shell_command-3',
      ok: false,
      error: 'Tool execution denied by policy.',
    });
    expect(events.find((e) => e.type === 'message_done')?.payload).toEqual({
      text: 'The loop stops one item early. Fixing it now.',
    });
    expect(events.at(-1)).toEqual({
      type: 'turn_end',
      payload: {
        reason: 'done',
        usage: { input: 1800, cacheRead: 3200, cacheWrite: 0, output: 321 },
      },
    });
  });

  it('gives the same events however the stream is chunked', () => {
    const whole = run(GeminiStreamParser, fixture('gemini-stream-turn.jsonl')).events;
    for (const size of [1, 13, 100]) {
      expect(run(GeminiStreamParser, fixture('gemini-stream-turn.jsonl'), size).events).toEqual(
        whole,
      );
    }
  });

  it('says plainly when Gemini is not signed in', () => {
    const { events, onAuthFailure } = run(GeminiStreamParser, fixture('gemini-stream-auth.jsonl'));
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
    const error = events.find((e) => e.type === 'error');
    expect(error?.type === 'error' && error.payload.message).toMatch(/sign in/);
    expect(events.at(-1)?.type).toBe('turn_end');
  });
});

describe('normalize', () => {
  it('unwraps shell wrappers', () => {
    expect(unwrapShell("bash -lc 'npm test'")).toEqual({ tool: 'Bash', command: 'npm test' });
    expect(unwrapShell(['bash', '-lc', 'git status'])).toEqual({
      tool: 'Bash',
      command: 'git status',
    });
    expect(
      unwrapShell(
        '"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command "npm test"',
      ),
    ).toEqual({ tool: 'PowerShell', command: 'npm test' });
    expect(unwrapShell('ls -la')).toEqual({ tool: 'Bash', command: 'ls -la' });
  });

  it('reads the files of an apply_patch body', () => {
    expect(
      patchFiles(
        '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-x\n+y\n*** Add File: src/b.ts\n+z\n*** Delete File: old.ts\n*** End Patch',
      ),
    ).toEqual([
      { path: 'src/a.ts', kind: 'update' },
      { path: 'src/b.ts', kind: 'add' },
      { path: 'old.ts', kind: 'delete' },
    ]);
  });

  it('keeps cached input apart from new input', () => {
    expect(codexUsage({ input_tokens: 100, cached_input_tokens: 60, output_tokens: 5 })).toEqual({
      input: 40,
      cacheRead: 60,
      cacheWrite: 0,
      output: 5,
    });
    expect(geminiStatsUsage({ input_tokens: 10, cached: 4, output_tokens: 2 })).toEqual({
      input: 6,
      cacheRead: 4,
      cacheWrite: 0,
      output: 2,
    });
    expect(codexUsage(undefined)).toBeUndefined();
  });
});
