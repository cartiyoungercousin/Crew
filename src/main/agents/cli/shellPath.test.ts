import { describe, expect, it } from 'vitest';
import { commonBinDirs, mergePath, parseShellPath } from './shellPath';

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

describe('commonBinDirs', () => {
  it('includes the native installer folder and Homebrew', () => {
    const dirs = commonBinDirs('/Users/me').map((d) => d.split('\\').join('/'));
    expect(dirs).toContain('/Users/me/.local/bin');
    expect(dirs).toContain('/opt/homebrew/bin');
  });
});
