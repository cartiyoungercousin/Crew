import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import { createFakeSpawn } from '../cli/fakeCli';
import { EngineCliAdapter } from './EngineCliAdapter';
import { checkEngineSetup, parseCodexLoginStatus } from './setup';
import { resolveLaunch, shimTarget } from './launch';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const config = (adapter: AgentConfig['adapter']): AgentConfig => ({
  id: 'a1',
  name: 'Coder',
  role: 'Codes',
  color: '#7cc9a2',
  voice: null,
  voiceMuted: false,
  workspacePath: 'C:\\work\\demo',
  model: null,
  adapter,
  permissionProfile: 'read_only',
});

function rig(engine: 'codex-cli', launch = true) {
  const fake = createFakeSpawn();
  const events: RawAgentEvent[] = [];
  let session: string | null = null;
  const killed: number[] = [];
  const onAuthProblem = vi.fn();
  const adapter = new EngineCliAdapter(config(engine), (e) => events.push(e), engine, {
    getLaunch: () =>
      launch
        ? { command: 'node.exe', prefixArgs: ['C:\\npm\\cli.js'], path: 'C:\\npm\\x.cmd' }
        : null,
    getSessionId: () => session,
    onSessionId: (id) => (session = id),
    clearSessionId: () => (session = null),
    onAuthProblem,
    spawn: fake.spawn,
    killTree: (c) => void killed.push(c.pid ?? 0),
    ensureDir: () => {},
  });
  return { fake, events, adapter, killed, onAuthProblem, session: () => session };
}

const flush = () => new Promise((r) => setImmediate(r));

describe('EngineCliAdapter', () => {
  it('runs Codex once per turn: node + script + exec args, prompt on stdin, the session saved and resumed', async () => {
    const r = rig('codex-cli');
    r.adapter.send({ turnId: 't1', text: 'fix the test' });
    const call = r.fake.calls[0]!;
    expect(call.command).toBe('node.exe');
    expect(call.args.slice(0, 3)).toEqual(['C:\\npm\\cli.js', 'exec', '--json']);
    expect(call.args.at(-1)).toBe('-');
    expect(call.options).toMatchObject({ cwd: 'C:\\work\\demo', shell: false, windowsHide: true });
    expect(call.child.stdinText()).toBe('fix the test');
    call.child.say(fixture('codex-exec-turn.jsonl'));
    call.child.exit(0);
    await flush();
    await flush();
    expect(r.session()).toBe('0199a213-81c0-7800-8aa1-bbab2a035a53');
    expect(r.events.filter((e) => e.type === 'turn_end')).toHaveLength(1);
    expect(r.events.every((e) => e.agentId === 'a1' && e.turnId === 't1')).toBe(true);
    expect(r.adapter.running).toBe(false);

    r.adapter.send({ turnId: 't2', text: 'and again' });
    expect(r.fake.calls[1]!.args).toContain('resume');
    expect(r.fake.calls[1]!.args).toContain('0199a213-81c0-7800-8aa1-bbab2a035a53');
    expect(r.fake.calls).toHaveLength(2);
  });

  it('dispose ends a process whose turn already finished but that has not exited yet', async () => {
    const r = rig('codex-cli');
    r.adapter.send({ turnId: 't1', text: 'fix the test' });
    const lingering = r.fake.calls[0]!.child;
    lingering.say(fixture('codex-exec-turn.jsonl')); // the turn ends at its last line...
    await flush();
    expect(r.adapter.running).toBe(false);
    r.adapter.dispose();
    expect(r.killed).toEqual([lingering.pid]);
  });

  it('says how to set the engine up when it is missing, and spawns nothing', () => {
    const r = rig('codex-cli', false);
    r.adapter.send({ turnId: 't1', text: 'x' });
    expect(r.fake.calls).toEqual([]);
    expect(r.events.map((e) => e.type)).toEqual(['error', 'turn_end']);
    expect(r.events[0]?.type === 'error' && r.events[0].payload.message).toMatch(/npm install/);
  });

  it('Stop kills the process tree and ends the turn once', async () => {
    const r = rig('codex-cli');
    r.adapter.send({ turnId: 't1', text: 'x' });
    r.fake.calls[0]!.child.say(
      '{"type":"thread.started","thread_id":"0199a213-81c0-7800-8aa1-bbab2a035a53"}\n{"type":"turn.started"}\n',
    );
    r.adapter.stop();
    expect(r.killed).toHaveLength(1);
    r.fake.calls[0]!.child.exit(1);
    await flush();
    expect(r.events.filter((e) => e.type === 'turn_end').map((e) => e.payload)).toEqual([
      { reason: 'stopped' },
    ]);
  });

  it('a crash without a result is an error with the stderr tail; an auth failure asks for a re-check', async () => {
    const r = rig('codex-cli');
    r.adapter.send({ turnId: 't1', text: 'x' });
    r.fake.calls[0]!.child.stderr.write('Error: Not logged in. Run codex login');
    r.fake.calls[0]!.child.exit(1);
    await flush();
    await flush();
    expect(r.onAuthProblem).toHaveBeenCalled();
    const error = r.events.find((e) => e.type === 'error');
    expect(error?.type === 'error' && error.payload.message).toMatch(/codex login/);
    expect(r.events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'error' } });
  });

  it('a session Codex no longer has is forgotten, so the next message starts a new one', async () => {
    const r = rig('codex-cli');
    r.adapter.send({ turnId: 't1', text: 'x' });
    r.fake.calls[0]!.child.say(fixture('codex-exec-turn.jsonl'));
    r.fake.calls[0]!.child.exit(0);
    await flush();
    await flush();
    const id = r.session()!;
    // Codex says so on stderr and leaves, before any line on stdout (codex-rs exec: "thread/resume:
    // ...")
    r.adapter.send({ turnId: 't2', text: 'go on' });
    r.fake.calls[1]!.child.stderr.write(
      `Error: thread/resume: no rollout found for thread id ${id}\n`,
    );
    r.fake.calls[1]!.child.exit(1);
    await flush();
    await flush();
    expect(r.session()).toBeNull();
    const error = r.events.filter((e) => e.type === 'error').at(-1);
    expect(error?.type === 'error' && error.payload.message).toMatch(/starts a new session/);
    r.adapter.send({ turnId: 't3', text: 'go on' });
    expect(r.fake.calls[2]!.args).not.toContain('resume');
    // another error keeps the session: it is open in a terminal, for one
    r.fake.calls[2]!.child.say(`{"type":"thread.started","thread_id":"${id}"}\n`);
    r.fake.calls[2]!.child.exit(1);
    await flush();
    await flush();
    r.adapter.send({ turnId: 't4', text: 'go on' });
    r.fake.calls[3]!.child.stderr.write(`Error: thread ${id} already has an active writer\n`);
    r.fake.calls[3]!.child.exit(1);
    await flush();
    await flush();
    expect(r.session()).toBe(id);
  });

  it('approve() is a no-op: there is never a card to answer', () => {
    const r = rig('codex-cli');
    r.adapter.approve('anything', 'allow_once');
    expect(r.events).toEqual([]);
    expect(r.fake.calls).toEqual([]);
  });
});

describe('launch and setup', () => {
  it('reads the script behind an npm shim (cmd and sh forms)', () => {
    const cmd =
      '@ECHO off\r\n... "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n';
    expect(shimTarget('C:\\npm\\codex.cmd', cmd)).toBe(
      'C:\\npm\\node_modules\\@openai\\codex\\bin\\codex.js',
    );
    expect(shimTarget('C:\\npm\\codex.cmd', 'echo hi')).toBeNull();
  });

  it('turns a shim into node + script, an exe into itself, and refuses what it cannot run without a shell', () => {
    const shim = '"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*';
    const exists = (p: string) => !p.endsWith('node.exe') || p === 'C:\\node\\node.exe';
    expect(
      resolveLaunch('C:\\npm\\codex.cmd', {
        platform: 'win32',
        exists,
        readText: () => shim,
        nodePath: 'C:\\node\\node.exe',
      }),
    ).toEqual({
      ok: true,
      launch: {
        command: 'C:\\node\\node.exe',
        prefixArgs: ['C:\\npm\\node_modules\\@openai\\codex\\bin\\codex.js'],
        path: 'C:\\npm\\codex.cmd',
      },
    });
    expect(resolveLaunch('C:\\bin\\codex.exe', { platform: 'win32', nodePath: null })).toEqual({
      ok: true,
      launch: { command: 'C:\\bin\\codex.exe', prefixArgs: [], path: 'C:\\bin\\codex.exe' },
    });
    expect(
      resolveLaunch('C:\\x\\odd.cmd', {
        platform: 'win32',
        exists: () => true,
        readText: () => 'call something.bat',
        nodePath: 'node',
      }).ok,
    ).toBe(false);
    expect(resolveLaunch('C:\\x\\codex.ps1', { platform: 'win32', nodePath: 'node' }).ok).toBe(
      false,
    );
  });

  it('parses codex login status', () => {
    expect(parseCodexLoginStatus(0, 'Logged in using ChatGPT')).toEqual({
      signedIn: true,
      authMethod: 'ChatGPT',
    });
    expect(parseCodexLoginStatus(1, 'Not logged in')).toEqual({
      signedIn: false,
      authMethod: null,
    });
  });

  it('a setup check runs only where, --version and login status (never a prompt)', async () => {
    const calls: string[] = [];
    const status = await checkEngineSetup('codex-cli', {
      platform: 'win32',
      exists: () => true,
      run: async (file, args) => {
        calls.push([file, ...args].join(' '));
        const out = (stdout: string) => ({ code: 0, stdout, stderr: '', timedOut: false });
        if (file === 'where.exe') return out('C:\\bin\\codex.exe\r\n');
        if (args[0] === '--version') return out('codex-cli 0.130.0');
        return out('Logged in using ChatGPT');
      },
    });
    expect(calls).toEqual([
      'where.exe codex',
      'C:\\bin\\codex.exe --version',
      'C:\\bin\\codex.exe login status',
    ]);
    expect(status.status).toMatchObject({
      installed: true,
      version: '0.130.0',
      signedIn: true,
      authMethod: 'ChatGPT',
    });
  });
});
