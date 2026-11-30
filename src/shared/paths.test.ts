import { describe, expect, it } from 'vitest';
import { isDisallowedWorkspace, middleEllipsis, pathSegments, shortWorkspace } from './paths';

const BS = String.fromCharCode(92);
const win = (path: string): string => path.split('/').join(BS);

describe('shortWorkspace', () => {
  it('keeps the last two segments with forward slashes', () => {
    expect(shortWorkspace(win('C:/Users/you/Documents/Shop/frontend'))).toBe('Shop/frontend');
    expect(shortWorkspace('/home/me/code/Shop/frontend/')).toBe('Shop/frontend');
    expect(shortWorkspace('C:/Work/Shop/frontend')).toBe('Shop/frontend');
  });
  it('handles short paths and roots', () => {
    expect(shortWorkspace(win('C:/proj'))).toBe('C:/proj');
    expect(shortWorkspace('/proj')).toBe('proj');
    expect(shortWorkspace(win('C:/'))).toBe('C:');
    expect(shortWorkspace('')).toBe('');
  });
  it('can keep a different number of segments', () => {
    expect(shortWorkspace('/a/b/c/d', 3)).toBe('b/c/d');
    expect(shortWorkspace('/a/b/c/d', 0)).toBe('d');
  });
});

describe('middleEllipsis', () => {
  it('leaves short text alone', () => {
    expect(middleEllipsis('abc', 3)).toBe('abc');
    expect(middleEllipsis('', 5)).toBe('');
  });
  it('shortens to exactly max characters, keeping both ends', () => {
    const path = win('C:/Users/you/AppData/Local/Temp/claude/p3ws');
    const out = middleEllipsis(path, 24);
    expect(out).toHaveLength(24);
    expect(out.startsWith(win('C:/Users'))).toBe(true);
    expect(out.endsWith('p3ws')).toBe(true);
    expect(out).toContain('…');
  });
  it('copes with tiny limits', () => {
    expect(middleEllipsis('abcdefgh', 0)).toBe('');
    expect(middleEllipsis('abcdefgh', 2)).toBe('…');
    expect(middleEllipsis('abcdefgh', 3)).toHaveLength(3);
  });
});

describe('isDisallowedWorkspace', () => {
  const rules = {
    tmpdir: [win('C:/Users/me/AppData/Local/Temp'), undefined, win('C:/Windows/Temp')],
    userData: win('C:/Users/me/AppData/Roaming/crew'),
  };
  it('refuses temp folders, in any spelling or case', () => {
    expect(isDisallowedWorkspace(win('C:/Users/me/AppData/Local/Temp/x'), rules)).toBe(true);
    expect(isDisallowedWorkspace('c:/users/me/appdata/local/temp', rules)).toBe(true);
    expect(isDisallowedWorkspace(win('C:/Windows/Temp/job'), rules)).toBe(true);
  });
  it('refuses a scratchpad segment anywhere', () => {
    expect(isDisallowedWorkspace(win('D:/work/claude/scratchpad/p3ws'), rules)).toBe(true);
    expect(isDisallowedWorkspace('/home/me/scratchpad', rules)).toBe(true);
  });
  it('refuses the app data folder and everything in it', () => {
    expect(isDisallowedWorkspace(win('C:/Users/me/AppData/Roaming/crew'), rules)).toBe(true);
    expect(isDisallowedWorkspace(win('C:/Users/me/AppData/Roaming/crew/workspaces/a'), rules)).toBe(
      true,
    );
  });
  it('accepts real project folders, including look-alike names', () => {
    expect(isDisallowedWorkspace(win('C:/Users/me/Documents/Shop/frontend'), rules)).toBe(false);
    expect(isDisallowedWorkspace(win('C:/Users/me/AppData/Local/Temporary'), rules)).toBe(false);
    expect(isDisallowedWorkspace(win('C:/Users/me/AppData/Roaming/crew-notes'), rules)).toBe(false);
    expect(isDisallowedWorkspace('/home/me/scratchpads/x', rules)).toBe(false);
  });
  it('refuses an empty path', () => {
    expect(isDisallowedWorkspace('', rules)).toBe(true);
  });
  describe('a folder Crew made for agents (the scratch room) stays allowed under the data folder', () => {
    const scratch = win('C:/Users/me/AppData/Roaming/crew/scratch');
    const withScratch = { ...rules, allow: [scratch] };
    it('allows that folder and what is inside it, in any spelling', () => {
      expect(isDisallowedWorkspace(scratch, withScratch)).toBe(false);
      expect(
        isDisallowedWorkspace(win('C:/Users/me/AppData/Roaming/crew/scratch/notes'), withScratch),
      ).toBe(false);
      expect(isDisallowedWorkspace('c:/users/me/appdata/roaming/CREW/Scratch', withScratch)).toBe(
        false,
      );
    });
    it('still refuses the rest of the data folder, and look-alikes of the allowed one', () => {
      expect(isDisallowedWorkspace(win('C:/Users/me/AppData/Roaming/crew'), withScratch)).toBe(
        true,
      );
      expect(
        isDisallowedWorkspace(win('C:/Users/me/AppData/Roaming/crew/workspaces/a'), withScratch),
      ).toBe(true);
      expect(
        isDisallowedWorkspace(win('C:/Users/me/AppData/Roaming/crew/scratch2'), withScratch),
      ).toBe(true);
    });
    it('never allows a temp folder or a scratchpad segment, whatever the allow list says', () => {
      const odd = { ...rules, allow: [win('C:/Users/me/AppData/Local/Temp'), '/x/scratchpad'] };
      expect(isDisallowedWorkspace(win('C:/Users/me/AppData/Local/Temp/job'), odd)).toBe(true);
      expect(isDisallowedWorkspace('/x/scratchpad/p', odd)).toBe(true);
    });
    it('does nothing when there is no allow list', () => {
      expect(isDisallowedWorkspace(scratch, rules)).toBe(true);
    });
  });
  it('splits segments on both separators', () => {
    expect(pathSegments(`C:${BS}a/b${BS}${BS}c`)).toEqual(['C:', 'a', 'b', 'c']);
  });
});
