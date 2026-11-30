import { describe, expect, it } from 'vitest';
import type { AppInfo } from '@shared/appInfo';
import {
  aboutRows,
  cliVersionText,
  dataLocations,
  joinPath,
  privacyText,
  sortCredits,
  type CreditEntry,
} from './aboutInfo';

const BS = String.fromCharCode(92);
const DATA = String.raw`C:\Users\me\AppData\Roaming\crew`;

const info = (over: Partial<AppInfo> = {}): AppInfo => ({
  name: 'Crew',
  version: '0.1.0',
  packaged: true,
  platform: 'win32',
  arch: 'x64',
  electron: '45.3.4',
  chrome: '140.0.0.0',
  node: '24.1.0',
  paths: {
    exe: String.raw`C:\Crew\Crew.exe`,
    userData: DATA,
    logs: `${DATA}${BS}logs`,
    crashDumps: String.raw`C:\dumps`,
    assets: String.raw`C:\assets`,
  },
  cli: { installed: true, path: null, version: '2.1.325', loggedIn: true, authMethod: null },
  cliSummary: '',
  previousSessionEndedUnexpectedly: false,
  ...over,
});

const credit = (name: string, required: boolean): CreditEntry => ({
  name,
  author: 'A',
  license: 'CC0-1.0',
  licenseName: 'CC0',
  sourceUrl: 'https://example.com',
  count: 1,
  required,
  credit: `${name} by A`,
});

describe('sortCredits', () => {
  it('puts required credits first, then A to Z, without touching the input', () => {
    const input = [credit('Zed', false), credit('Mid', true), credit('Alpha', false)];
    expect(sortCredits(input).map((c) => c.name)).toEqual(['Mid', 'Alpha', 'Zed']);
    expect(input.map((c) => c.name)).toEqual(['Zed', 'Mid', 'Alpha']);
  });
});

describe('cliVersionText', () => {
  const base = { path: null, loggedIn: false, authMethod: null };
  it('says what it knows', () => {
    expect(cliVersionText(null)).toBe('Not checked yet');
    expect(cliVersionText({ ...base, installed: false, version: null })).toBe('Not installed');
    expect(cliVersionText({ ...base, installed: true, version: '2.1.325' })).toBe('2.1.325');
    expect(cliVersionText({ ...base, installed: true, version: null })).toBe('Installed');
  });
});

describe('aboutRows', () => {
  it('lists the versions and leaves out empty ones', () => {
    expect(aboutRows(info()).map((r) => [r.label, r.value])).toEqual([
      ['Crew', '0.1.0 Beta'],
      ['Claude Code', '2.1.325'],
      ['Electron', '45.3.4'],
      ['Chrome', '140.0.0.0'],
      ['Node', '24.1.0'],
    ]);
    expect(aboutRows(info({ node: '' })).some((r) => r.label === 'Node')).toBe(false);
  });
});

describe('privacyText', () => {
  it('reports the live count in the singular and plural', () => {
    expect(privacyText(0)).toContain('made 0 AI calls of its own since it opened');
    expect(privacyText(1)).toContain('1 AI call of its own');
    expect(privacyText(3)).toContain('3 AI calls of its own');
    expect(privacyText(0)).toContain(
      'Crew never sends file contents, diffs or keys anywhere.',
    );
  });
});

describe('joinPath and dataLocations', () => {
  it('uses the folder’s own slash and never doubles it', () => {
    expect(joinPath(String.raw`C:\data`, 'crew.db')).toBe(String.raw`C:\data\crew.db`);
    expect(joinPath('/home/me/.config/crew', 'crew.db')).toBe('/home/me/.config/crew/crew.db');
    expect(joinPath(String.raw`C:\data` + BS, 'crew.db')).toBe(String.raw`C:\data\crew.db`);
    expect(joinPath('/home/me/crew/', 'crew.db')).toBe('/home/me/crew/crew.db');
  });

  it('points at the data folder, the database inside it and the logs folder', () => {
    expect(dataLocations(info())).toEqual({
      dataFolder: DATA,
      database: `${DATA}${BS}crew.db`,
      logs: `${DATA}${BS}logs`,
    });
  });
});
