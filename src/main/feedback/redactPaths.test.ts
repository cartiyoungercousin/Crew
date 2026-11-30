import { describe, expect, it } from 'vitest';
import { redactPaths, type PathRoot } from './redactPaths';

const roots: PathRoot[] = [
  { path: 'C:\\Users\\Ann Lee', label: '~' },
  { path: 'C:\\Users\\Ann Lee\\AppData\\Roaming\\crew', label: '<data folder>' },
  { path: 'C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew', label: '<Crew folder>' },
];

describe('redactPaths', () => {
  it('replaces the known folders with labels, even with spaces in the user name', () => {
    expect(
      redactPaths('opened C:\\Users\\Ann Lee\\AppData\\Roaming\\crew\\crew.db ok', roots),
    ).toBe('opened <data folder>\\crew.db ok');
    expect(
      redactPaths('exe C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew\\Crew.exe', roots),
    ).toBe('exe <Crew folder>\\Crew.exe');
  });

  it('matches forward slashes, other letter case and doubled slashes', () => {
    expect(redactPaths('c:/users/ann lee/AppData/Roaming/crew/logs/x.log', roots)).toBe(
      '<data folder>/logs/x.log',
    );
    expect(redactPaths('C:\\\\Users\\\\Ann Lee\\\\AppData\\\\Roaming\\\\crew', roots)).toBe(
      '<data folder>',
    );
  });

  it('does not eat a longer sibling name', () => {
    const out = redactPaths('C:\\Users\\Anna\\proj\\a.ts', roots);
    expect(out).not.toContain('Anna');
    expect(out).toBe('<path>/a.ts');
  });

  it('cuts any other path down to its last part and keeps line and column', () => {
    expect(redactPaths('at D:\\clients\\acme-secret\\src\\main.ts:12:3', roots)).toBe(
      'at <path>/main.ts:12:3',
    );
    expect(redactPaths('read /home/ann/work/acme/notes.md now', roots)).toBe(
      'read <path>/notes.md now',
    );
    expect(redactPaths('share \\\\fileserver\\team\\plans\\q4.xlsx!', roots)).toBe(
      'share <path>/q4.xlsx!',
    );
    expect(redactPaths('cwd ~/Documents/acme/app', roots)).toBe('cwd <path>/app');
  });

  it('cuts file URLs but keeps the scheme', () => {
    expect(
      redactPaths(
        'file:///C:/Users/Bob/AppData/Local/Programs/Crew/resources/app.asar/x.html',
        roots,
      ),
    ).toBe('file:///<path>/x.html');
  });

  it('shortens a bare drive to <path>', () => {
    expect(redactPaths('on D:\\ only', roots)).toBe('on <path> only');
  });

  it('leaves ordinary text, urls, crew-asset links and versions alone', () => {
    const text =
      'GET https://github.com/owner/repo/issues crew-asset://audio/music/a.mp3 v0.1.0 and/or 12:30 a/b';
    expect(redactPaths(text, roots)).toBe(text);
  });

  it('works line by line on a multi-line log', () => {
    const out = redactPaths(
      '2026-11-23 08:56 INFO a C:\\Users\\Ann Lee\\Documents\\acme\\x.ts\n/usr/local/lib/node/y.js here',
      roots,
    );
    expect(out).toBe('2026-11-23 08:56 INFO a <path>/x.ts\n<path>/y.js here');
  });

  it('with no roots only the generic rule applies', () => {
    expect(redactPaths('C:\\Users\\Ann\\x.txt', [])).toBe('<path>/x.txt');
  });
});
