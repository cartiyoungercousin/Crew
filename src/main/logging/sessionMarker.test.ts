import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  describePreviousSession,
  markSessionEnd,
  markSessionStart,
  sessionMarkerPath,
} from './sessionMarker';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'crew-marker-test-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const marker = { pid: 4242, startedAt: '2026-11-18T10:00:00.000Z', version: '0.1.0' };

describe('session marker', () => {
  it('a first run, or a run after a clean quit, finds nothing', () => {
    const path = sessionMarkerPath(dir);
    expect(markSessionStart(path, marker)).toEqual({
      previousEndedUnexpectedly: false,
      previous: null,
    });
    expect(existsSync(path)).toBe(true);
    markSessionEnd(path);
    expect(existsSync(path)).toBe(false);
    expect(markSessionStart(path, marker).previousEndedUnexpectedly).toBe(false);
  });

  it('a leftover marker (no clean quit) is reported, with what it said', () => {
    const path = sessionMarkerPath(dir);
    markSessionStart(path, marker);
    const second = markSessionStart(path, { ...marker, pid: 4343 });
    expect(second.previousEndedUnexpectedly).toBe(true);
    expect(second.previous).toEqual(marker);
  });

  it('a corrupt marker still counts as an unclean end', () => {
    const path = sessionMarkerPath(dir);
    writeFileSync(path, '{"pid": 12');
    const result = markSessionStart(path, marker);
    expect(result.previousEndedUnexpectedly).toBe(true);
    expect(result.previous).toBeNull();
  });

  it('ending twice, or without a marker, is fine', () => {
    const path = sessionMarkerPath(dir);
    expect(() => {
      markSessionEnd(path);
      markSessionEnd(path);
    }).not.toThrow();
  });

  it('describes the earlier run for the log', () => {
    expect(describePreviousSession(marker)).toBe(
      'previous session ended unexpectedly (crash, forced close or power loss): ' +
        'started 2026-11-18T10:00:00.000Z, version 0.1.0, pid 4242',
    );
    expect(describePreviousSession(null)).toBe(
      'previous session ended unexpectedly (crash, forced close or power loss)',
    );
  });
});
