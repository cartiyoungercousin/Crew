import { lstatSync, readdirSync, statSync } from 'node:fs';
import { win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { absolutePathEntries, resolveProgram, resolveShim } from './resolveProgram';

const env = (path: string): NodeJS.ProcessEnv => ({ Path: path });

describe('absolutePathEntries', () => {
  it('keeps full paths only', () => {
    expect(
      absolutePathEntries(
        '.;;C:\\Tools;bin;"D:\\With Space\\bin";..\\x;\\rooted;\\\\host\\share;E:/slash',
      ),
    ).toEqual(['C:\\Tools', 'D:\\With Space\\bin', 'E:/slash']);
  });
});

describe('resolveProgram', () => {
  it('finds git.exe in the first full-path folder that has it', () => {
    const has = new Set(['C:\\second\\git.exe', 'C:\\third\\git.exe']);
    const found = resolveProgram('git', {
      platform: 'win32',
      env: env('.;C:\\first;C:\\second;C:\\third'),
      isFile: (p) => has.has(p),
    });
    expect(found).toBe('C:\\second\\git.exe');
  });

  it('never takes a program from a relative entry, the working folder included', () => {
    const asked: string[] = [];
    const found = resolveProgram('gh', {
      platform: 'win32',
      env: env('.;;bin;..\\tools'),
      isFile: (p) => {
        asked.push(p);
        return true;
      },
    });
    expect(found).toBeNull();
    expect(asked).toEqual([]);
  });

  it('is null when nothing is installed', () => {
    expect(
      resolveProgram('git', { platform: 'win32', env: env('C:\\a;C:\\b'), isFile: () => false }),
    ).toBeNull();
  });

  it('reads PATH whatever its case', () => {
    expect(
      resolveProgram('git', {
        platform: 'win32',
        env: { PATH: 'C:\\a' },
        isFile: (p) => p === 'C:\\a\\git.exe',
      }),
    ).toBe('C:\\a\\git.exe');
  });

  it('takes a name with its ending as it is, and leaves a path alone', () => {
    const isFile = (p: string) => p === 'C:\\win\\cmd.exe';
    const win = { platform: 'win32' as const, env: env('C:\\win'), isFile };
    expect(resolveProgram('cmd.exe', win)).toBe('C:\\win\\cmd.exe');
    expect(resolveProgram('./tools/run', win)).toBe('./tools/run');
    expect(resolveProgram('D:\\x\\node.exe', win)).toBe('D:\\x\\node.exe');
  });

  it('keeps the plain name outside Windows', () => {
    expect(resolveProgram('git', { platform: 'darwin', env: env('') })).toBe('git');
  });
});

describe('resolveShim', () => {
  const has = (...files: string[]) => ({
    env: env('.;C:\\node'),
    isFile: (p: string) => files.includes(p),
  });

  it('finds a batch file by its short name in PATH only', () => {
    const both = has('C:\\p\\npm.cmd', 'C:\\node\\npm.cmd');
    expect(resolveShim('npm', 'C:\\p', both)).toBe('C:\\node\\npm.cmd');
    expect(resolveShim('npm', 'C:\\p', has('C:\\p\\npm.cmd'))).toBeNull();
  });

  it('takes one named with its ending from the project when PATH has none', () => {
    const wrapper = 'C:\\p\\gradlew.bat';
    expect(resolveShim('gradlew.bat', 'C:\\p', has(wrapper))).toBe(wrapper);
  });
});

// Microsoft Store programs (python, pwsh, winget) are aliases that statSync refuses
const APPS = win32.join(process.env.LOCALAPPDATA ?? 'C:\\none', 'Microsoft', 'WindowsApps');
const alias = ((): string | undefined => {
  if (process.platform !== 'win32') return undefined;
  try {
    return readdirSync(APPS).find((name) => {
      if (!name.toLowerCase().endsWith('.exe')) return false;
      try {
        statSync(win32.join(APPS, name));
        return false;
      } catch {
        return lstatSync(win32.join(APPS, name)).isSymbolicLink();
      }
    });
  } catch {
    return undefined;
  }
})();

describe.runIf(alias !== undefined)('a program from the Microsoft Store', () => {
  it('is found', () => {
    expect(resolveProgram(alias!, { env: env(APPS) })).toBe(win32.join(APPS, alias!));
  });
});
