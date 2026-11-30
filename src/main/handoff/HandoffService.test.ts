import { describe, expect, it, vi } from 'vitest';
import type { AgentState } from '@shared/agent';
import { createAgentState } from '@shared/agentReducer';
import {
  HANDOFF_ALREADY_AWAY,
  HANDOFF_BUSY,
  HANDOFF_NO_SESSION,
  HANDOFF_UNAVAILABLE,
  SESSION_OPEN_IN_CLAUDE,
  SESSION_OPEN_UNKNOWN,
  terminalCommand,
  type SessionHolder,
} from '@shared/sessionHandoff';
import type { RunResult } from '../agents/cli/runFile';
import { HandoffService, type HandoffHost } from './HandoffService';

const WS = 'C:\\proj\\my app';
const config = {
  id: 'a1',
  name: 'Scout',
  role: 'x',
  color: '#2fbf71',
  voice: null,
  voiceMuted: false,
  workspacePath: WS,
  model: null,
  adapter: 'claude-cli',
  permissionProfile: 'ask',
} as const;

function setup(
  over: {
    busy?: boolean;
    session?: string | null;
    holder?: SessionHolder;
    adapter?: string;
    queued?: boolean;
    desktop?: boolean;
    cli?: string | null;
    run?: RunResult;
    profile?: 'ask' | 'auto' | 'accept_edits' | 'plan' | 'read_only';
    runs?: RunResult[];
    away?: boolean;
  } = {},
) {
  const agent: AgentState = {
    ...createAgentState({
      ...config,
      adapter: (over.adapter ?? 'claude-cli') as never,
      permissionProfile: over.profile ?? 'ask',
    }),
    busy: over.busy === true,
    ...(over.away === true ? { away: true } : {}),
  };
  const away: boolean[] = [];
  const host: HandoffHost = {
    get: (id) => (id === 'a1' ? agent : undefined),
    sessionIdOf: () => (over.session === undefined ? 'sess-1' : over.session),
    holderOf: () => over.holder ?? { state: 'free' },
    // like the manager: the state says "away" from the moment the session is handed over
    markAway: () => (away.push(true), (agent.away = true), { ok: true }),
    clearAway: () => (away.push(false), void delete agent.away),
  };
  const queue = [...(over.runs ?? [])];
  const run = vi.fn(
    async () => queue.shift() ?? over.run ?? { code: 0, stdout: '', stderr: '', timedOut: false },
  );
  const service = new HandoffService({
    host,
    platform: 'win32',
    hasQueued: () => over.queued === true,
    desktopEnabled: over.desktop === true,
    getCliPath: () => (over.cli === undefined ? 'C:\\bin\\claude.exe' : over.cli),
    run,
  });
  return { service, away, run };
}

describe('Open in terminal', () => {
  it('answers the exact command and sets the agent away', () => {
    const { service, away } = setup();
    expect(service.openInTerminal('a1')).toMatchObject({
      ok: true,
      command:
        "Set-Location -LiteralPath 'C:\\proj\\my app'; & 'C:\\bin\\claude.exe' --resume sess-1",
    });
    expect(away).toEqual([true]);
  });

  it.each([
    ['a Crew turn is running', { busy: true }, HANDOFF_BUSY],
    ['a message is queued', { queued: true }, HANDOFF_BUSY],
    ['there is no session yet', { session: null }, HANDOFF_NO_SESSION],
    [
      'Claude holds the session',
      { holder: { state: 'live', status: 'idle', pid: 3 } as const },
      SESSION_OPEN_IN_CLAUDE,
    ],
    [
      'the registry cannot be read',
      { holder: { state: 'unknown' } as const },
      SESSION_OPEN_UNKNOWN,
    ],
  ])('refuses when %s, and changes nothing', (_name, over, error) => {
    const { service, away } = setup(over);
    expect(service.openInTerminal('a1')).toMatchObject({ ok: false, error });
    expect(away).toEqual([]);
  });

  it('refuses while the session is already with Claude (one writer: it was handed over once)', () => {
    const { service, away } = setup({ away: true });
    expect(service.openInTerminal('a1')).toEqual({ ok: false, error: HANDOFF_ALREADY_AWAY });
    expect(away).toEqual([]);
  });

  it('offers a copy when the refusal is about a held session', () => {
    expect(
      setup({ holder: { state: 'live', status: 'busy', pid: 3 } }).service.openInTerminal('a1'),
    ).toMatchObject({
      ok: false,
      canCopy: true,
    });
  });

  it('refuses an unknown agent and a non-Claude-Code agent', () => {
    expect(setup().service.openInTerminal('nope')).toMatchObject({ ok: false });
    expect(setup({ adapter: 'codex' }).service.openInTerminal('a1')).toMatchObject({ ok: false });
  });
});

describe('Open in Claude app', () => {
  it('is unavailable while the feature switch is off, and does nothing', async () => {
    const { service, away, run } = setup({ desktop: false });
    expect(await service.openInClaudeApp('a1')).toEqual({ ok: false, error: HANDOFF_UNAVAILABLE });
    expect(away).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it("runs claude --desktop --resume <id> as an argument list in the agent's folder, with a timeout", async () => {
    const { service, away, run } = setup({ desktop: true });
    expect(await service.openInClaudeApp('a1')).toMatchObject({ ok: true });
    expect(run).toHaveBeenCalledWith('C:\\bin\\claude.exe', ['--desktop', '--resume', 'sess-1'], {
      timeoutMs: 20_000,
      cwd: WS,
    });
    expect(away).toEqual([true]);
  });

  it('hands the mode back so the Claude app shows Auto, not Manual', async () => {
    const { service, run } = setup({ desktop: true, profile: 'auto' });
    expect(await service.openInClaudeApp('a1')).toMatchObject({ ok: true });
    expect(run).toHaveBeenCalledWith(
      'C:\\bin\\claude.exe',
      ['--desktop', '--resume', 'sess-1', '--permission-mode', 'auto'],
      { timeoutMs: 20_000, cwd: WS },
    );
  });

  it('asks again without the mode when this Claude does not take it', async () => {
    const { service, run } = setup({
      desktop: true,
      profile: 'accept_edits',
      runs: [{ code: 1, stdout: '', stderr: 'unknown option', timedOut: false }],
    });
    expect(await service.openInClaudeApp('a1')).toMatchObject({ ok: true });
    expect(run).toHaveBeenCalledTimes(2);
    const calls = run.mock.calls as unknown as [string, string[]][];
    expect(calls[0]?.[1]).toContain('acceptEdits');
    expect(calls[1]?.[1]).toEqual(['--desktop', '--resume', 'sess-1']);
  });

  it('puts the agent back and says so when Claude cannot open it', async () => {
    const { service, away } = setup({
      desktop: true,
      run: { code: 1, stdout: '', stderr: 'Session is already open\nmore', timedOut: false },
    });
    const result = await service.openInClaudeApp('a1');
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.error).toMatch(/Session is already open/);
    expect(away).toEqual([true, false]);
  });

  it('puts the agent back on a timeout or a program that cannot start', async () => {
    const slow = setup({
      desktop: true,
      run: { code: null, stdout: '', stderr: '', timedOut: true },
    });
    expect(await slow.service.openInClaudeApp('a1')).toMatchObject({ ok: false });
    expect(slow.away).toEqual([true, false]);
    const missing = setup({
      desktop: true,
      run: { code: null, stdout: '', stderr: '', timedOut: false, spawnError: 'ENOENT' },
    });
    expect(await missing.service.openInClaudeApp('a1')).toMatchObject({ ok: false });
    expect(missing.away).toEqual([true, false]);
  });

  it('a second click while the first is still opening is refused, so a failed first try cannot undo a good second one', async () => {
    const { service, away, run } = setup({
      desktop: true,
      run: { code: 1, stdout: '', stderr: 'could not open', timedOut: false },
    });
    const first = service.openInClaudeApp('a1');
    expect(await service.openInClaudeApp('a1')).toEqual({ ok: false, error: HANDOFF_ALREADY_AWAY });
    expect(await first).toMatchObject({ ok: false });
    expect(run).toHaveBeenCalledTimes(1);
    expect(away).toEqual([true, false]);
  });

  it('shares every refusal with the terminal action, before anything runs', async () => {
    for (const over of [
      { busy: true },
      { queued: true },
      { session: null },
      { holder: { state: 'unknown' } as const },
    ]) {
      const { service, run, away } = setup({ desktop: true, ...over });
      expect(await service.openInClaudeApp('a1')).toMatchObject({ ok: false });
      expect(run).not.toHaveBeenCalled();
      expect(away).toEqual([]);
    }
    const noCli = setup({ desktop: true, cli: null });
    expect(await noCli.service.openInClaudeApp('a1')).toMatchObject({ ok: false });
    expect(noCli.away).toEqual([]);
  });
});

describe('terminalCommand', () => {
  it('quotes for PowerShell on Windows and for POSIX shells elsewhere', () => {
    expect(terminalCommand('win32', "C:\\Users\\me\\o'brien app", 'abc-1')).toBe(
      "Set-Location -LiteralPath 'C:\\Users\\me\\o''brien app'; claude --resume abc-1",
    );
    expect(terminalCommand('darwin', "/Users/me/o'brien app", 'abc-1')).toBe(
      "cd '/Users/me/o'\\''brien app' && claude --resume abc-1",
    );
    expect(terminalCommand('linux', '/home/me/$HOME`x`', 'abc-1')).toBe(
      "cd '/home/me/$HOME`x`' && claude --resume abc-1",
    );
  });

  it('doubles the typographic single quotes PowerShell also ends a string at', () => {
    expect(terminalCommand('win32', 'C:\\Users\\anna\\Ana\u2019s app', 'abc-1')).toBe(
      "Set-Location -LiteralPath 'C:\\Users\\anna\\Ana\u2019\u2019s app'; claude --resume abc-1",
    );
    expect(
      terminalCommand('win32', 'C:\\w\u2018\u201a\u201b', 'abc-1', 'C:\\Ana\u2019s\\claude.exe'),
    ).toBe(
      "Set-Location -LiteralPath 'C:\\w\u2018\u2018\u201a\u201a\u201b\u201b'; & 'C:\\Ana\u2019\u2019s\\claude.exe' --resume abc-1",
    );
  });

  it('refuses a session id that could carry more than an id', () => {
    for (const id of ['', '--x', 'a b', 'a;rm -rf /', 'a$(x)', '../x']) {
      expect(terminalCommand('linux', '/w', id)).toBeNull();
    }
    expect(terminalCommand('linux', '', 'ok')).toBeNull();
  });
});

describe('terminalCommand with the found claude', () => {
  it('runs claude by its full path, quoted for each shell', () => {
    expect(terminalCommand('win32', 'C:\\work\\app', 'abc-1', 'C:\\tools\\claude.exe')).toBe(
      "Set-Location -LiteralPath 'C:\\work\\app'; & 'C:\\tools\\claude.exe' --resume abc-1",
    );
    expect(terminalCommand('darwin', '/work/app', 'abc-1', "/opt/me's tools/claude")).toBe(
      "cd '/work/app' && '/opt/me'\\''s tools/claude' --resume abc-1",
    );
    expect(terminalCommand('darwin', '/work/app', 'abc-1', null)).toBe(
      "cd '/work/app' && claude --resume abc-1",
    );
  });
});
