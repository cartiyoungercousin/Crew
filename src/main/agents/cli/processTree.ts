// Stopping an agent's process and everything it started

import type { ChildProcess } from 'node:child_process';
import { runFile } from './runFile';

const KILL_GRACE_MS = 3000;

const processGroups = new WeakSet<ChildProcess>();

// Note that `child` leads its own process group (spawned with detached: true, macOS / Linux only).
export function markProcessGroup(child: ChildProcess): void {
  if (process.platform !== 'win32' && child.pid !== undefined) processGroups.add(child);
}

export function killProcessTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) return;
  const group = processGroups.has(child);
  // A lone process that already exited has nothing left to stop; a group may (a dev server the CLI
  // started)
  if (child.exitCode !== null && !group) return;
  if (process.platform === 'win32') {
    // /T = the whole tree, /F = force. Without this, tools the CLI started would live on.
    void runFile('taskkill', ['/PID', String(pid), '/T', '/F'], { timeoutMs: 10_000 });
    return;
  }
  const signal = (sig: NodeJS.Signals): void => {
    try {
      // a negative pid signals the whole group the CLI leads
      if (group) process.kill(-pid, sig);
      else child.kill(sig);
    } catch {
      // already gone
    }
  };
  signal('SIGTERM');
  const timer = setTimeout(() => {
    // the group gets the hard stop even when the CLI itself has exited: tools it started can
    // outlive it
    if (group || (child.exitCode === null && child.signalCode === null)) signal('SIGKILL');
  }, KILL_GRACE_MS);
  timer.unref();
}
