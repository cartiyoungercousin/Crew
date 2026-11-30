import { describe, expect, it, vi } from 'vitest';
import type { MonitorAgent } from '@shared/monitor';
import { AttentionBadge, attentionCount, dotBitmap, type BadgeWindow } from './attention';

const a = (visual: string, approvals = 0): MonitorAgent =>
  ({
    config: { id: 'x', name: 'x', color: '#fff' },
    visual,
    pendingApprovals: Array.from({ length: approvals }, (_, i) => ({ id: String(i), ts: i })),
  }) as unknown as MonitorAgent;

function setup(platform = 'win32', dnd = false, hour = 12) {
  let focused = false;
  let onFocus: () => void = () => undefined;
  const win = {
    isDestroyed: vi.fn(() => false),
    isFocused: () => focused,
    getTitle: () => 'Crew 0.1.7',
    setTitle: vi.fn(),
    setOverlayIcon: vi.fn(),
    flashFrame: vi.fn(),
    on: (_e: 'focus', cb: () => void) => {
      onFocus = cb;
    },
  } satisfies BadgeWindow;
  const app = { dock: { setBadge: vi.fn() }, setBadgeCount: vi.fn() };
  const badge = new AttentionBadge({
    window: win,
    app,
    platform,
    makeIcon: () => 'DOT',
    settings: () => ({ 'calls.dnd': dnd, 'calls.dndStart': 22, 'calls.dndEnd': 7 }),
    now: () => new Date(2026, 0, 1, hour).getTime(),
    throttleMs: 250,
  });
  return { win, app, badge, setFocused: (f: boolean) => (focused = f), focus: () => onFocus() };
}

describe('attentionCount', () => {
  it('counts approvals and errors once per agent, not idle or working ones', () => {
    expect(
      attentionCount([a('idle'), a('working'), a('error'), a('needs_approval', 2), a('idle', 1)]),
    ).toBe(3);
  });
});

describe('dotBitmap', () => {
  it('is 16x16 BGRA, opaque in the middle and clear in the corner', () => {
    const b = dotBitmap();
    expect(b.length).toBe(16 * 16 * 4);
    expect(b[(8 * 16 + 8) * 4 + 3]).toBe(255);
    expect(b[3]).toBe(0);
  });
});

describe('AttentionBadge', () => {
  it('shows the count on Windows and clears the overlay at 0', () => {
    const { win, badge } = setup();
    badge.update([a('error'), a('needs_approval', 1)]);
    expect(win.setOverlayIcon).toHaveBeenLastCalledWith('DOT', '2 need you');
    expect(win.setTitle).toHaveBeenLastCalledWith('Crew 0.1.7 (2)');
    badge.update([a('idle')]);
    expect(win.setOverlayIcon).toHaveBeenLastCalledWith(null, '');
    expect(win.setTitle).toHaveBeenLastCalledWith('Crew 0.1.7');
  });
  it('uses the Dock badge on a Mac and the badge count elsewhere', () => {
    const mac = setup('darwin');
    mac.badge.update([a('error')]);
    expect(mac.app.dock.setBadge).toHaveBeenLastCalledWith('1');
    mac.badge.update([]);
    expect(mac.app.dock.setBadge).toHaveBeenLastCalledWith('');
    const lin = setup('linux');
    lin.badge.update([a('error'), a('error')]);
    expect(lin.app.setBadgeCount).toHaveBeenLastCalledWith(2);
  });
  it('flashes only when the count goes up and the window is not focused', () => {
    const { win, badge, setFocused } = setup();
    badge.update([a('error')]);
    expect(win.flashFrame).toHaveBeenCalledTimes(1);
    badge.update([a('error')]); // same count
    badge.update([]); // down
    expect(win.flashFrame).toHaveBeenCalledTimes(1);
    setFocused(true);
    badge.update([a('error')]); // up, but the user is looking
    expect(win.flashFrame).toHaveBeenCalledTimes(1);
  });
  it('stops flashing when the window gets focus', () => {
    const { win, focus } = setup();
    focus();
    expect(win.flashFrame).toHaveBeenLastCalledWith(false);
  });
  it('does not flash in do-not-disturb hours, but still shows the count', () => {
    const quiet = setup('win32', true, 23);
    quiet.badge.update([a('error')]);
    expect(quiet.win.flashFrame).not.toHaveBeenCalled();
    expect(quiet.win.setOverlayIcon).toHaveBeenCalled();
    const day = setup('win32', true, 12);
    day.badge.update([a('error')]);
    expect(day.win.flashFrame).toHaveBeenCalledWith(true);
  });
  it('folds a burst of pokes into one update', () => {
    vi.useFakeTimers();
    try {
      const { win, badge } = setup();
      const get = vi.fn(() => [a('error')]);
      badge.poke(get);
      badge.poke(get);
      badge.poke(get);
      vi.advanceTimersByTime(300);
      expect(get).toHaveBeenCalledTimes(1);
      expect(win.setOverlayIcon).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it('does nothing once the window is gone', () => {
    const { win, badge } = setup();
    win.isDestroyed.mockReturnValue(true);
    badge.update([a('error')]);
    expect(win.setOverlayIcon).not.toHaveBeenCalled();
  });
});
