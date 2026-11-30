import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuitAgentFacts } from '@shared/quitGuard';

// The quit guard with the tray

const fx = vi.hoisted(() => {
  /** A tiny event emitter (vi.hoisted runs before the imports) */
  class Emitter {
    private readonly map = new Map<string, Array<(...args: unknown[]) => void>>();
    on(name: string, fn: (...args: unknown[]) => void): this {
      this.map.set(name, [...(this.map.get(name) ?? []), fn]);
      return this;
    }
    emit(name: string, ...args: unknown[]): void {
      for (const fn of this.map.get(name) ?? []) fn(...args);
    }
    removeAllListeners(): void {
      this.map.clear();
    }
  }
  const app = Object.assign(new Emitter(), { quit: () => undefined as void });
  const powerMonitor = new Emitter();
  const dialog = {
    showMessageBox: (..._args: unknown[]) =>
      Promise.resolve({ response: 1, checkboxChecked: false }),
  };
  return { app, powerMonitor, dialog, windows: [] as unknown[], quits: 0, quitDone: false };
});

vi.mock('electron', () => ({ app: fx.app, dialog: fx.dialog, powerMonitor: fx.powerMonitor }));

import { installQuitGuard, SESSION_END_GRACE_MS } from './quitGuard';

class FakeWindow extends EventEmitter {
  visible = true;
  minimized = false;
  destroyed = false;
  closed = false;
  hide = vi.fn(() => {
    this.visible = false;
    this.emit('hide');
  });
  show(): void {
    this.visible = true;
    this.emit('show');
  }
  isDestroyed(): boolean {
    return this.destroyed;
  }
  isVisible(): boolean {
    return this.visible;
  }
  isMinimized(): boolean {
    return this.minimized;
  }
}

interface Ev {
  prevented: boolean;
  preventDefault(): void;
}
const ev = (): Ev => ({
  prevented: false,
  preventDefault() {
    this.prevented = true;
  },
});

// Electron's close of one window: 'close', then closed unless prevented.
function closeWindow(win: FakeWindow): boolean {
  const e = ev();
  win.emit('close', e);
  if (e.prevented) return false;
  win.closed = true;
  win.destroyed = true;
  return true;
}

fx.app.quit = () => {
  fx.quits += 1;
  const e = ev();
  fx.app.emit('before-quit', e);
  if (e.prevented) return;
  for (const w of fx.windows as FakeWindow[]) if (!w.closed && !closeWindow(w)) return;
  fx.quitDone = true;
};

const flush = () => new Promise((r) => setTimeout(r, 0));
const busy: QuitAgentFacts[] = [
  { name: 'Scout', adapter: 'claude-cli', busy: true, approvals: 0, queued: 0 },
];

function setup(opts: { keepInTray?: boolean; facts?: QuitAgentFacts[]; answer?: number } = {}) {
  fx.app.removeAllListeners();
  fx.powerMonitor.removeAllListeners();
  fx.quits = 0;
  fx.quitDone = false;
  const win = new FakeWindow();
  fx.windows = [win];
  const showMessageBox = vi.fn((..._args: unknown[]) =>
    Promise.resolve({ response: opts.answer ?? 0, checkboxChecked: false }),
  );
  fx.dialog.showMessageBox = showMessageBox;
  const onHidden = vi.fn();
  const log = vi.fn();
  const guard = installQuitGuard({
    window: win as never,
    facts: () => opts.facts ?? [],
    enabled: () => true,
    stopAsking: vi.fn(),
    ...(opts.keepInTray === undefined ? {} : { keepInTray: () => opts.keepInTray! }),
    onHidden,
    log,
  });
  return { win, guard, showMessageBox, onHidden, log };
}

beforeEach(() => {
  fx.windows = [];
});

describe('closing the window with "Keep Crew running" on', () => {
  it('hides the window instead of quitting, asks nothing, and says so to onHidden', () => {
    const { win, showMessageBox, onHidden } = setup({ keepInTray: true, facts: busy });
    expect(closeWindow(win)).toBe(false);
    expect(win.hide).toHaveBeenCalledTimes(1);
    expect(win.closed).toBe(false);
    expect(showMessageBox).not.toHaveBeenCalled(); // a working agent keeps working: nothing to ask
    expect(onHidden).toHaveBeenCalledTimes(1);
    expect(fx.quits).toBe(0);
  });

  it('hides again each time the window is shown and closed', () => {
    const { win, onHidden } = setup({ keepInTray: true });
    closeWindow(win);
    win.show();
    closeWindow(win);
    expect(win.hide).toHaveBeenCalledTimes(2);
    expect(onHidden).toHaveBeenCalledTimes(2); // the note itself shows once: noticeOnce (tray.test.ts)
  });

  it('a minimised window the owner closes from the taskbar hides too', () => {
    const { win } = setup({ keepInTray: true });
    win.minimized = true;
    expect(closeWindow(win)).toBe(false);
    expect(win.hide).toHaveBeenCalled();
  });
});

describe('Quit from the tray (app.quit) while Crew is hidden', () => {
  it('asks the quit question exactly once, on its own, and then quits for real', async () => {
    const { win, showMessageBox } = setup({ keepInTray: true, facts: busy, answer: 0 });
    closeWindow(win); // hidden in the tray
    fx.app.quit(); // the tray's Quit Crew
    await flush();
    expect(showMessageBox).toHaveBeenCalledTimes(1);
    expect(showMessageBox.mock.calls[0]).toHaveLength(1); // no parent: the window is hidden
    expect(fx.quitDone).toBe(true);
    expect(win.closed).toBe(true); // closed, not hidden again
    expect(win.hide).toHaveBeenCalledTimes(1);
  });

  it('a second Quit while the question is up asks nothing more', async () => {
    const { win, showMessageBox } = setup({ keepInTray: true, facts: busy, answer: 0 });
    closeWindow(win);
    fx.app.quit();
    fx.app.quit();
    await flush();
    expect(showMessageBox).toHaveBeenCalledTimes(1);
    expect(fx.quitDone).toBe(true);
  });

  it('with nothing running, quits at once without a question and without hiding', () => {
    const { win, showMessageBox } = setup({ keepInTray: true });
    win.show();
    fx.app.quit();
    expect(showMessageBox).not.toHaveBeenCalled();
    expect(win.hide).not.toHaveBeenCalled();
    expect(win.closed).toBe(true);
    expect(fx.quitDone).toBe(true);
  });

  it('"Keep Crew open" leaves Crew running, and closing the window still only hides it', async () => {
    const { win, showMessageBox } = setup({ keepInTray: true, facts: busy, answer: 1 });
    fx.app.quit();
    await flush();
    expect(showMessageBox).toHaveBeenCalledTimes(1);
    expect(fx.quitDone).toBe(false);
    expect(closeWindow(win)).toBe(false);
    expect(win.hide).toHaveBeenCalledTimes(1);
  });
});

describe('ways out that are not the owner: Crew quits without hiding or asking', () => {
  it.each(['query-session-end', 'session-end'])('Windows ending the session (%s)', (name) => {
    const { win, showMessageBox } = setup({ keepInTray: true, facts: busy });
    win.emit(name, ev());
    expect(closeWindow(win)).toBe(true);
    expect(win.hide).not.toHaveBeenCalled();
    fx.app.quit();
    expect(fx.quitDone).toBe(true);
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it('a shutdown another app cancels: after the grace, closing hides again (the quit question is not lost)', () => {
    vi.useFakeTimers();
    try {
      const { win } = setup({ keepInTray: true, facts: busy });
      win.emit('query-session-end', ev());
      vi.advanceTimersByTime(SESSION_END_GRACE_MS + 1);
      expect(closeWindow(win)).toBe(false);
      expect(win.hide).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a session that really ends stays let out after the grace', () => {
    vi.useFakeTimers();
    try {
      const { win } = setup({ keepInTray: true, facts: busy });
      win.emit('query-session-end', ev());
      win.emit('session-end', ev());
      vi.advanceTimersByTime(SESSION_END_GRACE_MS + 1);
      expect(closeWindow(win)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the computer shutting down (powerMonitor)', () => {
    const { win, showMessageBox } = setup({ keepInTray: true, facts: busy });
    fx.powerMonitor.emit('shutdown');
    expect(closeWindow(win)).toBe(true);
    expect(win.hide).not.toHaveBeenCalled();
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it('a close that reaches the hidden window (the installer or Windows closing a Crew in the tray)', () => {
    const { win, showMessageBox, log } = setup({ keepInTray: true, facts: busy });
    closeWindow(win);
    expect(closeWindow(win)).toBe(true); // nobody can click a hidden window: let it go
    expect(win.hide).toHaveBeenCalledTimes(1);
    expect(showMessageBox).not.toHaveBeenCalled();
    expect(log.mock.calls.flat().join('\n')).toMatch(/quits without asking/);
  });
});

describe('a close request while Crew sits in the tray', () => {
  it('ends Crew when the window was minimised as it was closed (Windows still calls it minimised)', () => {
    const { win } = setup({ keepInTray: true });
    win.visible = false;
    win.minimized = true;
    expect(closeWindow(win)).toBe(false); // closed from the taskbar: hidden
    expect(closeWindow(win)).toBe(true); // the next one is not the user's: it goes through
    expect(win.hide).toHaveBeenCalledTimes(1);
  });

  it('ends Crew when it reaches a desk window (the only one Windows can see then)', async () => {
    const { win, guard, showMessageBox } = setup({ keepInTray: true, facts: busy });
    closeWindow(win);
    guard.deskWindowClosing(ev(), false);
    await flush();
    expect(fx.quitDone).toBe(true);
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it('with the office on screen, a desk window closed from outside asks first when work would stop', async () => {
    const { guard, showMessageBox } = setup({ keepInTray: true, facts: busy, answer: 1 });
    const e = ev();
    guard.deskWindowClosing(e, false);
    await flush();
    expect(e.prevented).toBe(true); // the buddies stay
    expect(showMessageBox).toHaveBeenCalledTimes(1);
    expect(fx.quitDone).toBe(false);
  });

  it('Alt+F4 in an open chat bubble closes neither the buddies nor Crew', async () => {
    const { guard } = setup({ keepInTray: true });
    const e = ev();
    guard.deskWindowClosing(e, true);
    await flush();
    expect(e.prevented).toBe(true);
    expect(fx.quits).toBe(0);
  });

  it('a real quit closes the desk windows without a word', () => {
    const { guard } = setup({ keepInTray: true });
    fx.app.quit();
    const e = ev();
    guard.deskWindowClosing(e, false);
    expect(e.prevented).toBe(false);
    expect(fx.quits).toBe(1);
  });
});

describe('with "Keep Crew running" off, closing quits as before', () => {
  it('asks first when work would stop, and quits when the owner says Quit', async () => {
    const { win, showMessageBox } = setup({ keepInTray: false, facts: busy, answer: 0 });
    expect(closeWindow(win)).toBe(false);
    await flush();
    expect(showMessageBox).toHaveBeenCalledTimes(1);
    expect(fx.quitDone).toBe(true);
    expect(win.hide).not.toHaveBeenCalled();
  });

  it('closes at once when nothing is running', () => {
    const { win, showMessageBox } = setup({ keepInTray: false });
    expect(closeWindow(win)).toBe(true);
    expect(showMessageBox).not.toHaveBeenCalled();
    expect(win.hide).not.toHaveBeenCalled();
  });

  it('a guard without the option behaves the same (closing quits)', () => {
    const { win } = setup({ facts: [] });
    expect(closeWindow(win)).toBe(true);
    expect(win.hide).not.toHaveBeenCalled();
  });
});
