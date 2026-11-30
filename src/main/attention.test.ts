import { describe, expect, it, vi } from 'vitest';
import type { MonitorAgent } from '@shared/monitor';
import {
  AttentionBadge,
  AttentionWatch,
  attentionCount,
  dotBitmap,
  type BadgeWindow,
} from './attention';

const a = (visual: string, approvals = 0): MonitorAgent =>
  ({
    config: { id: 'x', name: 'x', color: '#fff' },
    visual,
    pendingApprovals: Array.from({ length: approvals }, (_, i) => ({
      id: String(i),
      requestId: `r${i}`,
      ts: i,
    })),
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

describe('AttentionWatch', () => {
  it('says so when an approval, an error or an answer changes who needs the owner, and only then', () => {
    const watch = new AttentionWatch();
    expect(watch.changed(a('running'))).toBe(false);
    expect(watch.changed(a('needs_approval', 1))).toBe(true);
    expect(watch.changed(a('needs_approval', 1))).toBe(false);
    expect(watch.changed(a('needs_approval', 2))).toBe(true);
    expect(watch.changed(a('thinking'))).toBe(true);
    expect(watch.changed(a('editing'))).toBe(false);
    expect(watch.changed(a('error'))).toBe(true);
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
    badge.update([a('error')]);
    badge.update([]); // down
    expect(win.flashFrame).toHaveBeenCalledTimes(1);
    setFocused(true);
    badge.update([a('error')]);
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

describe('AttentionBadge: one flash per new thing', () => {
  const ask = (agentId: string, ...requestIds: string[]): MonitorAgent =>
    ({
      config: { id: agentId, name: agentId, color: '#fff' },
      visual: 'needs_approval',
      pendingApprovals: requestIds.map((requestId, i) => ({ requestId, ts: i })),
    }) as unknown as MonitorAgent;
  const broken = (agentId: string): MonitorAgent =>
    ({
      config: { id: agentId, name: agentId, color: '#fff' },
      visual: 'error',
      pendingApprovals: [],
    }) as unknown as MonitorAgent;

  function clocked() {
    let t = 1_000_000;
    const win = {
      isDestroyed: () => false,
      isFocused: () => false,
      getTitle: () => 'Crew',
      setTitle: vi.fn(),
      setOverlayIcon: vi.fn(),
      flashFrame: vi.fn(),
      on: () => undefined,
    } satisfies BadgeWindow;
    const badge = new AttentionBadge({
      window: win,
      app: { setBadgeCount: vi.fn() },
      platform: 'win32',
      makeIcon: () => 'DOT',
      settings: () => ({ 'calls.dnd': false, 'calls.dndStart': 22, 'calls.dndEnd': 7 }),
      now: () => t,
    });
    const flashes = () => win.flashFrame.mock.calls.filter((c) => c[0] === true).length;
    return { badge, flashes, advance: (ms: number) => (t += ms) };
  }

  it('the same approval going away and coming back does not flash again', () => {
    const { badge, flashes, advance } = clocked();
    badge.update([ask('scout', 'r1')]);
    expect(flashes()).toBe(1);
    advance(3000);
    badge.update([]); // answered elsewhere, or the card closed for a moment
    advance(60_000);
    badge.update([ask('scout', 'r1')]); // the very same request back
    expect(flashes()).toBe(1);
  });

  it('waiting, working, waiting within a few seconds is one flash, even as a new request', () => {
    const { badge, flashes, advance } = clocked();
    badge.update([ask('scout', 'r1')]);
    advance(2000);
    badge.update([]);
    advance(2000);
    badge.update([ask('scout', 'r2')]);
    expect(flashes()).toBe(1);
  });

  it('a new request later, or another agent, flashes; one that stays does not', () => {
    const { badge, flashes, advance } = clocked();
    badge.update([ask('scout', 'r1')]);
    advance(60_000);
    badge.update([ask('scout', 'r1')]); // still the same one, a minute on
    expect(flashes()).toBe(1);
    badge.update([ask('scout', 'r1'), ask('maya', 'm1')]);
    expect(flashes()).toBe(2);
    advance(60_000);
    badge.update([ask('scout', 'r1', 'r3'), ask('maya', 'm1')]);
    expect(flashes()).toBe(3);
  });

  it('an error that lasts flashes once; one that flips off and on within seconds too', () => {
    const { badge, flashes, advance } = clocked();
    badge.update([broken('ana')]);
    advance(30_000);
    badge.update([broken('ana')]);
    advance(1000);
    badge.update([]);
    advance(2000);
    badge.update([broken('ana')]);
    expect(flashes()).toBe(1);
  });
});
