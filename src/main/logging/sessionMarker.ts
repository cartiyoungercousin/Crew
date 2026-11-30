import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const SESSION_MARKER_FILE = 'session-running.json';

export interface SessionMarker {
  pid: number;
  startedAt: string;
  version: string;
}

export interface StartResult {
  previousEndedUnexpectedly: boolean;
  previous: Partial<SessionMarker> | null;
}

export function sessionMarkerPath(userDataDir: string): string {
  return join(userDataDir, SESSION_MARKER_FILE);
}

function readMarker(path: string): Partial<SessionMarker> | null | 'missing' {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return 'missing';
  }
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Partial<SessionMarker>) : null;
  } catch {
    return null;
  }
}

export function markSessionStart(path: string, marker: SessionMarker): StartResult {
  const found = readMarker(path);
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(marker), 'utf8');
  } catch {
    // no marker is better than a crash at startup
  }
  return found === 'missing'
    ? { previousEndedUnexpectedly: false, previous: null }
    : { previousEndedUnexpectedly: true, previous: found };
}

// A clean quit: remove the marker.
export function markSessionEnd(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    // ignore
  }
}

export function describePreviousSession(previous: Partial<SessionMarker> | null): string {
  const parts: string[] = [];
  if (previous?.startedAt) parts.push(`started ${previous.startedAt}`);
  if (previous?.version) parts.push(`version ${previous.version}`);
  if (typeof previous?.pid === 'number') parts.push(`pid ${previous.pid}`);
  return (
    'previous session ended unexpectedly (crash, forced close or power loss)' +
    (parts.length ? `: ${parts.join(', ')}` : '')
  );
}
