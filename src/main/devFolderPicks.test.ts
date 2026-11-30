import { describe, expect, it } from 'vitest';
import { createDevFolderPicker } from './devFolderPicks';

describe('the development folder picker', () => {
  it('does nothing without the variable', () => {
    expect(createDevFolderPicker({}, false).next()).toBeUndefined();
    expect(createDevFolderPicker({ CREW_DEV_PICK_FOLDERS: '  ' }, false).next()).toBeUndefined();
  });

  it('does nothing in a packaged app, whatever the variable says', () => {
    expect(createDevFolderPicker({ CREW_DEV_PICK_FOLDERS: 'C:\\x' }, true).next()).toBeUndefined();
  });

  it('hands out the folders in order, then answers like a cancelled dialog', () => {
    const picker = createDevFolderPicker({ CREW_DEV_PICK_FOLDERS: 'C:\\a b|C:\\c| |' }, false);
    expect(picker.next()).toBe('C:\\a b');
    expect(picker.next()).toBe('C:\\c');
    expect(picker.next()).toBeNull();
    expect(picker.next()).toBeNull();
  });
});
