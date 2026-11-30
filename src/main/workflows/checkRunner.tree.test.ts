import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { realCheckProcess } from './checkRunner';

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
