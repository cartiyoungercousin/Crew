import { describe, expect, it } from 'vitest';
import {
  arrivedKeys,
  autoConnectFolders,
  canAutoConnect,
  chipLabel,
  isScratchOrSystemFolder,
  newChatChips,
  withRemovedFolder,
  MAX_REMOVED_FOLDERS,
  type AutoConnectContext,
} from './connectChats';
import { comparablePath } from './paths';
import type { UnclaimedFolder } from './rooms';

const folder = (name: string, extra: Partial<UnclaimedFolder> = {}): UnclaimedFolder => ({
  folder: `C:\\Work\\${name}`,
  key: comparablePath(`C:\\Work\\${name}`),
  name,
  agentIds: ['a1'],
  dismissed: false,
  ...extra,
});

const ctx: AutoConnectContext = {
  home: 'C:\\Users\\sam',
  tmpdirs: ['C:\\Users\\sam\\AppData\\Local\\Temp', undefined],
  userData: 'C:\\Users\\sam\\AppData\\Roaming\\crew',
  appData: 'C:\\Users\\sam\\AppData',
  removed: [],
  dismissed: [],
};

describe('which folders get a chip', () => {
  it('shows unclaimed folders, quietly leaves dismissed ones out', () => {
    const { chips, more } = newChatChips([
      folder('release-prep'),
      folder('old-notes', { dismissed: true }),
    ]);
    expect(chips.map((c) => c.name)).toEqual(['release-prep']);
    expect(more).toBe(0);
  });

  it('folds the overflow into a count', () => {
    const list = ['a', 'b', 'c', 'd', 'e'].map((n) => folder(n));
    const { chips, more } = newChatChips(list, 3);
    expect(chips.map((c) => c.name)).toEqual(['a', 'b', 'c']);
    expect(more).toBe(2);
  });

  it('shows nothing when there is nothing', () => {
    expect(newChatChips([])).toEqual({ chips: [], more: 0 });
  });

  it('labels with the folder and the number of chats', () => {
    expect(chipLabel(folder('release-prep'))).toBe('release-prep · 1 chat');
    expect(chipLabel(folder('release-prep', { agentIds: ['a', 'b'] }))).toBe(
      'release-prep · 2 chats',
    );
  });

  it('only a folder that was not seen before arrives', () => {
    const seen = new Set([folder('a').key]);
    expect(arrivedKeys(seen, [folder('a'), folder('b')])).toEqual([folder('b').key]);
  });
});

describe('which folders may get a room automatically', () => {
  it('allows an ordinary project folder', () => {
    expect(canAutoConnect('C:\\Work\\release-prep', ctx)).toBe(true);
    expect(canAutoConnect('C:\\Users\\sam\\code\\release-prep', ctx)).toBe(true);
  });

  it('never the home folder itself (but its subfolders are fine)', () => {
    expect(canAutoConnect('C:\\Users\\sam', ctx)).toBe(false);
    expect(canAutoConnect('c:/users/SAM/', ctx)).toBe(false);
    expect(canAutoConnect('C:\\Users\\sam\\Documents\\app', ctx)).toBe(true);
  });

  it('never a drive root', () => {
    expect(isScratchOrSystemFolder('C:\\', ctx)).toBe(true);
    expect(isScratchOrSystemFolder('/', ctx)).toBe(true);
  });

  it('never temp, scratch or app-data folders', () => {
    expect(canAutoConnect('C:\\Users\\sam\\AppData\\Local\\Temp\\x1', ctx)).toBe(false);
    expect(canAutoConnect('C:\\Users\\sam\\AppData\\Roaming\\crew\\scratch', ctx)).toBe(false);
    expect(canAutoConnect('C:\\Users\\sam\\AppData\\Local\\Programs\\tool', ctx)).toBe(false);
    expect(canAutoConnect('C:\\Work\\scratchpad\\try', ctx)).toBe(false);
    expect(canAutoConnect('C:\\Users\\sam\\.claude\\projects', ctx)).toBe(false);
    expect(canAutoConnect('/home/sam/.claude', { ...ctx, home: '/home/sam' })).toBe(false);
  });

  it('never a folder whose room the owner removed, or one they dismissed', () => {
    expect(canAutoConnect('C:\\Work\\gone', { ...ctx, removed: ['c:/work/GONE'] })).toBe(false);
    expect(canAutoConnect('C:\\Work\\later', { ...ctx, dismissed: ['C:\\Work\\later\\'] })).toBe(
      false,
    );
    expect(canAutoConnect('C:\\Work\\kept', { ...ctx, removed: ['C:\\Work\\gone'] })).toBe(true);
  });

  it('picks from many folders once each, in order', () => {
    const picked = autoConnectFolders(
      [
        'C:\\Work\\a',
        'c:/work/A',
        'C:\\Users\\sam',
        'C:\\Users\\sam\\AppData\\Local\\Temp\\z',
        'C:\\Work\\b',
        '',
      ],
      ctx,
    );
    expect(picked).toEqual(['C:\\Work\\a', 'C:\\Work\\b']);
  });
});

describe('remembering removed rooms', () => {
  it('adds once, newest last, and caps the list', () => {
    expect(withRemovedFolder(['C:\\a'], 'c:/A/')).toEqual(['c:/A/']);
    const many = Array.from({ length: MAX_REMOVED_FOLDERS }, (_, i) => `C:\\f${i}`);
    const next = withRemovedFolder(many, 'C:\\new');
    expect(next).toHaveLength(MAX_REMOVED_FOLDERS);
    expect(next.at(-1)).toBe('C:\\new');
    expect(next[0]).toBe('C:\\f1');
  });
});
