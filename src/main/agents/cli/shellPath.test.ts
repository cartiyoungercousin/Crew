import { describe, expect, it } from 'vitest';
import {
  commonBinDirs,
  loginShell,
  mergePath,
  missingFromShellPath,
  parseShellPath,
  readLoginShellPath,
  shellProbes,
} from './shellPath';

describe('parseShellPath', () => {
  it('takes the PATH between the markers, ignoring what start-up files print around it', () => {
    const out = 'Welcome back!\n__CREW_PATH_START__/opt/homebrew/bin:/usr/bin__CREW_PATH_END__';
    expect(parseShellPath(out)).toBe('/opt/homebrew/bin:/usr/bin');
  });

  it('is null when the markers are missing or empty', () => {
    expect(parseShellPath('')).toBeNull();
    expect(parseShellPath('__CREW_PATH_START__/usr/bin')).toBeNull();
    expect(parseShellPath('__CREW_PATH_START____CREW_PATH_END__')).toBeNull();
  });
});

describe('mergePath', () => {
  it('puts the shell entries first, then the current ones, then the extras, without repeats', () => {
    expect(
      mergePath('/Users/me/.nvm/versions/node/v22/bin:/usr/bin', '/usr/bin:/bin', [
        '/usr/local/bin',
        '/bin',
      ]),
    ).toBe('/Users/me/.nvm/versions/node/v22/bin:/usr/bin:/bin:/usr/local/bin');
  });

  it('keeps the current PATH plus the extras when the shell could not be read', () => {
    expect(mergePath(null, '/usr/bin:/bin', ['/opt/homebrew/bin'])).toBe(
      '/usr/bin:/bin:/opt/homebrew/bin',
    );
  });
});

describe('which shell is asked', () => {
  it('is the owner’s own shell, bash included, and zsh only when nothing says otherwise', () => {
    expect(loginShell({ SHELL: '/bin/bash' }, '/bin/zsh')).toBe('/bin/bash');
    expect(loginShell({}, '/bin/bash')).toBe('/bin/bash');
    expect(loginShell({ SHELL: 'bash' }, '/opt/homebrew/bin/fish')).toBe('/opt/homebrew/bin/fish');
    expect(loginShell({}, null)).toBe('/bin/zsh');
  });

  it('asks as an interactive login shell first, then as a plain login shell', () => {
    const [first, second] = shellProbes('/bin/bash');
    expect(first?.[0]).toBe('-ilc');
    expect(second?.[0]).toBe('-lc');
    expect(first?.[1]).toContain('${PATH}');
  });

  it('asks fish in its own words (it has no ${PATH})', () => {
    const [first] = shellProbes('/opt/homebrew/bin/fish');
    expect(first?.[1]).toContain('string join : $PATH');
    expect(first?.[1]).not.toContain('${PATH}');
  });
});

describe('readLoginShellPath', () => {
  const answer = '__CREW_PATH_START__/Users/sam/.local/bin:/usr/bin__CREW_PATH_END__';

  it('reads a bash login shell’s PATH', async () => {
    const calls: string[] = [];
    const path = await readLoginShellPath({ SHELL: '/bin/bash' }, async (shell, args) => {
      calls.push(`${shell} ${args[0]}`);
      return `bash: no job control in this shell\n${answer}`;
    });
    expect(path).toBe('/Users/sam/.local/bin:/usr/bin');
    expect(calls).toEqual(['/bin/bash -ilc']);
  });

  it('falls back to a plain login shell when the interactive one says nothing', async () => {
    const calls: string[] = [];
    const path = await readLoginShellPath({ SHELL: '/bin/bash' }, async (_shell, args) => {
      calls.push(args[0] as string);
      return args[0] === '-ilc' ? '' : answer;
    });
    expect(path).toBe('/Users/sam/.local/bin:/usr/bin');
    expect(calls).toEqual(['-ilc', '-lc']);
  });

  it('is null, not an error, when the shell never answers or cannot be started', async () => {
    expect(await readLoginShellPath({ SHELL: '/bin/bash' }, async () => '')).toBeNull();
    expect(
      await readLoginShellPath({ SHELL: '/bin/bash' }, () => Promise.reject(new Error('ENOENT'))),
    ).toBeNull();
  });
});

describe('missingFromShellPath', () => {
  const deps = { platform: 'darwin' as const, home: '/Users/sam', shell: '/bin/bash' };
  const claude = '/Users/sam/.local/bin/claude';

  it('says so when the folder is not on the shell’s PATH (the installer only printed a note)', () => {
    expect(missingFromShellPath(claude, { ...deps, shellPath: '/usr/bin:/bin' })).toEqual({
      dir: '~/.local/bin',
      shell: 'bash',
    });
  });

  it('is null when the bare name works', () => {
    const shellPath = '/usr/bin:/Users/sam/.local/bin/:/bin';
    expect(missingFromShellPath(claude, { ...deps, shellPath })).toBeNull();
  });

  it('prefers the full path when the shell never answered, and leaves other folders as they are', () => {
    expect(missingFromShellPath(claude, { ...deps, shellPath: null })?.dir).toBe('~/.local/bin');
    expect(
      missingFromShellPath('/opt/tools/bin/claude', { ...deps, shellPath: '/usr/bin' })?.dir,
    ).toBe('/opt/tools/bin');
  });

  it('is never needed on Windows', () => {
    expect(
      missingFromShellPath('C:/x/claude.exe', { ...deps, platform: 'win32', shellPath: null }),
    ).toBeNull();
  });
});

describe('commonBinDirs', () => {
  it('includes the native installer folder and Homebrew', () => {
    const dirs = commonBinDirs('/Users/me').map((d) => d.split('\\').join('/'));
    expect(dirs).toContain('/Users/me/.local/bin');
    expect(dirs).toContain('/opt/homebrew/bin');
  });
});
