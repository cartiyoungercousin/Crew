import { describe, expect, it } from 'vitest';
import {
  hasSensitiveSegment,
  isPlainPath,
  placeInRoots,
  relativeInside,
  splitAbsolute,
} from './safePath';

describe('splitAbsolute', () => {
  it('splits POSIX, drive and network paths, collapsing "." and ".."', () => {
    expect(splitAbsolute('/work/app/./src/../report.md')).toEqual({
      prefix: '',
      segments: ['work', 'app', 'report.md'],
    });
    expect(splitAbsolute('C:\\Work\\App\\report.md')).toEqual({
      prefix: 'c:',
      segments: ['Work', 'App', 'report.md'],
    });
    expect(splitAbsolute('c:/Work//App/')).toEqual({ prefix: 'c:', segments: ['Work', 'App'] });
    expect(splitAbsolute('\\\\Server\\Share\\a\\b.png')).toEqual({
      prefix: '//server/share',
      segments: ['a', 'b.png'],
    });
  });

  it('refuses relative paths, empty ones, NUL, and a climb above the root', () => {
    for (const bad of [
      '',
      'report.md',
      './report.md',
      '../x',
      'C:report.md',
      '/a/../..',
      'C:\\a\\..\\..\\b',
      '\\\\server',
      '/a\0b',
    ]) {
      expect(splitAbsolute(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('relativeInside', () => {
  it('gives the path below the folder, strictly', () => {
    expect(relativeInside('/work/app', '/work/app/reports/q3.md', false)).toBe('reports/q3.md');
    expect(relativeInside('/work/app/', '/work/app/a.png', false)).toBe('a.png');
    expect(relativeInside('/work/app', '/work/app', false)).toBeNull(); // the folder itself
  });

  it('refuses a look-alike folder, a sibling, another drive and a traversal', () => {
    expect(relativeInside('/work/app', '/work/app-other/a.png', false)).toBeNull();
    expect(relativeInside('/work/app', '/work/other/a.png', false)).toBeNull();
    expect(relativeInside('/work/app', '/work/app/../other/a.png', false)).toBeNull();
    expect(relativeInside('/work/app', '/work/app/../../etc/passwd', false)).toBeNull();
    expect(relativeInside('C:\\work\\app', 'D:\\work\\app\\a.png', true)).toBeNull();
    expect(
      relativeInside('C:\\work\\app', 'C:\\work\\app\\..\\..\\Windows\\x.png', true),
    ).toBeNull();
    expect(relativeInside('\\\\srv\\share\\app', '\\\\srv\\other\\app\\a.png', true)).toBeNull();
  });

  it('compares without case only when asked to', () => {
    expect(relativeInside('C:\\Work\\App', 'c:\\work\\app\\Reports\\Q3.md', true)).toBe(
      'Reports/Q3.md',
    );
    expect(relativeInside('/Work/App', '/work/app/q3.md', false)).toBeNull();
    expect(relativeInside('/Work/App', '/work/app/q3.md', true)).toBe('q3.md');
  });
});

describe('placeInRoots', () => {
  it('picks the deepest folder that holds the file', () => {
    const roots = ['/work', '/work/app', '/other'];
    expect(placeInRoots(roots, '/work/app/reports/a.md', false)).toEqual({
      root: '/work/app',
      rel: 'reports/a.md',
    });
    expect(placeInRoots(roots, '/work/misc/a.md', false)).toEqual({
      root: '/work',
      rel: 'misc/a.md',
    });
    expect(placeInRoots(roots, '/etc/passwd', false)).toBeNull();
    expect(placeInRoots([], '/work/a.md', false)).toBeNull();
  });
});

describe('hasSensitiveSegment', () => {
  it('flags folders that hold keys, logins and a repository plumbing, not the file name itself', () => {
    expect(hasSensitiveSegment('.ssh/id_rsa.png')).toBe(true);
    expect(hasSensitiveSegment('a/.aws/c.png')).toBe(true);
    expect(hasSensitiveSegment('.git/x.png')).toBe(true);
    expect(hasSensitiveSegment('node_modules/p/x.png')).toBe(true);
    expect(hasSensitiveSegment('.Claude/x.png')).toBe(true);
    expect(hasSensitiveSegment('reports/q3.md')).toBe(false);
    expect(hasSensitiveSegment('.gitignore')).toBe(false);
  });
});

describe('isPlainPath', () => {
  it('accepts an ordinary path and refuses control characters and absurd lengths', () => {
    expect(isPlainPath('/work/app/a b.png')).toBe(true);
    expect(isPlainPath('')).toBe(false);
    expect(isPlainPath('a\nb')).toBe(false);
    expect(isPlainPath('a'.repeat(2000))).toBe(false);
    expect(isPlainPath(42)).toBe(false);
  });
});
