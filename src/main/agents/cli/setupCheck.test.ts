import { describe, expect, it } from 'vitest';
import { locateClaude } from './locateClaude';
import type { RunFile, RunResult } from './runFile';
import { checkClaudeSetup, checkCliAt, parseAuthStatus, parseVersion } from './setupCheck';

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false });
const exit = (code: number, stdout = ''): RunResult => ({
  code,
  stdout,
  stderr: '',
  timedOut: false,
});

/** A fake runner that records every call and answers by (args) */
function runner(answers: Record<string, RunResult>) {
  const calls: { file: string; args: readonly string[] }[] = [];
  const run: RunFile = async (file, args) => {
    calls.push({ file, args });
    return (
      answers[args.join(' ')] ?? {
        code: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        spawnError: 'ENOENT',
      }
    );
  };
  return { run, calls };
}

const AUTH_OK = JSON.stringify({
  loggedIn: true,
  authMethod: 'claude.ai',
  email: 'someone@example.com',
  orgName: 'Secret Org',
  subscriptionType: 'max',
});

describe('parseVersion', () => {
  it('extracts the version number', () => {
    expect(parseVersion('2.1.325 (Claude Code)\n')).toBe('2.1.325');
    expect(parseVersion('nonsense')).toBeNull();
  });
});

describe('parseAuthStatus', () => {
  it('exit 0 + a real authMethod = logged in', () => {
    expect(parseAuthStatus(0, AUTH_OK)).toEqual({ loggedIn: true, authMethod: 'claude.ai' });
  });

  it('authMethod "none" (any case) = not logged in', () => {
    expect(parseAuthStatus(0, '{"authMethod":"none"}')).toEqual({
      loggedIn: false,
      authMethod: null,
    });
    expect(parseAuthStatus(0, '{"authMethod":"None","loggedIn":false}').loggedIn).toBe(false);
  });

  it('a non-zero exit = not logged in, even with JSON that looks fine', () => {
    expect(parseAuthStatus(1, AUTH_OK).loggedIn).toBe(false);
    expect(parseAuthStatus(null, AUTH_OK).loggedIn).toBe(false);
  });

  it('the undocumented loggedIn:false vetoes', () => {
    expect(parseAuthStatus(0, '{"authMethod":"claude.ai","loggedIn":false}').loggedIn).toBe(false);
  });

  it('missing authMethod only counts if loggedIn is explicitly true', () => {
    expect(parseAuthStatus(0, '{"loggedIn":true}')).toEqual({ loggedIn: true, authMethod: null });
    expect(parseAuthStatus(0, '{}').loggedIn).toBe(false);
  });

  it('non-JSON output is not a login', () => {
    expect(parseAuthStatus(0, 'Logged in as someone').loggedIn).toBe(false);
    expect(parseAuthStatus(0, '').loggedIn).toBe(false);
    expect(parseAuthStatus(0, '[]').loggedIn).toBe(false);
  });
});

describe('checkCliAt', () => {
  it('runs ONLY `--version` and `auth status`, in that order', async () => {
    const { run, calls } = runner({
      '--version': ok('2.1.325 (Claude Code)'),
      'auth status': ok(AUTH_OK),
    });
    const status = await checkCliAt('C:\\bin\\claude.exe', run);
    expect(calls.map((c) => c.args)).toEqual([['--version'], ['auth', 'status']]);
    expect(calls.every((c) => c.file === 'C:\\bin\\claude.exe')).toBe(true);
    for (const c of calls) {
      expect(c.args).not.toContain('-p');
      expect(c.args).not.toContain('--print');
    }
    expect(status).toEqual({
      installed: true,
      path: 'C:\\bin\\claude.exe',
      version: '2.1.325',
      loggedIn: true,
      authMethod: 'claude.ai',
    });
  });

  it('never keeps the email or organization', async () => {
    const { run } = runner({ '--version': ok('2.1.325'), 'auth status': ok(AUTH_OK) });
    const status = await checkCliAt('claude', run);
    const json = JSON.stringify(status);
    expect(json).not.toContain('someone@example.com');
    expect(json).not.toContain('Secret Org');
  });

  it('logged out (exit 1) is installed but not logged in, without an error', async () => {
    const { run } = runner({
      '--version': ok('2.1.325'),
      'auth status': exit(1, '{"loggedIn":false,"authMethod":"none"}'),
    });
    expect(await checkCliAt('claude', run)).toEqual({
      installed: true,
      path: 'claude',
      version: '2.1.325',
      loggedIn: false,
      authMethod: null,
    });
  });

  it('a binary that cannot run is reported as not installed', async () => {
    const { run, calls } = runner({});
    const status = await checkCliAt('claude', run);
    expect(status).toMatchObject({ installed: false, loggedIn: false, path: 'claude' });
    expect(status.error).toMatch(/Could not run/);
    expect(calls).toHaveLength(1); // did not go on to auth status
  });

  it('a timeout is reported', async () => {
    const run: RunFile = async () => ({ code: null, stdout: '', stderr: '', timedOut: true });
    const status = await checkCliAt('claude', run);
    expect(status.installed).toBe(false);
    expect(status.error).toMatch(/Timed out/);
  });

  it('a timeout on auth status keeps the install but not the login', async () => {
    const run: RunFile = async (_f, args) =>
      args[0] === '--version'
        ? ok('2.1.325')
        : { code: null, stdout: '', stderr: '', timedOut: true };
    const status = await checkCliAt('claude', run);
    expect(status).toMatchObject({ installed: true, loggedIn: false });
    expect(status.error).toMatch(/Timed out/);
  });

  it.skipIf(process.platform !== 'win32')(
    'on Windows a .cmd shim is reported, not run through a shell',
    async () => {
      const { run, calls } = runner({});
      const status = await checkCliAt('C:\\npm\\claude.cmd', run);
      expect(calls).toHaveLength(0);
      expect(status).toMatchObject({ installed: false, path: 'C:\\npm\\claude.cmd' });
      expect(status.error).toMatch(/claude\.exe/);
    },
  );
});

describe('locateClaude', () => {
  const win = { platform: 'win32' as const, home: 'C:\\Users\\me' };

  it('prefers the settings override when it exists', async () => {
    const { run, calls } = runner({});
    const path = await locateClaude({
      ...win,
      override: 'D:\\tools\\claude.exe',
      exists: (p) => p === 'D:\\tools\\claude.exe',
      run,
    });
    expect(path).toBe('D:\\tools\\claude.exe');
    expect(calls).toHaveLength(0); // no PATH lookup needed
  });

  it('ignores an override that does not exist and falls back to PATH', async () => {
    const { run } = runner({ claude: ok('C:\\Users\\me\\.local\\bin\\claude.exe\r\n') });
    const path = await locateClaude({
      ...win,
      override: 'D:\\gone\\claude.exe',
      exists: (p) => p === 'C:\\Users\\me\\.local\\bin\\claude.exe',
      run,
    });
    expect(path).toBe('C:\\Users\\me\\.local\\bin\\claude.exe');
  });

  it('on Windows uses where.exe, and only to look up "claude"', async () => {
    const { run, calls } = runner({ claude: ok('C:\\x\\claude.exe\r\n') });
    await locateClaude({ ...win, exists: () => true, run });
    expect(calls).toEqual([{ file: 'where.exe', args: ['claude'] }]);
  });

  it('on macOS/Linux uses which', async () => {
    const { run, calls } = runner({ claude: ok('/usr/local/bin/claude\n') });
    const path = await locateClaude({
      platform: 'darwin',
      home: '/Users/me',
      exists: (p) => p === '/usr/local/bin/claude',
      run,
    });
    expect(calls).toEqual([{ file: 'which', args: ['claude'] }]);
    expect(path).toBe('/usr/local/bin/claude');
  });

  it('prefers a real .exe over a .cmd shim that comes first on PATH', async () => {
    const { run } = runner({
      claude: ok('C:\\npm\\claude.cmd\r\nC:\\Users\\me\\bin\\claude.exe\r\n'),
    });
    const path = await locateClaude({ ...win, exists: () => true, run });
    expect(path).toBe('C:\\Users\\me\\bin\\claude.exe');
  });

  it('falls back to the standard install folder when PATH has nothing', async () => {
    const { run } = runner({ claude: exit(1) });
    const win32 = await locateClaude({
      ...win,
      exists: (p) => p.endsWith('claude.exe') && p.includes('.local'),
      run,
    });
    expect(win32?.replace(/\\/g, '/')).toBe(
      'C:/Users/me/.local/bin/claude.exe'.replace(/\\/g, '/'),
    );
    const unix = await locateClaude({
      platform: 'linux',
      home: '/home/me',
      exists: (p) => p.replace(/\\/g, '/') === '/home/me/.local/bin/claude',
      run,
    });
    expect(unix?.replace(/\\/g, '/')).toBe('/home/me/.local/bin/claude');
  });

  it('returns a lone .cmd shim as a last resort so setup can explain it', async () => {
    const { run } = runner({ claude: ok('C:\\npm\\claude.cmd\r\n') });
    const path = await locateClaude({ ...win, exists: (p) => p === 'C:\\npm\\claude.cmd', run });
    expect(path).toBe('C:\\npm\\claude.cmd');
  });

  it('returns null when nothing is installed', async () => {
    const { run } = runner({ claude: exit(1) });
    expect(await locateClaude({ ...win, exists: () => false, run })).toBeNull();
  });
});

describe('checkClaudeSetup', () => {
  it('reports "not found" without running anything else when nothing is installed', async () => {
    const { run, calls } = runner({ claude: exit(1) });
    const status = await checkClaudeSetup({
      platform: 'win32',
      home: 'C:\\Users\\me',
      exists: () => false,
      run,
    });
    expect(status).toMatchObject({ installed: false, path: null, loggedIn: false });
    expect(status.error).toMatch(/not found/i);
    expect(calls.map((c) => c.file)).toEqual(['where.exe']);
  });

  it('locates, then checks version and login', async () => {
    const { run, calls } = runner({
      claude: ok('C:\\Users\\me\\.local\\bin\\claude.exe\r\n'),
      '--version': ok('2.1.325 (Claude Code)'),
      'auth status': ok(AUTH_OK),
    });
    const status = await checkClaudeSetup({
      platform: 'win32',
      home: 'C:\\Users\\me',
      exists: () => true,
      run,
    });
    expect(status).toMatchObject({ installed: true, loggedIn: true, version: '2.1.325' });
    expect(calls.map((c) => c.args.join(' '))).toEqual(['claude', '--version', 'auth status']);
  });

  it('never throws', async () => {
    const run: RunFile = async () => {
      throw new Error('kaboom');
    };
    const status = await checkClaudeSetup({ platform: 'win32', exists: () => false, run });
    expect(status.installed).toBe(false);
    expect(status.error).toBe('kaboom');
  });
});
