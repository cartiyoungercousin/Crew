import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CURSOR_FEED_HZ,
  agentNeedsApproval,
  cursorInWindow,
  deskShowing,
  effectiveDeskVisible,
  isSnoozed,
  nearWindow,
  overlayBoundsFor,
  overlayDisplays,
  parseHideMode,
  snoozeUntil,
  wantsCursorFeed,
} from './overlay';

describe('overlayBoundsFor', () => {
  it('covers the whole work area of the display (not just a strip)', () => {
    expect(overlayBoundsFor({ x: 0, y: 0, width: 1707, height: 1019 })).toEqual({
      x: 0,
      y: 0,
      width: 1707,
      height: 1019,
    });
  });
  it('follows a work area that does not start at the origin (taskbar on top, a second monitor)', () => {
    expect(overlayBoundsFor({ x: 1920, y: 40, width: 1280, height: 720 })).toEqual({
      x: 1920,
      y: 40,
      width: 1280,
      height: 720,
    });
  });
  it('rounds fractional DIP bounds', () => {
    const b = overlayBoundsFor({ x: 0.4, y: 0.6, width: 1706.6, height: 1018.7 });
    expect(Number.isInteger(b.x) && Number.isInteger(b.width) && Number.isInteger(b.height)).toBe(
      true,
    );
  });
});

describe('cursorInWindow and nearWindow', () => {
  it('gives the cursor relative to the window top-left (may be outside)', () => {
    const b = { x: 1920, y: 40, width: 1280, height: 720 };
    expect(cursorInWindow({ x: 2000, y: 100 }, b)).toEqual({ x: 80, y: 60 });
    expect(cursorInWindow({ x: 100, y: 10 }, b)).toEqual({ x: -1820, y: -30 });
  });
  it('treats a pointer far outside as being on another display', () => {
    const b = { x: 0, y: 0, width: 1920, height: 1040 };
    expect(nearWindow({ x: 960, y: 500 }, b)).toBe(true);
    expect(nearWindow({ x: -100, y: 500 }, b)).toBe(true);
    expect(nearWindow({ x: 2500, y: 500 }, b)).toBe(false);
  });
});

describe('agentNeedsApproval', () => {
  it('is true for a pending approval or the needs_approval state', () => {
    expect(agentNeedsApproval({ visual: 'idle', pendingApprovals: [{}] })).toBe(true);
    expect(agentNeedsApproval({ visual: 'needs_approval', pendingApprovals: [] })).toBe(true);
    expect(agentNeedsApproval({ visual: 'editing', pendingApprovals: [] })).toBe(false);
  });
});

describe('the cursor feed', () => {
  it('runs at 15 Hz, only while desk mode is visible and the screen is unlocked', () => {
    expect(CURSOR_FEED_HZ).toBe(15);
    expect(wantsCursorFeed(true, false)).toBe(true);
    expect(wantsCursorFeed(false, false)).toBe(false);
    expect(wantsCursorFeed(true, true)).toBe(false);
  });
});

describe('hiding the buddies', () => {
  const now = new Date(2026, 10, 18, 14, 30, 0).getTime();

  it('"for 1 hour" ends exactly one hour from now', () => {
    expect(snoozeUntil('hour', new Date(now))).toBe(now + 3_600_000);
  });
  it('"until tomorrow" ends at 06:00 the next morning', () => {
    const until = new Date(snoozeUntil('tomorrow', new Date(now)));
    expect(until.getDate()).toBe(19);
    expect(until.getHours()).toBe(6);
    expect(until.getMinutes()).toBe(0);
  });
  it('after midnight and before six, "until tomorrow" means 06:00 today', () => {
    const late = new Date(2026, 10, 19, 1, 15, 0);
    const until = new Date(snoozeUntil('tomorrow', late));
    expect(until.getDate()).toBe(19);
    expect(until.getHours()).toBe(6);
  });
  it('the overlay shows only when switched on and not snoozed', () => {
    expect(effectiveDeskVisible({ deskModeVisible: true }, now)).toBe(true);
    expect(effectiveDeskVisible({ deskModeVisible: false }, now)).toBe(false);
    expect(effectiveDeskVisible({ deskModeVisible: true, deskSnoozeUntil: now + 1000 }, now)).toBe(
      false,
    );
    expect(effectiveDeskVisible({ deskModeVisible: true, deskSnoozeUntil: now - 1 }, now)).toBe(
      true,
    );
    expect(isSnoozed({ deskModeVisible: true, deskSnoozeUntil: null }, now)).toBe(false);
  });
  it('only accepts the two documented modes from IPC', () => {
    expect(parseHideMode('hour')).toBe('hour');
    expect(parseHideMode('tomorrow')).toBe('tomorrow');
    expect(parseHideMode('forever')).toBeNull();
    expect(parseHideMode(3)).toBeNull();
  });
});

describe('overlayDisplays', () => {
  const displays = [
    { id: 2, primary: false, workArea: { x: 1920, y: 0, width: 1280, height: 720 } },
    { id: 1, primary: true, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
  ];
  it('uses only the primary display by default, so the crew stays together', () => {
    expect(overlayDisplays(displays, false).map((d) => d.id)).toEqual([1]);
  });
  it('uses every display (primary first) when spread out', () => {
    expect(overlayDisplays(displays, true).map((d) => d.id)).toEqual([1, 2]);
  });
});

describe('deskShowing', () => {
  it('is off while the buddies are hidden for a while, so the toolbar, the palette and the music agree with the desktop', () => {
    expect(deskShowing(null)).toBe(false);
    expect(deskShowing({ deskModeVisible: true, deskSnoozeUntil: null })).toBe(true);
    expect(deskShowing({ deskModeVisible: true, deskSnoozeUntil: 5 })).toBe(false);
    expect(deskShowing({ deskModeVisible: false })).toBe(false);
  });

  it('every window that says or uses "buddies on" asks it (the raw switch stays on through a snooze)', () => {
    for (const file of [
      'office/ui/Hud.tsx',
      'office/ui/nav/crewCommands.ts',
      'office/OfficeController.ts',
      'overlay/Overlay.tsx',
    ]) {
      const text = readFileSync(join(__dirname, '../renderer', file), 'utf8');
      expect(text, file).toContain('deskShowing(');
      expect(text, file).not.toMatch(/deskModeVisible (\?\?|&&)/);
    }
  });
});
