import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import type { DiscoveryMode } from '@shared/external';
import type { RawAgentEvent } from '@shared/events';
import { ManualScheduler } from '../../agents/Scheduler';
import { CodexRolloutParser, outputStatus } from './codexRollout';
import { EngineSessionMonitor, type MonitorFs } from './EngineSessionMonitor';
import type { MonitorItem } from './monitorTypes';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
const kinds = (items: MonitorItem[]) =>
  items.map((i) => (i.kind === 'event' ? i.event.type : i.kind));

describe('Codex rollout parser', () => {
  it('reads turns, tools, replies, tokens and the model from a rollout', () => {
    const parser = new CodexRolloutParser(() => 'C:\\work\\demo');
    const items = parser.push(fixture('codex-rollout.jsonl'));
    expect(items[0]).toEqual({
      kind: 'meta',
      sessionId: '01a1c91a-13bd-7631-8adb-dda973c1960d',
      cwd: 'C:\\work\\demo',
    });
    expect(kinds(items)).toEqual([
      'meta',
      'turn_start',
      'model_info',
      'thinking',
      'tool_start',
      'tool_output',
      'tool_result',
      'tool_start',
      'file_write',
      'tool_result',
      'tool_start',
      'tool_output',
      'test_result',
      'tool_result',
      'context_usage',
      'message_delta',
      'message_done',
      'turn_end',
      'turn_start',
      'tool_start',
    ]);
    const starts = items.flatMap((i) =>
      i.kind === 'event' && i.event.type === 'tool_start' ? [i.event.payload] : [],
    );
    expect(starts.map((s) => [s.tool, s.target])).toEqual([
      ['Bash', 'Get-Content src/sum.ts'],
      ['Edit', 'src\\sum.ts'],
      ['Bash', 'npm test'],
      ['Bash', 'npm test -- --run'],
    ]);
    // the injected context is not the user's prompt
    expect(items.find((i) => i.kind === 'turn_start')).toEqual({
      kind: 'turn_start',
      prompt: 'Make the sum test pass',
    });
    expect(items.filter((i) => i.kind === 'turn_start').at(-1)).toEqual({
      kind: 'turn_start',
      prompt: 'Now add a test for an empty list',
    });
    expect(items.find((i) => i.kind === 'turn_end')).toEqual({
      kind: 'turn_end',
      reason: 'done',
      usage: { input: 2000, cacheRead: 3000, cacheWrite: 0, output: 400 },
    });
    expect(parser.inTurn).toBe(true);
  });

  it('skips Crew-style headless runs and helper threads', () => {
    const exec = new CodexRolloutParser(() => '').push(
      '{"type":"session_meta","payload":{"id":"x","cwd":"C:\\\\a","originator":"codex_exec","source":"exec"}}\n',
    );
    expect(exec[0]).toMatchObject({ kind: 'meta', skip: true });
    const helper = new CodexRolloutParser(() => '').push(
      '{"type":"session_meta","payload":{"id":"y","cwd":"C:\\\\a","source":{"subagent":{"other":"review"}}}}\n',
    );
    expect(helper[0]).toMatchObject({ kind: 'meta', skip: true });
  });

  it('reads exit codes from the output forms Codex uses', () => {
    expect(outputStatus('Exit code: 1\nOutput:\nboom').ok).toBe(false);
    expect(outputStatus('{"output":"ok","metadata":{"exit_code":0}}')).toEqual({
      ok: true,
      text: 'ok',
    });
    expect(outputStatus([{ type: 'input_text', text: 'Success.' }]).ok).toBe(true);
  });
});

function memoryFs(
  files: Map<string, { text: string; mtimeMs: number }>,
  limit: { max: number } = { max: Infinity },
): MonitorFs & { writes: number; touched: string[] } {
  const norm = (p: string) => p.replace(/\\/g, '/');
  const touched: string[] = [];
  return {
    writes: 0,
    touched,
    readdir: async (dir) => {
      touched.push(norm(dir));
      const prefix = norm(dir).replace(/\/$/, '') + '/';
      const names = new Set<string>();
      for (const path of files.keys()) {
        const p = norm(path);
        if (p.startsWith(prefix)) names.add(p.slice(prefix.length).split('/')[0] as string);
      }
      return [...names];
    },
    stat: async (path) => {
      touched.push(norm(path));
      const file = [...files.entries()].find(([p]) => norm(p) === norm(path));
      if (file)
        return { mtimeMs: file[1].mtimeMs, size: Buffer.byteLength(file[1].text), dir: false };
      const prefix = norm(path) + '/';
      return [...files.keys()].some((p) => norm(p).startsWith(prefix))
        ? { mtimeMs: 0, size: 0, dir: true }
        : null;
    },
    read: async (path, from, length) => {
      touched.push(norm(path));
      const file = [...files.entries()].find(([p]) => norm(p) === norm(path));
      return Buffer.from(file?.[1].text ?? '').subarray(from, from + Math.min(length, limit.max));
    },
  };
}

function monitorRig(mode: DiscoveryMode = 'on') {
  const now = { t: Date.parse('2026-11-23T10:05:00Z') };
  const files = new Map<string, { text: string; mtimeMs: number }>();
  const codexFile = join(
    '/home/me/.codex',
    'sessions',
    '2026',
    '11',
    '23',
    'rollout-2026-11-23T10-00-00-01a1c91a.jsonl',
  );
  files.set(codexFile, { text: fixture('codex-rollout.jsonl'), mtimeMs: now.t - 60_000 });
  // A recent Gemini CLI session file: Gemini support was removed, so ~/.gemini is never looked at
  const geminiFile = join('/home/me', '.gemini', 'tmp', 'abc123', 'chats', 'session-1.jsonl');
  files.set(geminiFile, {
    text: '{"sessionId":"g-1","projectHash":"abc123"}\n{"id":"m1","type":"user","content":"hi"}\n',
    mtimeMs: now.t - 60_000,
  });
  // too old: never read
  files.set(join('/home/me/.codex', 'sessions', '2026', '11', '22', 'rollout-old.jsonl'), {
    text: fixture('codex-rollout.jsonl'),
    mtimeMs: now.t - 2 * 60 * 60_000,
  });
  const added: AgentConfig[] = [];
  const removed: string[] = [];
  const events: RawAgentEvent[] = [];
  let currentMode = mode;
  const scheduler = new ManualScheduler();
  const readLimit = { max: Infinity };
  const fs = memoryFs(files, readLimit);
  const monitor = new EngineSessionMonitor({
    host: {
      addExternal: (config) => {
        added.push(config);
        return true;
      },
      removeExternal: (id) => void removed.push(id),
      publishExternal: (e) => void events.push(e),
    },
    scheduler,
    getMode: () => currentMode,
    getRoomFolders: () => ['C:\\work\\demo'],
    isOwnSession: (id) => id === 'own-session',
    codexHome: '/home/me/.codex',
    now: () => now.t,
    fs,
    zstd: null,
  });
  return {
    monitor,
    fs,
    readLimit,
    files,
    codexFile,
    geminiFile,
    added,
    removed,
    events,
    now,
    setMode: (m: DiscoveryMode) => (currentMode = m),
  };
}

describe('EngineSessionMonitor', () => {
  it('shows recent Codex sessions as read-only terminal characters, with what they are doing', async () => {
    const r = monitorRig();
    await r.monitor.scanNow();
    expect(
      r.added.map((a) => [a.adapter, a.external?.engine, a.external?.seen, a.permissionProfile]),
    ).toEqual([['external', 'codex-cli', 'transcript', 'read_only']]);
    expect(r.added[0]?.id).toBe('ext-codex-01a1c91a-13bd-7631-8adb-dda973c1960d');
    expect(r.added[0]?.workspacePath).toBe('C:\\work\\demo');
    const codex = r.events.filter((e) => e.agentId === r.added[0]?.id);
    // codex is mid-turn: the open turn with its running command, never a card
    expect(codex.map((e) => e.type)).toEqual(['turn_start', 'model_info', 'tool_start']);
    expect(codex[0]?.payload).toEqual({ userMessage: 'Now add a test for an empty list' });
    expect(r.events.some((e) => e.type === 'tool_request')).toBe(false);
  });

  it('never looks inside ~/.gemini (Gemini support was removed)', async () => {
    const r = monitorRig();
    await r.monitor.scanNow();
    await r.monitor.readNow();
    expect(r.added.some((a) => a.external?.engine !== 'codex-cli')).toBe(false);
    expect(r.fs.touched.filter((p) => p.includes('.gemini'))).toEqual([]);
  });

  it('follows new lines live', async () => {
    const r = monitorRig();
    await r.monitor.scanNow();
    r.events.length = 0;
    const codex = r.files.get(r.codexFile)!;
    codex.text +=
      '{"type":"response_item","payload":{"type":"function_call_output","call_id":"call_4","output":"Exit code: 0"}}\n' +
      '{"type":"event_msg","payload":{"type":"task_complete","last_agent_message":"Added it."}}\n';
    await r.monitor.readNow();
    const codexTypes = r.events.filter((e) => e.agentId.startsWith('ext-codex')).map((e) => e.type);
    expect(codexTypes).toEqual([
      'tool_output',
      'test_result',
      'tool_result',
      'message_delta',
      'message_done',
      'turn_end',
    ]);
  });

  it('keeps a character cut by a short read whole (no replacement characters in the reply)', async () => {
    const r = monitorRig();
    await r.monitor.scanNow();
    r.events.length = 0;
    const codex = r.files.get(r.codexFile)!;
    const line =
      '{"type":"event_msg","payload":{"type":"task_complete","last_agent_message":"Café ✓ done"}}\n';
    codex.text += line;
    // the first read stops inside the two-byte e-acute
    r.readLimit.max = Buffer.from(line).indexOf(Buffer.from('é')) + 1;
    await r.monitor.readNow();
    r.readLimit.max = Infinity;
    await r.monitor.readNow();
    const done = r.events.find((e) => e.type === 'message_done');
    expect(done?.payload).toMatchObject({ text: 'Café ✓ done' });
  });

  it("'ask' only counts per room folder, 'off' reads nothing, and Crew's own sessions never show", async () => {
    const r = monitorRig('ask');
    await r.monitor.scanNow();
    expect(r.added).toEqual([]);
    expect(r.monitor.countsFor(['C:\\work\\demo'])).toEqual([
      expect.objectContaining({ folder: 'C:\\work\\demo', count: 1 }),
    ]);
    r.setMode('on');
    await r.monitor.scanNow();
    expect(r.added).toHaveLength(1);
    r.setMode('off');
    await r.monitor.scanNow();
    expect(r.removed).toHaveLength(1);

    const own = monitorRig();
    own.files.set(own.codexFile, {
      text: fixture('codex-rollout.jsonl').replace(
        /01a1c91a-13bd-7631-8adb-dda973c1960d/g,
        'own-session',
      ),
      mtimeMs: own.now.t,
    });
    await own.monitor.scanNow();
    expect(own.added).toEqual([]);
  });

  it('a file that went quiet for 30 minutes leaves the office', async () => {
    const r = monitorRig();
    await r.monitor.scanNow();
    r.now.t += 31 * 60_000;
    await r.monitor.scanNow();
    expect(r.removed.sort()).toEqual(r.added.map((a) => a.id).sort());
  });
});

describe('EngineSessionMonitor: turn ids and replays', () => {
  const idleRollout = () =>
    fixture('codex-rollout.jsonl').split('\n').slice(0, 16).join('\n') + '\n';
  const turnIdsOf = (r: ReturnType<typeof monitorRig>) => [
    ...new Set(r.events.filter((e) => e.type === 'turn_start').map((e) => e.turnId)),
  ];

  it('a session found idle shows its last reply as a replay, not as a turn that happened now', async () => {
    const r = monitorRig();
    r.files.set(r.codexFile, { text: idleRollout(), mtimeMs: r.now.t - 60_000 });
    await r.monitor.scanNow();
    const codex = r.events.filter((e) => e.agentId.startsWith('ext-codex'));
    expect(codex[0]?.type).toBe('turn_start');
    expect(codex.at(-1)?.type).toBe('turn_end');
    expect(codex.some((e) => e.type === 'message_done')).toBe(true);
    expect(codex.every((e) => e.replay === true)).toBe(true);
    // what it does afterwards is real work again
    r.events.length = 0;
    r.files.get(r.codexFile)!.text +=
      '{"timestamp":"2026-11-23T10:01:00.000Z","type":"event_msg","payload":{"type":"task_started","turn_id":"turn-2"}}\n' +
      '{"type":"event_msg","payload":{"type":"user_message","message":"One more thing"}}\n' +
      '{"type":"event_msg","payload":{"type":"task_complete","last_agent_message":"Did it."}}\n';
    await r.monitor.readNow();
    expect(r.events.some((e) => e.type === 'turn_start')).toBe(true);
    expect(r.events.some((e) => e.replay)).toBe(false);
  });

  it('a session found in the middle of a turn is real work (no replay)', async () => {
    const r = monitorRig();
    await r.monitor.scanNow();
    expect(r.events.filter((e) => e.agentId.startsWith('ext-codex')).some((e) => e.replay)).toBe(
      false,
    );
  });

  it('the same session seen again after a restart gets turn ids of its own', async () => {
    const first = monitorRig();
    await first.monitor.scanNow();
    const second = monitorRig();
    await second.monitor.scanNow();
    const a = turnIdsOf(first);
    const b = turnIdsOf(second);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0]).not.toBe(b[0]);
    expect(a[0]!.startsWith('ext-codex-01a1c91a-13bd-7631-8adb-dda973c1960d:t')).toBe(true);
  });
});
