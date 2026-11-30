import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import {
  ForegroundWatcher,
  PROBE_SCRIPT,
  QUNS,
  coversMonitor,
  isFullscreenForeground,
  parseProbe,
  stateFromProbe,
  type ForegroundInfo,
  type HelperProcess,
} from './fullscreen';

const MONITOR = { left: 0, top: 0, right: 2560, bottom: 1600 };
const info = (over: Partial<ForegroundInfo> = {}): ForegroundInfo => ({
  pid: 4242,
  windowClass: 'GameWindow',
  window: { ...MONITOR },
  monitor: { ...MONITOR },
  hasCaption: false,
  notificationState: QUNS.acceptsNotifications,
  ...over,
});

describe('parseProbe', () => {
  it('reads the helper line', () => {
    const p = parseProbe('27968|Chrome_WidgetWin_1|-11,-11,2571,1539|0,0,2560,1600|1|5');
    expect(p).toEqual({
      pid: 27968,
      windowClass: 'Chrome_WidgetWin_1',
      window: { left: -11, top: -11, right: 2571, bottom: 1539 },
      monitor: { left: 0, top: 0, right: 2560, bottom: 1600 },
      hasCaption: true,
      notificationState: 5,
    });
  });
  it('rejects anything that is not a probe line (noise from the shell, a partial line)', () => {
    for (const bad of [
      '',
      '#< CLIXML',
      'a|b|c',
      '1|x|1,2,3|1,2,3,4|1|5',
      '1|x|1,2,3,4|1,2,3,4|2|5',
      '1|x|1,2,3,4|1,2,3,4|1|five',
    ]) {
      expect(parseProbe(bad), bad).toBeNull();
    }
  });
});

describe('isFullscreenForeground', () => {
  it('a borderless window covering its whole monitor is fullscreen', () => {
    expect(isFullscreenForeground(info(), 1)).toBe(true);
  });
  it('a maximized window (title bar, taskbar still there) is not', () => {
    expect(
      isFullscreenForeground(
        info({ hasCaption: true, window: { left: -8, top: -8, right: 2568, bottom: 1550 } }),
        1,
      ),
    ).toBe(false);
  });
  it('a window with a title bar that the OS reports as a fullscreen app still counts', () => {
    expect(
      isFullscreenForeground(info({ hasCaption: true, notificationState: QUNS.busy }), 1),
    ).toBe(true);
  });
  it('Direct3D fullscreen and presentation mode count whatever the rectangle says', () => {
    expect(
      isFullscreenForeground(
        info({
          notificationState: QUNS.d3dFullScreen,
          window: { left: 0, top: 0, right: 800, bottom: 600 },
        }),
        1,
      ),
    ).toBe(true);
    expect(
      isFullscreenForeground(
        info({
          notificationState: QUNS.presentation,
          window: { left: 0, top: 0, right: 800, bottom: 600 },
        }),
        1,
      ),
    ).toBe(true);
  });
  it('the desktop, the taskbar and Crew itself never count', () => {
    expect(isFullscreenForeground(info({ windowClass: 'Progman' }), 1)).toBe(false);
    expect(isFullscreenForeground(info({ windowClass: 'WorkerW' }), 1)).toBe(false);
    expect(isFullscreenForeground(info({ windowClass: 'Shell_TrayWnd' }), 1)).toBe(false);
    expect(isFullscreenForeground(info({ pid: 77 }), 77)).toBe(false);
    expect(isFullscreenForeground(null, 1)).toBe(false);
    expect(isFullscreenForeground(info({ pid: 0 }), 1)).toBe(false);
  });
  it('a window on a bigger monitor than it covers is not fullscreen', () => {
    expect(coversMonitor(info({ window: { left: 0, top: 0, right: 1920, bottom: 1080 } }))).toBe(
      false,
    );
    expect(coversMonitor(info({ window: { left: 1, top: 1, right: 2559, bottom: 1599 } }))).toBe(
      true,
    );
  });
});

describe('stateFromProbe', () => {
  it('reports the monitor of a fullscreen window and the foreground rectangle of an ordinary one', () => {
    const fs = stateFromProbe(info(), 1);
    expect(fs).toEqual({ fullscreen: true, monitor: MONITOR, window: MONITOR });
    const win = stateFromProbe(
      info({ hasCaption: true, window: { left: 100, top: 80, right: 900, bottom: 700 } }),
      1,
    );
    expect(win.fullscreen).toBe(false);
    expect(win.monitor).toBeNull();
    expect(win.window).toEqual({ left: 100, top: 80, right: 900, bottom: 700 });
    // Crew's own window and the shell are not "where the user is typing"
    expect(stateFromProbe(info({ pid: 5 }), 5).window).toBeNull();
    expect(stateFromProbe(info({ windowClass: 'Shell_TrayWnd' }), 1).window).toBeNull();
  });
});

describe('the helper script', () => {
  it('reads positions only: no window titles, no process names, one probe line per change', () => {
    expect(PROBE_SCRIPT).toContain('GetForegroundWindow');
    expect(PROBE_SCRIPT).toContain('SHQueryUserNotificationState');
    expect(PROBE_SCRIPT).not.toMatch(
      /GetWindowText|MainWindowTitle|Get-Process|QueryFullProcessImageName/,
    );
    expect(PROBE_SCRIPT).toMatch(/Start-Sleep -Milliseconds 1500/); // at most every 2 s
  });
});

describe('ForegroundWatcher', () => {
  function fake() {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const events = new EventEmitter();
    let killed = 0;
    const child: HelperProcess = {
      stdout,
      stderr,
      kill: () => {
        killed++;
      },
      on: (event: string, listener: (...args: never[]) => void) =>
        events.on(event, listener as never),
    } as HelperProcess;
    return { child, stdout, events, killed: () => killed };
  }

  it('does nothing off Windows', () => {
    const states: unknown[] = [];
    const w = new ForegroundWatcher({ platform: 'linux', onChange: (s) => states.push(s) });
    w.start();
    expect(w.supported).toBe(false);
    expect(w.running).toBe(false);
  });

  it('starts the helper, reports changes only, and goes quiet when stopped', async () => {
    const f = fake();
    const states: { fullscreen: boolean }[] = [];
    const w = new ForegroundWatcher({
      platform: 'win32',
      ownPid: 1,
      spawn: () => f.child,
      onChange: (s) => states.push(s),
    });
    w.start();
    w.start(); // idempotent
    expect(w.running).toBe(true);
    f.stdout.write('4242|GameWindow|0,0,2560,1600|0,0,2560,1600|0|5\n');
    f.stdout.write('4242|GameWindow|0,0,2560,1600|0,0,2560,1600|0|5\n'); // same again: no report
    f.stdout.write('noise\n');
    f.stdout.write('7|Chrome_WidgetWin_1|10,10,900,700|0,0,2560,1600|1|5\n');
    await new Promise((r) => setTimeout(r, 5));
    expect(states.map((s) => s.fullscreen)).toEqual([true, false]);
    w.stop();
    expect(f.killed()).toBe(1);
    expect(w.running).toBe(false);
  });

  it('a stopped helper that exits after a quick restart does not orphan the new one or spawn a third', () => {
    vi.useFakeTimers();
    try {
      const helpers = [fake(), fake(), fake()];
      let spawned = 0;
      const w = new ForegroundWatcher({
        platform: 'win32',
        ownPid: 1,
        spawn: () => helpers[spawned++]!.child,
        onChange: () => undefined,
      });
      w.start(); // A
      w.stop(); // desk mode off: A is killed, its exit comes a moment later...
      w.start(); // ...desk mode back on: B
      helpers[0]!.events.emit('exit');
      expect(w.running).toBe(true); // B is still the helper Crew holds
      vi.advanceTimersByTime(5000);
      expect(spawned).toBe(2); // no restart was triggered by A's exit
      w.stop();
      expect(helpers[1]!.killed()).toBe(1); // and B is the one stopped
    } finally {
      vi.useRealTimers();
    }
  });
});
