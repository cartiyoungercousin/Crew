import { describe, expect, it } from 'vitest';
import { desktopClaudeCandidates, locateClaude, locateClaudeCandidates } from './locateClaude';
import { checkClaudeSetup } from './setupCheck';
import type { RunFile } from './runFile';

const norm = (p: string) => p.split('\\').join('/');

describe('the Claude desktop app copy of Claude Code', () => {
  const tree: Record<string, string[]> = {
    '/Users/me/Library/Application Support/Claude/claude-code': ['2.1.99', '2.1.330'],
    '/Users/me/Library/Application Support/Claude/claude-code/2.1.330': ['claude'],
    '/Users/me/Library/Application Support/Claude/claude-code/2.1.99': ['claude'],
  };
  const list = (dir: string) => tree[norm(dir)] ?? [];

  it('lists the newest version first on macOS', () => {
    const c = desktopClaudeCandidates({ platform: 'darwin', home: '/Users/me', env: {}, list }).map(
      norm,
    );
    expect(c[0]).toBe('/Users/me/Library/Application Support/Claude/claude-code/2.1.330/claude');
  });

  it('finds the Windows layout with a build folder', () => {
    const win: Record<string, string[]> = {
      'C:/L/Claude-Data': ['claude_abc'],
      'C:/L/Claude-Data/claude_abc/claude-code': ['2.1.330'],
      'C:/L/Claude-Data/claude_abc/claude-code/2.1.330': ['9424831ad51c'],
    };
    const c = desktopClaudeCandidates({
      platform: 'win32',
      home: 'C:/Users/me',
      env: { LOCALAPPDATA: 'C:/L', APPDATA: 'C:/R' },
      list: (d) => win[norm(d)] ?? [],
    }).map(norm);
    expect(c).toContain('C:/L/Claude-Data/claude_abc/claude-code/2.1.330/9424831ad51c/claude.exe');
  });

  it('is used only when no real install is found', async () => {
    const desktop = '/Users/me/Library/Application Support/Claude/claude-code/2.1.330/claude';
    const notFound = async () => ({ code: 1, stdout: '', stderr: '', timedOut: false });
    const path = await locateClaude({
      platform: 'darwin',
      home: '/Users/me',
      env: {},
      list,
      run: notFound,
      exists: (p) => norm(p) === desktop,
    });
    expect(norm(path ?? '')).toBe(desktop);

    const real = await locateClaude({
      platform: 'darwin',
      home: '/Users/me',
      env: {},
      list,
      run: notFound,
      exists: (p) => norm(p) === desktop || norm(p) === '/opt/homebrew/bin/claude',
    });
    expect(norm(real ?? '')).toBe('/opt/homebrew/bin/claude');
  });
});

describe('more than one copy', () => {
  const winTree: Record<string, string[]> = {
    'C:/L/Claude-Data': ['claude_abc'],
    'C:/L/Claude-Data/claude_abc/claude-code': ['2.1.330', '2.1.99'],
    'C:/L/Claude-Data/claude_abc/claude-code/2.1.330': ['b1'],
    'C:/L/Claude-Data/claude_abc/claude-code/2.1.99': ['b0'],
  };
  const newest = 'C:/L/Claude-Data/claude_abc/claude-code/2.1.330/b1/claude.exe';
  const older = 'C:/L/Claude-Data/claude_abc/claude-code/2.1.99/b0/claude.exe';
  const shim = 'C:/Users/me/AppData/Roaming/npm/claude.cmd';
  const base = {
    platform: 'win32' as const,
    home: 'C:/Users/me',
    env: { LOCALAPPDATA: 'C:/L', APPDATA: 'C:/R' },
    list: (d: string) => winTree[norm(d)] ?? [],
  };

  it('puts the desktop app copy before an npm script shim on Windows', async () => {
    const run: RunFile = async (file) =>
      file === 'where.exe'
        ? { code: 0, stdout: `${shim}\r\n`, stderr: '', timedOut: false }
        : { code: 1, stdout: '', stderr: '', timedOut: false };
    const all = (
      await locateClaudeCandidates({
        ...base,
        run,
        exists: (p) => [newest, older, shim].includes(norm(p)),
      })
    ).map(norm);
    expect(all).toEqual([newest, older, shim]);
  });

  it('uses the first copy that runs when the newest one is broken', async () => {
    const run: RunFile = async (file, args) => {
      if (file === 'where.exe') return { code: 1, stdout: '', stderr: '', timedOut: false };
      if (norm(file) === newest) return { code: 1, stdout: '', stderr: 'bad', timedOut: false };
      if (args[0] === '--version')
        return { code: 0, stdout: '2.1.99 (Claude Code)', stderr: '', timedOut: false };
      return {
        code: 0,
        stdout: '{"loggedIn":true,"authMethod":"claude.ai"}',
        stderr: '',
        timedOut: false,
      };
    };
    const status = await checkClaudeSetup({
      ...base,
      run,
      exists: (p) => [newest, older].includes(norm(p)),
    });
    expect(status.installed).toBe(true);
    expect(norm(status.path ?? '')).toBe(older);
    expect(status.version).toBe('2.1.99');
  });
});
