import { describe, expect, it } from 'vitest';
import { runFile } from './runFile';

// These run the Node binary itself with `-e` (never a Claude prompt).
describe('runFile', () => {
  it('collects stdout and exit code 0', async () => {
    const result = await runFile(process.execPath, ['-e', 'console.log("hi")']);
    expect(result).toMatchObject({ code: 0, timedOut: false });
    expect(result.stdout.trim()).toBe('hi');
  });

  it('reports a non-zero exit code with its output', async () => {
    const result = await runFile(process.execPath, ['-e', 'console.log("x");process.exit(3)']);
    expect(result.code).toBe(3);
    expect(result.stdout.trim()).toBe('x');
    expect(result.spawnError).toBeUndefined();
  });

  it('reports a program that does not exist without throwing', async () => {
    const result = await runFile('definitely-not-a-real-program-xyz', ['--version']);
    expect(result.code).toBeNull();
    expect(result.spawnError).toBeTruthy();
  });

  it('times out slow programs', async () => {
    const result = await runFile(process.execPath, ['-e', 'setTimeout(()=>{}, 10000)'], {
      timeoutMs: 300,
    });
    expect(result.timedOut).toBe(true);
    expect(result.code).toBeNull();
  });
});
