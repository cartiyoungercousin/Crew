import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  launchSpec,
  runCheckCommand,
  type CheckProcess,
  type CheckProcessSpec,
} from './checkRunner';
// Real git and child processes are slow on Windows under a busy full-suite run; give these tests
// room.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

describe('launchSpec: no shell, except the Windows .cmd shims', () => {
  it('starts a program directly with its arguments as an array', () => {
    expect(launchSpec('npm', ['run', 'test'], 'linux')).toEqual({
      file: 'npm',
      args: ['run', 'test'],
    });
    expect(launchSpec('cargo', ['test'], 'win32')).toEqual({ file: 'cargo', args: ['test'] });
  });

  it('on Windows the .cmd shims (npm, npx, pnpm, yarn...) go through cmd.exe /c, which is safe because every word is plain', () => {
    expect(launchSpec('npm', ['run', 'test'], 'win32')).toEqual({
      file: 'cmd.exe',
      args: ['/d', '/s', '/c', 'npm', 'run', 'test'],
    });
    expect(launchSpec('pnpm', ['test'], 'win32').file).toBe('cmd.exe');
    expect(launchSpec('build.cmd', [], 'win32').file).toBe('cmd.exe');
    // but never with a % (cmd.exe expands environment variables there)
    expect(launchSpec('npm', ['run', '%PATH%'], 'win32')).toEqual({
      file: 'npm',
      args: ['run', '%PATH%'],
    });
  });
});

describe('runCheckCommand with a fake process', () => {
  const ok =
    (over: Partial<Awaited<ReturnType<CheckProcess>>> = {}): CheckProcess =>
    () =>
      Promise.resolve({
        code: 0,
        output: 'line 1\nline 2',
        timedOut: false,
        aborted: false,
        ...over,
      });

  it('passes an argument array and cwd and the timeout; reports exitCode, passed and the tail', async () => {
    let seen: CheckProcessSpec | null = null;
    const result = await runCheckCommand({
      command: 'npm run test -- --run',
      cwd: '/proj',
      timeoutMs: 5000,
      platform: 'linux',
      process: (spec) => {
        seen = spec;
        return Promise.resolve({ code: 0, output: 'a\nb\nc', timedOut: false, aborted: false });
      },
    });
    expect(seen).toMatchObject({
      file: 'npm',
      args: ['run', 'test', '--', '--run'],
      cwd: '/proj',
      timeoutMs: 5000,
    });
    expect(result).toEqual({
      ok: true,
      exitCode: 0,
      passed: true,
      tail: 'a\nb\nc',
      timedOut: false,
    });
  });

  it('a non-zero exit is a result, not an error: passed is false', async () => {
    const result = await runCheckCommand({
      command: 'npm test',
      cwd: '/p',
      timeoutMs: 1000,
      process: ok({ code: 3, output: 'FAIL' }),
    });
    expect(result).toMatchObject({ ok: true, exitCode: 3, passed: false, tail: 'FAIL' });
  });

  it('keeps only the last 60 lines of output', async () => {
    const output = Array.from({ length: 200 }, (_, i) => `l${i + 1}`).join('\n');
    const result = await runCheckCommand({
      command: 'npm test',
      cwd: '/p',
      timeoutMs: 1000,
      process: ok({ output }),
    });
    expect(result.ok && result.tail.split('\n')).toHaveLength(60);
    expect(result.ok && result.tail.split('\n').at(-1)).toBe('l200');
  });

  it('a timeout is a failed check with a note in the tail', async () => {
    const result = await runCheckCommand({
      command: 'npm test',
      cwd: '/p',
      timeoutMs: 2000,
      process: ok({ code: null, timedOut: true, output: 'partial' }),
    });
    expect(result).toMatchObject({ ok: true, passed: false, exitCode: -1, timedOut: true });
    expect(result.ok && result.tail).toContain('stopped this check after 2 seconds');
  });

  it('a program that cannot start, a stop, and a bad command are errors', async () => {
    expect(
      await runCheckCommand({
        command: 'nope',
        cwd: '/p',
        timeoutMs: 1,
        process: ok({ code: null, spawnError: 'ENOENT' }),
      }),
    ).toMatchObject({ ok: false, error: expect.stringMatching(/Could not start "nope"/) });
    expect(
      await runCheckCommand({
        command: 'npm test',
        cwd: '/p',
        timeoutMs: 1,
        process: ok({ aborted: true, code: null }),
      }),
    ).toMatchObject({ ok: false, aborted: true });
    const never: CheckProcess = () => {
      throw new Error('must not run');
    };
    expect(
      await runCheckCommand({
        command: 'npm test; rm -rf /',
        cwd: '/p',
        timeoutMs: 1,
        process: never,
      }),
    ).toMatchObject({ ok: false });
    expect(
      await runCheckCommand({ command: 'a && b', cwd: '/p', timeoutMs: 1, process: never }),
    ).toMatchObject({ ok: false });
    expect(
      await runCheckCommand({ command: '', cwd: '/p', timeoutMs: 1, process: never }),
    ).toMatchObject({ ok: false });
  });
});

describe('runCheckCommand with a real process', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'crew-check-'));
    writeFileSync(
      join(dir, 'ok.js'),
      "console.log('hello from check'); console.error('warn line');",
    );
    writeFileSync(join(dir, 'red.js'), "console.log('boom'); process.exit(3);");
    writeFileSync(join(dir, 'sleep.js'), 'setInterval(() => {}, 1000);');
    writeFileSync(join(dir, 'inject.js'), 'console.log(JSON.stringify(process.argv.slice(2)));');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('runs a program in the room folder and captures stdout and stderr', async () => {
    const result = await runCheckCommand({ command: 'node ./ok.js', cwd: dir, timeoutMs: 20_000 });
    expect(result).toMatchObject({ ok: true, exitCode: 0, passed: true });
    expect(result.ok && result.tail).toContain('hello from check');
    expect(result.ok && result.tail).toContain('warn line');
  });

  it('reports a non-zero exit code', async () => {
    const result = await runCheckCommand({ command: 'node ./red.js', cwd: dir, timeoutMs: 20_000 });
    expect(result).toMatchObject({ ok: true, exitCode: 3, passed: false });
    expect(result.ok && result.tail).toContain('boom');
  });

  it('words are arguments, never a second command', async () => {
    // `$` ; & | are refused before anything runs; plain words arrive as separate arguments
    const result = await runCheckCommand({
      command: 'node ./inject.js one two:three',
      cwd: dir,
      timeoutMs: 20_000,
    });
    expect(result.ok && JSON.parse(result.tail)).toEqual(['one', 'two:three']);
    const blocked = await runCheckCommand({
      command: 'node ./inject.js x; echo pwned',
      cwd: dir,
      timeoutMs: 20_000,
    });
    expect(blocked.ok).toBe(false);
  });

  it('a hung command is stopped at the timeout (a failed check, not a hung run)', async () => {
    const started = Date.now();
    const result = await runCheckCommand({ command: 'node ./sleep.js', cwd: dir, timeoutMs: 600 });
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(result).toMatchObject({ ok: true, passed: false, timedOut: true });
  });

  it('Stop aborts a running command', async () => {
    const controller = new AbortController();
    const pending = runCheckCommand({
      command: 'node ./sleep.js',
      cwd: dir,
      timeoutMs: 60_000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 300);
    expect(await pending).toMatchObject({ ok: false, aborted: true });
  });

  it('a missing program is reported, not thrown', async () => {
    const result = await runCheckCommand({
      command: 'definitely-not-a-program-xyz',
      cwd: dir,
      timeoutMs: 5000,
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Could not start/) });
  });
});
