import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppInfo } from '@shared/appInfo';
import { feedbackSubject, versionLine, windowTitle } from '@shared/feedback';
import {
  buildDiagnostics,
  buildReport,
  cleanLine,
  feedbackFileName,
  pathRoots,
  readRecentLogLines,
  sortLogFiles,
} from './diagnostics';
import { buildIssueUrl, buildMailto, isAllowedFeedbackLink } from './links';

const info: AppInfo = {
  name: 'crew',
  version: '0.1.0',
  packaged: true,
  platform: 'win32',
  arch: 'x64',
  electron: '45.3.4',
  chrome: '156.0.0.0',
  node: '24.0.0',
  paths: {
    exe: 'C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew\\Crew.exe',
    userData: 'C:\\Users\\Ann Lee\\AppData\\Roaming\\crew',
    logs: 'C:\\Users\\Ann Lee\\AppData\\Roaming\\crew\\logs',
    crashDumps: '',
    assets: '',
  },
  cli: null,
  cliSummary: 'Claude Code 2.1.325: installed, logged in (claude.ai)',
  previousSessionEndedUnexpectedly: false,
  storeEdition: false,
};
const roots = pathRoots(
  info,
  'C:\\Users\\Ann Lee',
  'C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew',
);

let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = '';
});

describe('the diagnostics text', () => {
  it('has the version, the OS, the CLI status and the log lines, with folders and tokens removed', () => {
    const text = buildDiagnostics({
      info,
      osLine: 'Windows 11 Home 10.0.26200',
      roots,
      logLines: [
        '2026-11-23 08:56:47.778 INFO crew-asset:// serves C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew\\resources\\assets',
        '2026-11-23 08:56:48.000 ERROR token=sk-ant-oat01-abcdefghijklmnop failed at D:\\clients\\acme\\x.ts:1:2',
        '2026-11-23 08:56:49.000 INFO header Authorization: Bearer abcdef123456 ok',
      ],
    });
    expect(text).toContain('Crew 0.1.0 Beta (installed build)');
    expect(text).toContain('Windows 11 Home 10.0.26200, x64');
    expect(text).toContain('Claude Code 2.1.325: installed, logged in (claude.ai)');
    expect(text).toContain('Newest 3 log lines');
    expect(text).toContain('<Crew folder>\\resources\\assets');
    expect(text).toContain('<path>/x.ts:1:2');
    for (const secret of ['sk-ant-oat01', 'abcdef123456', 'Ann Lee', 'clients', 'acme'])
      expect(text).not.toContain(secret);
  });

  it('says so when there is no log yet', () => {
    const text = buildDiagnostics({ info, osLine: 'Windows', roots, logLines: [] });
    expect(text).toContain('(no log lines yet)');
  });

  it('is unchanged by a second pass (the main process cleans text the form already showed)', () => {
    const text = buildDiagnostics({
      info,
      osLine: 'Windows 11',
      roots,
      logLines: ['x C:\\Users\\Ann Lee\\Documents\\a\\b.ts and sk-ant-abcdefghijkl'],
    });
    const again = text
      .split('\n')
      .map((line) => cleanLine(line, roots))
      .join('\n');
    expect(again).toBe(text);
  });
});

describe('reading the log files', () => {
  const write = (name: string, lines: string[]) =>
    writeFileSync(join(dir, name), lines.join('\n') + '\n');

  it('orders files oldest first, a rotated file before the current one of its day', () => {
    expect(
      sortLogFiles([
        'crew-2026-11-23.log',
        'crew-2026-11-23.1.log',
        'crew-2026-11-22.log',
        'notes.txt',
        'crew-x.log',
      ]),
    ).toEqual(['crew-2026-11-22.log', 'crew-2026-11-23.1.log', 'crew-2026-11-23.log']);
  });

  it('returns the newest N lines across files, oldest first', () => {
    dir = mkdtempSync(join(tmpdir(), 'crew-fb-'));
    write('crew-2026-11-22.log', ['a1', 'a2', 'a3']);
    write('crew-2026-11-23.log', ['b1', '', 'b2']);
    expect(readRecentLogLines(dir, 4)).toEqual(['a2', 'a3', 'b1', 'b2']);
    expect(readRecentLogLines(dir, 200)).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    expect(readRecentLogLines(dir, 1)).toEqual(['b2']);
  });

  it('returns nothing for a missing folder', () => {
    dir = mkdtempSync(join(tmpdir(), 'crew-fb-'));
    mkdirSync(join(dir, 'empty'));
    expect(readRecentLogLines(join(dir, 'nope'), 200)).toEqual([]);
    expect(readRecentLogLines(join(dir, 'empty'), 200)).toEqual([]);
  });
});

describe('the saved file text', () => {
  it('holds the message, and the diagnostics only when chosen', () => {
    const when = new Date('2026-11-23T08:45:12Z');
    const withDiag = buildReport('It froze when I opened the house.', 'Crew 0.1.0 Beta', when);
    expect(withDiag).toContain('It froze when I opened the house.');
    expect(withDiag).toContain('Diagnostics');
    expect(withDiag).toContain('Crew 0.1.0 Beta');
    const without = buildReport('hello', null, when);
    expect(without).not.toContain('Diagnostics');
    expect(buildReport('   ', null, when)).toContain('(nothing written)');
  });

  it('names the file by local time', () => {
    expect(feedbackFileName(new Date(2026, 10, 3, 4, 5, 6))).toBe(
      'crew-feedback-20261103-040506.zip',
    );
  });
});

describe('the links', () => {
  const input = {
    message: 'The overlay vanished after sleep.\nSecond line.',
    version: '0.1.0',
    osLine: 'Windows 11, x64',
    zipName: 'crew-feedback-20261123-084512.zip',
  };

  it('builds a mailto with a subject and body, no attachment', () => {
    const url = buildMailto('beta@example.com', input);
    expect(url.startsWith('mailto:beta@example.com?subject=')).toBe(true);
    const params = new URL(url).searchParams;
    expect(params.get('subject')).toBe('Crew 0.1.0 feedback: The overlay vanished after sleep.');
    expect(params.get('body')).toContain('Second line.');
    expect(params.get('body')).toContain('crew-feedback-20261123-084512.zip');
    expect([...new URL(url).searchParams.keys()]).toEqual(['subject', 'body']);
  });

  it('opens a draft with no recipient when none is set', () => {
    expect(buildMailto('', input).startsWith('mailto:?subject=')).toBe(true);
  });

  it('builds a GitHub issue link for the repository and refuses a bad repository', () => {
    const url = buildIssueUrl('cartiyoungercousin/Crew', input)!;
    expect(url.startsWith('https://github.com/cartiyoungercousin/Crew/issues/new?title=')).toBe(
      true,
    );
    expect(new URL(url).searchParams.get('body')).toContain('The overlay vanished after sleep.');
    expect(buildIssueUrl('not a repo', input)).toBeNull();
    expect(buildIssueUrl('a/b/../c', input)).toBeNull();
  });

  it('cuts a very long message to keep the link short enough', () => {
    const long = { ...input, message: 'word '.repeat(5000) };
    const mail = buildMailto('a@b.co', long);
    expect(mail.length).toBeLessThanOrEqual(1900);
    expect(decodeURIComponent(mail)).toContain('...');
    expect(buildIssueUrl('a/b', long)!.length).toBeLessThanOrEqual(7000);
  });

  it('only lets a mailto or a GitHub new-issue link through', () => {
    expect(isAllowedFeedbackLink(buildMailto('a@b.co', input))).toBe(true);
    expect(isAllowedFeedbackLink(buildIssueUrl('a/b', input)!)).toBe(true);
    for (const bad of [
      'https://evil.example/issues/new?x=1',
      'file:///C:/x',
      'javascript:alert(1)',
      'https://github.com/a/b/pulls?x=1',
    ])
      expect(isAllowedFeedbackLink(bad)).toBe(false);
  });
});

describe('shared feedback helpers', () => {
  it('names the version and the window', () => {
    expect(versionLine('0.1.0')).toBe('Crew 0.1.0 Beta');
    expect(windowTitle('0.1.0')).toBe('Crew 0.1.0 Beta');
  });
  it('makes a short subject from the first line', () => {
    expect(feedbackSubject('', '0.1.0')).toBe('Crew 0.1.0 feedback');
    expect(feedbackSubject('x'.repeat(100), '0.1.0').length).toBeLessThan(100);
    expect(feedbackSubject('x'.repeat(100), '0.1.0').endsWith('...')).toBe(true);
  });
});
