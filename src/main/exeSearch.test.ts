import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const KEY = 'NoDefaultCurrentDirectoryInExePath';
const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
const savedKey = process.env[KEY];

function asPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform });
}

afterEach(() => {
  Object.defineProperty(process, 'platform', realPlatform);
  if (savedKey === undefined) delete process.env[KEY];
  else process.env[KEY] = savedKey;
  vi.resetModules();
});

describe('exeSearch', () => {
  it('switches the working folder out of the program search on Windows, and an agent gets the old value back', async () => {
    asPlatform('win32');
    delete process.env[KEY];
    vi.resetModules();
    const mod = await import('./exeSearch');
    expect(process.env[KEY]).toBe('1');
    expect(mod.forAgentEnv({ ...process.env })[KEY]).toBeUndefined();
  });

  it('gives an agent the value the owner had set, not "1"', async () => {
    asPlatform('win32');
    process.env[KEY] = '0';
    vi.resetModules();
    const mod = await import('./exeSearch');
    expect(process.env[KEY]).toBe('1');
    expect(mod.forAgentEnv({ ...process.env })[KEY]).toBe('0');
  });

  it('does nothing elsewhere', async () => {
    asPlatform('linux');
    delete process.env[KEY];
    vi.resetModules();
    const mod = await import('./exeSearch');
    expect(process.env[KEY]).toBeUndefined();
    expect(mod.forAgentEnv({ A: '1' })).toEqual({ A: '1' });
  });

  it('is the first import of the main process', () => {
    const text = readFileSync(join(__dirname, 'index.ts'), 'utf8');
    const first = /^\s*import\b[^;]*;/m.exec(text)?.[0];
    expect(first?.replace(/\s+/g, ' ')).toBe("import './exeSearch';");
  });
});
