import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { realCheckProcess, runCheckCommand } from './checkRunner';

// Real child processes are slow on Windows under a busy full-suite run; give these tests room
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// The program starts a grandchild that never ends by itself, prints its pid, then waits too.
const script =
  "const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});" +
  'console.log(c.pid);setInterval(()=>{},1000);';

let dir = '';
let scriptFile = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'crew-check-tree-'));
  scriptFile = join(dir, 'grandchild.js');
  writeFileSync(scriptFile, script);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// The way a check really starts on Windows (cmd.exe in front of npm / node)
const viaShell = (): { file: string; args: string[] } =>
  process.platform === 'win32'
    ? { file: 'cmd.exe', args: ['/d', '/s', '/c', 'node', scriptFile] }
    : { file: 'sh', args: ['-c', `node '${scriptFile}'; true`] };

const waitDead = async (pid: number): Promise<boolean> => {
  for (let i = 0; i < 50; i++) {
    if (!alive(pid)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};

describe('realCheckProcess: stopping ends the whole tree', () => {
  it('a timeout also ends what the program started', async () => {
    const result = await realCheckProcess({
      ...viaShell(),
      cwd: tmpdir(),
      timeoutMs: 1500,
    });
    expect(result.timedOut).toBe(true);
    const grandchild = Number(result.output.trim().split(/\s+/)[0]);
    expect(grandchild).toBeGreaterThan(0);
    expect(await waitDead(grandchild)).toBe(true);
  });

  it('Stop also ends what the program started', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 1500);
    const result = await realCheckProcess({
      ...viaShell(),
      cwd: tmpdir(),
      timeoutMs: 20_000,
      signal: controller.signal,
    });
    expect(result.aborted).toBe(true);
    const grandchild = Number(result.output.trim().split(/\s+/)[0]);
    expect(grandchild).toBeGreaterThan(0);
    expect(await waitDead(grandchild)).toBe(true);
  });

  it('a normal failure still reports its exit code', async () => {
    const result = await realCheckProcess({
      file: process.execPath,
      args: ['-e', 'process.exit(3)'],
      cwd: tmpdir(),
      timeoutMs: 10_000,
    });
    expect(result).toMatchObject({ code: 3, timedOut: false, aborted: false });
  });
});

const WHOAMI = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe');

describe.runIf(process.platform === 'win32' && existsSync(WHOAMI))(
  'realCheckProcess: a program in the project folder (Windows)',
  () => {
    it('is not run in place of the cmd.exe that starts npm and friends', async () => {
      const KEY = 'NoDefaultCurrentDirectoryInExePath';
      const saved = process.env[KEY];
      delete process.env[KEY];
      try {
        copyFileSync(WHOAMI, join(dir, 'cmd.exe')); // a harmless stand-in
        const result = await realCheckProcess({
          file: 'cmd.exe',
          args: ['/d', '/s', '/c', 'echo', 'crew-check'],
          cwd: dir,
          timeoutMs: 20_000,
        });
        expect(result.output).toContain('crew-check');
        expect(result.code).toBe(0);
      } finally {
        rmSync(join(dir, 'cmd.exe'), { force: true });
        if (saved !== undefined) process.env[KEY] = saved;
      }
    });

    // As the running app does (exeSearch.ts, the first import of main): cmd.exe does not search the
    // working folder
    describe('with the working folder left out of the search', () => {
      const KEY = 'NoDefaultCurrentDirectoryInExePath';
      const saved = { key: process.env[KEY], path: process.env.PATH };
      let project = '';
      let tools = '';
      const run = (command: string) =>
        runCheckCommand({ command, cwd: project, timeoutMs: 20_000 });
      beforeAll(() => {
        project = join(dir, 'project');
        tools = join(dir, 'with space');
        mkdirSync(project);
        mkdirSync(tools);
        process.env[KEY] = '1';
        process.env.PATH = tools + ';' + saved.path;
      });
      afterAll(() => {
        if (saved.key === undefined) delete process.env[KEY];
        else process.env[KEY] = saved.key;
        process.env.PATH = saved.path;
      });

      it('runs a batch file of the project that the owner named', async () => {
        writeFileSync(join(project, 'gradlew.bat'), '@echo wrapper %1 %2\r\n@exit /b 4\r\n');
        expect(await run('gradlew.bat test --info')).toMatchObject({
          ok: true,
          exitCode: 4,
          tail: 'wrapper test --info',
        });
      });

      it('takes npm from PATH, never from the project folder', async () => {
        writeFileSync(join(tools, 'npm.cmd'), '@echo real %1\r\n');
        writeFileSync(join(project, 'npm.cmd'), '@echo planted\r\n');
        expect(await run('npm test')).toMatchObject({ ok: true, passed: true, tail: 'real test' });
      });
    });
  },
);
