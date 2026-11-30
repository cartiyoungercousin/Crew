import { describe, expect, it } from 'vitest';
import {
  CREW_LOOK,
  DEFAULT_PRO_STRIP,
  PRO_LOOK,
  STRIP_HEADER_HEIGHT,
  STRIP_MAX_ROWS,
  STRIP_ROW_HEIGHT,
  STRIP_WIDTH,
  isProStrip,
  isUiMode,
  modeText,
  parseUiMode,
  resolveProTheme,
  roomWord,
  stripHeight,
  stripPlacement,
  windowLook,
} from './uiMode';
import { SETTING_DEFAULTS, validateSetting } from './settings';

describe('the interface mode', () => {
  it('is Crew by default, for an existing install and a new one', () => {
    expect(SETTING_DEFAULTS['ui.mode']).toBe('crew');
    expect(parseUiMode(undefined)).toBe('crew');
    expect(parseUiMode('nonsense')).toBe('crew');
    expect(parseUiMode('pro')).toBe('pro');
  });

  it('knows its two values and nothing else', () => {
    expect(isUiMode('crew')).toBe(true);
    expect(isUiMode('pro')).toBe(true);
    expect(isUiMode('professional')).toBe(false);
    expect(validateSetting('ui.mode', 'pro').ok).toBe(true);
    expect(validateSetting('ui.mode', 'dark').ok).toBe(false);
  });

  it('offers Professional once, after the setup, and never again once it was answered', () => {
    expect(SETTING_DEFAULTS['ui.proOfferSeen']).toBe(false);
    expect(validateSetting('ui.proOfferSeen', true).ok).toBe(true);
    expect(validateSetting('ui.proOfferSeen', 'yes').ok).toBe(false);
  });

  it('is dark by default and follows the computer on request', () => {
    expect(SETTING_DEFAULTS['ui.proTheme']).toBe('dark');
    expect(resolveProTheme('dark', false)).toBe('dark');
    expect(resolveProTheme('light', true)).toBe('light');
    expect(resolveProTheme('system', true)).toBe('dark');
    expect(resolveProTheme('system', false)).toBe('light');
  });

  it('has no sound until the owner asks for it', () => {
    expect(SETTING_DEFAULTS['ui.proSounds']).toBe(false);
  });
});

describe('words', () => {
  it('rooms are projects in Professional mode and rooms in Crew mode', () => {
    expect(roomWord('crew')).toBe('Room');
    expect(roomWord('crew', true)).toBe('Rooms');
    expect(roomWord('pro')).toBe('Project');
    expect(roomWord('pro', true)).toBe('Projects');
  });

  it('says a sentence the way the mode says it', () => {
    const sentence = 'Remove the room? Rooms hold agents; this room is empty.';
    expect(modeText('crew', sentence)).toBe(sentence);
    expect(modeText('pro', sentence)).toBe(
      'Remove the project? Projects hold agents; this project is empty.',
    );
    expect(modeText('pro', 'a broom')).toBe('a broom'); // whole words only
  });
});

describe('the status strip setting', () => {
  it('is on by default and not placed yet', () => {
    expect(DEFAULT_PRO_STRIP).toEqual({ on: true, x: null, y: null });
    expect(isProStrip(DEFAULT_PRO_STRIP)).toBe(true);
    expect(validateSetting('ui.proStrip', { on: false, x: 40, y: -12 }).ok).toBe(true);
  });

  it('refuses a half-placed, non-integer or absurd position', () => {
    expect(isProStrip({ on: true, x: 10, y: null })).toBe(false);
    expect(isProStrip({ on: true, x: 1.5, y: 2 })).toBe(false);
    expect(isProStrip({ on: true, x: 1e9, y: 0 })).toBe(false);
    expect(isProStrip({ on: 'yes', x: null, y: null })).toBe(false);
    expect(isProStrip(null)).toBe(false);
    expect(isProStrip([])).toBe(false);
  });

  it('is as tall as its rows, capped, with a line for the ones that do not fit', () => {
    expect(stripHeight(3, false)).toBe(STRIP_HEADER_HEIGHT + 3 * STRIP_ROW_HEIGHT);
    expect(stripHeight(0, false)).toBe(STRIP_HEADER_HEIGHT + STRIP_ROW_HEIGHT);
    expect(stripHeight(40, true)).toBe(
      STRIP_HEADER_HEIGHT + STRIP_MAX_ROWS * STRIP_ROW_HEIGHT + STRIP_ROW_HEIGHT,
    );
  });

  const primary = { x: 0, y: 0, width: 1920, height: 1040 };
  const size = { width: STRIP_WIDTH, height: 200 };

  it('goes to the top right of the primary display until it is dragged', () => {
    const at = stripPlacement({ x: null, y: null }, size, [primary], primary);
    expect(at.x + size.width).toBeLessThan(primary.width);
    expect(primary.width - (at.x + size.width)).toBeGreaterThan(0);
    expect(at.y).toBeGreaterThanOrEqual(0);
  });

  it('keeps where the owner put it when a screen still shows it', () => {
    expect(stripPlacement({ x: 500, y: 300 }, size, [primary], primary)).toEqual({
      x: 500,
      y: 300,
    });
    // on a second display to the right
    const second = { x: 1920, y: 0, width: 1920, height: 1080 };
    expect(stripPlacement({ x: 2400, y: 100 }, size, [primary, second], primary)).toEqual({
      x: 2400,
      y: 100,
    });
  });

  it('comes back to the primary display when its screen was unplugged', () => {
    const at = stripPlacement({ x: 2400, y: 100 }, size, [primary], primary);
    expect(at.x).toBeLessThan(primary.width);
    expect(at.x).toBeGreaterThanOrEqual(0);
  });
});

describe('the first frame', () => {
  it('shows the colour the page will draw, so nothing flashes', () => {
    expect(windowLook('crew', 'dark', true)).toBe(CREW_LOOK);
    expect(windowLook('pro', 'dark', false)).toBe(PRO_LOOK.dark);
    expect(windowLook('pro', 'light', true)).toBe(PRO_LOOK.light);
    expect(windowLook('pro', 'system', true)).toBe(PRO_LOOK.dark);
  });
});
