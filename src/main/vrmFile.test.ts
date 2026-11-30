import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isVrmPath, readVrmFile } from './vrmFile';
import { isDecision, isId } from './ipcValidation';

const dir = mkdtempSync(join(tmpdir(), 'crew-vrm-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('readVrmFile', () => {
  it('returns path, name and exact bytes', async () => {
    const file = join(dir, 'me.vrm');
    writeFileSync(file, Buffer.from([1, 2, 3, 4]));
    const vrm = await readVrmFile(file);
    expect(vrm.name).toBe('me.vrm');
    expect(vrm.path).toBe(file);
    expect([...vrm.data]).toEqual([1, 2, 3, 4]);
    expect(vrm.data.byteLength).toBe(4);
  });

  it('rejects files over the size cap, non-.vrm files and missing files', async () => {
    const big = join(dir, 'big.vrm');
    writeFileSync(big, Buffer.alloc(100));
    await expect(readVrmFile(big, 50)).rejects.toThrow(/limit/);
    const other = join(dir, 'x.txt');
    writeFileSync(other, 'x');
    await expect(readVrmFile(other)).rejects.toThrow(/\.vrm/);
    await expect(readVrmFile(join(dir, 'missing.vrm'))).rejects.toThrow();
    await expect(readVrmFile(dir + '/sub.vrm')).rejects.toThrow();
  });
});

describe('validation helpers', () => {
  it('isVrmPath', () => {
    expect(isVrmPath('C:/a/b.VRM')).toBe(true);
    expect(isVrmPath('/a/b.vrm')).toBe(true);
    for (const bad of ['', 'a.glb', 5, null, undefined, 'a\0.vrm', 'x'.repeat(5000) + '.vrm']) {
      expect(isVrmPath(bad)).toBe(false);
    }
  });
  it('isId and isDecision', () => {
    expect(isId('abc')).toBe(true);
    expect([isId(''), isId(1), isId({}), isId('x'.repeat(500))]).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(isDecision('deny')).toBe(true);
    expect(isDecision('allow_once')).toBe(true);
    expect(isDecision('always_allow')).toBe(true);
    expect([isDecision('yes'), isDecision(null), isDecision(1)]).toEqual([false, false, false]);
  });
});
