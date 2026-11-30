import { spawn as nodeSpawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import { log, logError } from './log';

export const POLL_MS = 1500;

export const QUNS = {
  busy: 2,
  d3dFullScreen: 3,
  presentation: 4,
  acceptsNotifications: 5,
} as const;

export interface ForegroundInfo {
  pid: number;
  windowClass: string;
  window: { left: number; top: number; right: number; bottom: number };
  monitor: { left: number; top: number; right: number; bottom: number };
  hasCaption: boolean;
  notificationState: number;
}

export const PROBE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class CrewFs {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO i);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
  [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
  public static string Probe() {
    IntPtr h = GetForegroundWindow();
    int q = 0; try { SHQueryUserNotificationState(out q); } catch {}
    if (h == IntPtr.Zero) return "0||0,0,0,0|0,0,0,0|1|" + q;
    RECT r; GetWindowRect(h, out r);
    IntPtr m = MonitorFromWindow(h, 2);
    MONITORINFO mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    GetMonitorInfo(m, ref mi);
    StringBuilder sb = new StringBuilder(64); GetClassName(h, sb, 64);
    uint pid; GetWindowThreadProcessId(h, out pid);
    int style = GetWindowLong(h, -16);
    int caption = ((style & 0xC00000) == 0xC00000) ? 1 : 0;
    return pid + "|" + sb + "|" + r.Left + "," + r.Top + "," + r.Right + "," + r.Bottom + "|" +
      mi.rcMonitor.Left + "," + mi.rcMonitor.Top + "," + mi.rcMonitor.Right + "," + mi.rcMonitor.Bottom + "|" + caption + "|" + q;
  }
}
"@
try { [void][CrewFs]::SetProcessDpiAwarenessContext([IntPtr](-4)) } catch {}
$last = ''
while ($true) {
  $now = [CrewFs]::Probe()
  if ($now -ne $last) { $last = $now; [Console]::Out.WriteLine($now); [Console]::Out.Flush() }
  Start-Sleep -Milliseconds ${POLL_MS}
}
`;

const FOUR = /^(-?\d+),(-?\d+),(-?\d+),(-?\d+)$/;

export function parseProbe(line: string): ForegroundInfo | null {
  const parts = line.trim().split('|');
  if (parts.length !== 6) return null;
  const [pid, windowClass, win, mon, caption, state] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const w = FOUR.exec(win);
  const m = FOUR.exec(mon);
  if (!w || !m || !/^\d+$/.test(pid) || !/^[01]$/.test(caption) || !/^-?\d+$/.test(state))
    return null;
  const rect = (g: RegExpExecArray) => ({
    left: +g[1]!,
    top: +g[2]!,
    right: +g[3]!,
    bottom: +g[4]!,
  });
  return {
    pid: +pid,
    windowClass,
    window: rect(w),
    monitor: rect(m),
    hasCaption: caption === '1',
    notificationState: +state,
  };
}

// Windows that cover a monitor but are not "an app gone fullscreen": the desktop and the taskbar.
const SHELL_CLASSES: ReadonlySet<string> = new Set([
  '',
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
  'NotifyIconOverflowWindow',
]);

export function coversMonitor(info: ForegroundInfo): boolean {
  const { window: w, monitor: m } = info;
  return (
    m.right > m.left &&
    w.left <= m.left + 1 &&
    w.top <= m.top + 1 &&
    w.right >= m.right - 1 &&
    w.bottom >= m.bottom - 1
  );
}

export function isFullscreenForeground(info: ForegroundInfo | null, ownPid: number): boolean {
  if (!info || info.pid === 0 || info.pid === ownPid) return false;
  if (SHELL_CLASSES.has(info.windowClass)) return false;
  const q = info.notificationState;
  if (q === QUNS.d3dFullScreen || q === QUNS.presentation) return true;
  if (!coversMonitor(info)) return false;
  return !info.hasCaption || q === QUNS.busy;
}

export interface ForegroundState {
  fullscreen: boolean;
  monitor: { left: number; top: number; right: number; bottom: number } | null;
  window: { left: number; top: number; right: number; bottom: number } | null;
}

export function stateFromProbe(info: ForegroundInfo | null, ownPid: number): ForegroundState {
  const fullscreen = isFullscreenForeground(info, ownPid);
  const usable =
    info && info.pid !== 0 && info.pid !== ownPid && !SHELL_CLASSES.has(info.windowClass);
  return {
    fullscreen,
    monitor: fullscreen && info ? info.monitor : null,
    window: usable && info ? info.window : null,
  };
}

export interface HelperProcess {
  stdout: Readable;
  stderr: Readable;
  kill(): unknown;
  on(event: 'exit', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export interface WatcherDeps {
  platform?: NodeJS.Platform;
  ownPid?: number;
  spawn?: (script: string) => HelperProcess;
  onChange: (state: ForegroundState) => void;
}

const MAX_RESTARTS = 3;

/** Starts and stops the helper; reports a state whenever the foreground changes */
export class ForegroundWatcher {
  private child: HelperProcess | null = null;
  private restarts = 0;
  private buffer = '';
  private disposed = false;
  private last: ForegroundState = { fullscreen: false, monitor: null, window: null };

  constructor(private readonly deps: WatcherDeps) {}

  get supported(): boolean {
    return (this.deps.platform ?? process.platform) === 'win32';
  }

  get running(): boolean {
    return this.child !== null;
  }

  start(): void {
    if (!this.supported || this.child || this.disposed) return;
    const spawnFn =
      this.deps.spawn ??
      ((script: string) =>
        nodeSpawn(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-EncodedCommand',
            Buffer.from(script, 'utf16le').toString('base64'),
          ],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
        ) as HelperProcess);
    try {
      const child = spawnFn(PROBE_SCRIPT);
      this.child = child;
      this.buffer = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => this.onData(chunk));
      child.stderr.on('data', (chunk: Buffer | string) => {
        // PowerShell reports its progress stream as CLIXML on stderr; only real errors are worth a
        // log line.
        const text = String(chunk).trim();
        if (text && !text.startsWith('#< CLIXML')) logError(`fullscreen helper: ${text}`);
      });
      child.on('exit', () => {
        if (this.child !== child) return;
        this.child = null;
        if (!this.disposed && this.restarts < MAX_RESTARTS && this.wanted) {
          this.restarts++;
          setTimeout(() => {
            if (this.wanted) this.start(); // not if the overlay was hidden meanwhile
          }, 2000);
        }
      });
      child.on('error', (e: Error) => logError('fullscreen helper failed to start:', e));
      log('fullscreen watcher started');
    } catch (error) {
      logError('fullscreen watcher could not start:', error);
      this.child = null;
    }
    this.wanted = true;
  }

  private wanted = false;

  stop(): void {
    this.wanted = false;
    const child = this.child;
    this.child = null;
    this.restarts = 0;
    try {
      child?.kill();
    } catch {
      // already gone
    }
    if (this.last.fullscreen || this.last.window) {
      this.last = { fullscreen: false, monitor: null, window: null };
      this.deps.onChange(this.last);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let i: number;
    while ((i = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, i);
      this.buffer = this.buffer.slice(i + 1);
      const info = parseProbe(line);
      if (!info) continue;
      const next = stateFromProbe(info, this.deps.ownPid ?? process.pid);
      if (JSON.stringify(next) === JSON.stringify(this.last)) continue;
      this.last = next;
      this.deps.onChange(next);
    }
  }
}
