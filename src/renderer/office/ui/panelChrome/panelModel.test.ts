import { describe, expect, it, vi } from 'vitest';
import {
  CHAT_MAX_WIDTH,
  CHAT_MIN_WIDTH,
  ExpandStack,
  STAGE_MIN_WIDTH,
  WIDTH_STEP,
  clampChatWidth,
  expandLabel,
  isExpandHotkey,
  isExpanded,
  nextSize,
  nudgeWidth,
  parseStoredWidth,
  widthStorageKey,
  type Expandable,
} from './panelModel';

describe('the sizes a panel cycles through', () => {
  it('goes normal, large, full, normal on the chat panel', () => {
    expect(nextSize('normal', 3)).toBe('large');
    expect(nextSize('large', 3)).toBe('full');
    expect(nextSize('full', 3)).toBe('normal');
  });

  it('goes normal, large, normal on a panel without a full-window size', () => {
    expect(nextSize('normal', 2)).toBe('large');
    expect(nextSize('large', 2)).toBe('normal');
  });

  it('says what the next press does', () => {
    expect(expandLabel('normal', 3)).toBe('Expand');
    expect(expandLabel('large', 3)).toBe('Fill the window');
    expect(expandLabel('full', 3)).toBe('Restore size');
    expect(expandLabel('large', 2)).toBe('Restore size');
    expect(isExpanded('normal')).toBe(false);
    expect(isExpanded('large')).toBe(true);
  });
});

describe('the chat panel width', () => {
  it('stays between the minimum and the maximum', () => {
    expect(clampChatWidth(100, 1600)).toBe(CHAT_MIN_WIDTH);
    expect(clampChatWidth(500, 1600)).toBe(500);
    expect(clampChatWidth(3000, 3000)).toBe(CHAT_MAX_WIDTH);
    expect(clampChatWidth(Number.NaN, 1600)).toBe(CHAT_MIN_WIDTH);
  });

  it('leaves the stage its share of a narrow window', () => {
    const window = 900;
    expect(clampChatWidth(800, window)).toBe(window - STAGE_MIN_WIDTH);
    expect(clampChatWidth(800, 500)).toBe(CHAT_MIN_WIDTH); // a window too small for both: the panel keeps its minimum
  });

  it('is remembered separately in each interface mode', () => {
    expect(widthStorageKey('crew')).toBe('crew.chat.width.crew');
    expect(widthStorageKey('pro')).toBe('crew.chat.width.pro');
    expect(widthStorageKey('crew')).not.toBe(widthStorageKey('pro'));
  });

  it('reads a stored width back, and ignores nonsense', () => {
    expect(parseStoredWidth('512')).toBe(512);
    expect(parseStoredWidth('512.4')).toBe(512);
    for (const bad of [null, '', 'wide', '100', '99999', 'NaN'])
      expect(parseStoredWidth(bad), String(bad)).toBeNull();
  });

  it('moves from the keyboard: left widens (the panel is on the right), right narrows', () => {
    expect(nudgeWidth(400, 'ArrowLeft', false, 1600)).toBe(400 + WIDTH_STEP);
    expect(nudgeWidth(400, 'ArrowRight', false, 1600)).toBe(400 - WIDTH_STEP);
    expect(nudgeWidth(400, 'ArrowLeft', true, 1600)).toBe(400 + WIDTH_STEP * 4);
    expect(nudgeWidth(330, 'ArrowRight', true, 1600)).toBe(CHAT_MIN_WIDTH);
    expect(nudgeWidth(400, 'Home', false, 1600)).toBe(CHAT_MIN_WIDTH);
    expect(nudgeWidth(400, 'End', false, 1600)).toBe(CHAT_MAX_WIDTH);
    expect(nudgeWidth(400, 'a', false, 1600)).toBeNull();
  });
});

describe('the shortcut', () => {
  const key = (
    k: string,
    mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {},
  ) => ({
    key: k,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });

  it('is Ctrl+Shift+F or Cmd+Shift+F, and nothing else', () => {
    expect(isExpandHotkey(key('F', { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isExpandHotkey(key('f', { metaKey: true, shiftKey: true }))).toBe(true);
    expect(isExpandHotkey(key('f', { ctrlKey: true }))).toBe(false);
    expect(isExpandHotkey(key('f', { shiftKey: true }))).toBe(false);
    expect(isExpandHotkey(key('f', { ctrlKey: true, shiftKey: true, altKey: true }))).toBe(false);
    expect(isExpandHotkey(key('d', { ctrlKey: true, shiftKey: true }))).toBe(false); // Ctrl+Shift+D is the Dashboard switch
  });
});

describe('which open panel the shortcut and Esc belong to', () => {
  const panel = (id: string, start = false) => {
    let expanded = start;
    const entry: Expandable = {
      id,
      isExpanded: () => expanded,
      toggle: vi.fn(() => void (expanded = !expanded)),
      restore: vi.fn(() => void (expanded = false)),
    };
    return entry;
  };

  it('does nothing with no panel open', () => {
    const stack = new ExpandStack();
    expect(stack.toggleTop()).toBe(false);
    expect(stack.escape()).toBe(false);
  });

  it('gives the shortcut to the panel opened last', () => {
    const stack = new ExpandStack();
    const chat = panel('chat');
    const run = panel('run');
    stack.push(chat);
    stack.push(run);
    expect(stack.toggleTop()).toBe(true);
    expect(run.toggle).toHaveBeenCalledTimes(1);
    expect(chat.toggle).not.toHaveBeenCalled();
  });

  it('lets Esc peel one layer at a time: restore the expanded top panel, else leave the key alone', () => {
    const stack = new ExpandStack();
    const chat = panel('chat', true);
    const run = panel('run', false);
    stack.push(chat);
    stack.push(run);
    // the run view is on top and not expanded: Esc is not spent (the run view closes itself)
    expect(stack.escape()).toBe(false);
    expect(chat.restore).not.toHaveBeenCalled();
    const off = stack.push(panel('modal-ish', true));
    expect(stack.escape()).toBe(true);
    off();
    expect(stack.size).toBe(2);
  });

  it('forgets a panel that closed', () => {
    const stack = new ExpandStack();
    const a = panel('a');
    const off = stack.push(a);
    off();
    off(); // twice is harmless
    expect(stack.top()).toBeNull();
  });
});
