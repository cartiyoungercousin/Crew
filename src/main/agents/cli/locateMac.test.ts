import { describe, expect, it } from 'vitest';
import {
  desktopClaudeCandidates,
  knownClaudePaths,
  locateClaude,
  locateClaudeReport,
} from './locateClaude';
import { checkClaudeSetup } from './setupCheck';
import type { RunFile } from './runFile';

// A Mac as an app opened from the Dock sees it

const norm = (p: string) => p.split('\\').join('/');
const HOME = '/Users/sam';
const whichFindsNothing: RunFile = async () => ({
  code: 1,
  stdout: '',
  stderr: '',
  timedOut: false,
});

/** A fake disk: the files that exist, and the folders' listings worked out from them */
function disk(files: string[]) {
  const all = new Set(files);
  const list = (dir: string): string[] => {
    const prefix = norm(dir) + '/';
    const names = new Set<string>();
    for (const f of all)
      if (f.startsWith(prefix)) names.add(f.slice(prefix.length).split('/')[0] as string);
    return [...names];
  };
  return { exists: (p: string) => all.has(norm(p)), list };
}

const mac = (
  files: string[],
  env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
) => ({
  platform: 'darwin' as const,
  home: HOME,
  env,
  run: whichFindsNothing,
  ...disk(files),
});

describe('finding Claude Code on a Mac without help from PATH', () => {
  it('finds the native installer’s ~/.local/bin/claude', async () => {
    const path = await locateClaude(mac([`${HOME}/.local/bin/claude`]));
    expect(norm(path ?? '')).toBe(`${HOME}/.local/bin/claude`);
  });

  it('finds the newest installed version when the ~/.local/bin link was never made', async () => {
    const path = await locateClaude(
      mac([
        `${HOME}/.local/share/claude/versions/2.1.99`,
        `${HOME}/.local/share/claude/versions/2.1.330`,
      ]),
    );
    expect(norm(path ?? '')).toBe(`${HOME}/.local/share/claude/versions/2.1.330`);
  });

  it.each([
    ['the older local install', `${HOME}/.claude/local/claude`],
    ['Homebrew on Apple silicon', '/opt/homebrew/bin/claude'],
    ['Homebrew on Intel', '/usr/local/bin/claude'],
    ['npm with a prefix in the home folder', `${HOME}/.npm-global/bin/claude`],
    ['npm under nvm', `${HOME}/.nvm/versions/node/v22.11.0/bin/claude`],
    [
      'npm under fnm',
      `${HOME}/Library/Application Support/fnm/node-versions/v22.11.0/installation/bin/claude`,
    ],
    ['Volta', `${HOME}/.volta/bin/claude`],
    ['asdf', `${HOME}/.asdf/shims/claude`],
    ['mise', `${HOME}/.local/share/mise/shims/claude`],
    ['Bun', `${HOME}/.bun/bin/claude`],
    ['pnpm', `${HOME}/Library/pnpm/claude`],
  ])('finds %s', async (_name, file) => {
    expect(norm((await locateClaude(mac([file]))) ?? '')).toBe(file);
  });

  it('prefers the newest Node version under nvm, and the native install over all of them', async () => {
    const nvm = [
      `${HOME}/.nvm/versions/node/v18.20.0/bin/claude`,
      `${HOME}/.nvm/versions/node/v22.11.0/bin/claude`,
    ];
    expect(norm((await locateClaude(mac(nvm))) ?? '')).toBe(nvm[1]);
    expect(norm((await locateClaude(mac([...nvm, `${HOME}/.local/bin/claude`]))) ?? '')).toBe(
      `${HOME}/.local/bin/claude`,
    );
  });

  it('uses the folders a version manager names in the environment', () => {
    const paths = knownClaudePaths({
      platform: 'darwin',
      home: HOME,
      env: { NVM_BIN: '/opt/nvm/v22/bin', VOLTA_HOME: '/opt/volta', PNPM_HOME: 'relative/ignored' },
      list: () => [],
    }).map(norm);
    expect(paths).toContain('/opt/nvm/v22/bin/claude');
    expect(paths).toContain('/opt/volta/bin/claude');
    expect(paths.some((p) => p.startsWith('relative'))).toBe(false);
  });

  it('does not take the installer’s half-finished download for an install', async () => {
    // the installer first downloads to ~/.claude/downloads/claude-<version>-darwin-arm64, then
    // installs from it
    const download = `${HOME}/.claude/downloads/claude-2.1.333-darwin-arm64`;
    const report = await locateClaudeReport(mac([download]));
    expect(report.candidates).toEqual([]);
    expect(report.checked.some((c) => norm(c.place).includes('/downloads/'))).toBe(false);
    // once it finishes, the same check (what "Check again" runs) finds it
    const after = await locateClaudeReport(
      mac([download, `${HOME}/.local/bin/claude`, `${HOME}/.local/share/claude/versions/2.1.333`]),
    );
    expect(norm(after.candidates[0] ?? '')).toBe(`${HOME}/.local/bin/claude`);
  });

  it('does not take a folder called claude for the program (the default check wants a file)', async () => {
    // no `exists` given: the real check runs against paths that are not on this computer
    const report = await locateClaudeReport({
      platform: 'darwin',
      home: '/nonexistent-home-for-a-test',
      env: {},
      run: whichFindsNothing,
      list: () => [],
    });
    expect(report.candidates.filter((p) => norm(p).startsWith('/nonexistent-home'))).toEqual([]);
  });
});

describe('the Claude desktop app’s copy on a Mac', () => {
  const data = `${HOME}/Library/Application Support/Claude/claude-code`;

  it.each([
    ['directly in the version folder', `${data}/2.1.330/claude`],
    ['in a build folder', `${data}/2.1.330/9424831ad51c/claude`],
    ['wrapped as an app', `${data}/2.1.330/claude.app/Contents/MacOS/claude`],
    [
      'wrapped as an app in a build folder',
      `${data}/2.1.330/9424831ad51c/Claude Code.app/Contents/MacOS/claude`,
    ],
  ])('finds it %s', async (_name, file) => {
    expect(norm((await locateClaude(mac([file]))) ?? '')).toBe(file);
  });

  it('skips the hidden download markers and lists the newest version first', () => {
    const { list } = disk([
      `${data}/2.1.99/claude`,
      `${data}/2.1.330/9424831ad51c/claude`,
      `${data}/2.1.330/9424831ad51c/.verified`,
      `${data}/2.1.330/.payload/claude`,
    ]);
    const c = desktopClaudeCandidates({ platform: 'darwin', home: HOME, env: {}, list }).map(norm);
    expect(c[0]).toBe(`${data}/2.1.330/claude`);
    expect(c).toContain(`${data}/2.1.330/9424831ad51c/claude`);
    expect(c.some((p) => p.includes('.payload'))).toBe(false);
    expect(c.indexOf(`${data}/2.1.99/claude`)).toBeGreaterThan(
      c.indexOf(`${data}/2.1.330/9424831ad51c/claude`),
    );
  });
});

describe('saying where Crew looked', () => {
  it('lists every place in order, found or not', async () => {
    const report = await locateClaudeReport(mac([`${HOME}/.volta/bin/claude`]));
    const places = report.checked.map((c) => norm(c.place));
    expect(places[0]).toBe('The folders on PATH');
    expect(places[1]).toBe(`${HOME}/.local/bin/claude`);
    expect(places).toContain('/opt/homebrew/bin/claude');
    expect(report.checked.filter((c) => c.found).map((c) => norm(c.place))).toEqual([
      `${HOME}/.volta/bin/claude`,
    ]);
    expect(report.checked.at(-1)?.place).toMatch(/desktop app/);
  });

  it('names a chosen path that is not there, then looks everywhere else', async () => {
    const report = await locateClaudeReport({
      ...mac([`${HOME}/.local/bin/claude`]),
      override: '/gone/claude',
    });
    expect(report.checked[0]).toEqual({
      place: 'The path chosen in Settings: /gone/claude',
      found: false,
    });
    expect(report.candidates.map(norm)).toEqual([`${HOME}/.local/bin/claude`]);
  });

  it('the setup check carries the list when nothing was found, and not when Claude Code works', async () => {
    const missing = await checkClaudeSetup(mac([]));
    expect(missing.installed).toBe(false);
    expect(missing.error).toMatch(/was not found/);
    expect(missing.checked?.length).toBeGreaterThan(10);
    expect(missing.checked?.every((c) => !c.found)).toBe(true);

    const run: RunFile = async (file, args) => {
      if (file === 'which') return { code: 1, stdout: '', stderr: '', timedOut: false };
      if (args[0] === '--version')
        return { code: 0, stdout: '2.1.330 (Claude Code)', stderr: '', timedOut: false };
      return {
        code: 0,
        stdout: '{"loggedIn":true,"authMethod":"claude.ai"}',
        stderr: '',
        timedOut: false,
      };
    };
    const ok = await checkClaudeSetup({ ...mac([`${HOME}/.local/bin/claude`]), run });
    expect(ok).toMatchObject({ installed: true, version: '2.1.330', loggedIn: true });
    expect(ok.checked).toBeUndefined();
  });

  it('keeps the list when a copy was found but would not start', async () => {
    const run: RunFile = async (file) =>
      file === 'which'
        ? { code: 1, stdout: '', stderr: '', timedOut: false }
        : { code: null, stdout: '', stderr: '', timedOut: false, spawnError: 'EACCES' };
    const broken = await checkClaudeSetup({ ...mac([`${HOME}/.local/bin/claude`]), run });
    expect(broken.installed).toBe(false);
    expect(broken.error).toMatch(/Could not run/);
    expect(broken.checked?.some((c) => c.found)).toBe(true);
  });
});
