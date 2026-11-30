import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openBetterSqlite } from './betterSqliteDriver';
import { runMigrations } from './migrations';
import {
  addAlwaysAllow,
  isAlwaysAllowed,
  listAlwaysAllow,
  normalizeWorkspace,
  revokeAlwaysAllow,
} from './toolPermissions';
import type { Db } from './types';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

const WS = 'C:\\Users\\me\\Crew Workspaces\\scout';

describe('always-allow rules', () => {
  it('start empty', () => {
    expect(listAlwaysAllow(db, WS)).toEqual([]);
    expect(isAlwaysAllowed(db, WS, 'Edit')).toBe(false);
  });

  it('add, list (oldest first), check and revoke', () => {
    addAlwaysAllow(db, WS, 'Write', 1);
    addAlwaysAllow(db, WS, 'WebFetch(example.com)', 2);
    expect(listAlwaysAllow(db, WS)).toEqual(['Write', 'WebFetch(example.com)']);
    expect(isAlwaysAllowed(db, WS, 'Write')).toBe(true);
    expect(isAlwaysAllowed(db, WS, 'WebFetch(example.org)')).toBe(false);
    expect(isAlwaysAllowed(db, WS, 'Edit')).toBe(false);

    expect(revokeAlwaysAllow(db, WS, 'Write')).toBe(true);
    expect(revokeAlwaysAllow(db, WS, 'Write')).toBe(false);
    expect(listAlwaysAllow(db, WS)).toEqual(['WebFetch(example.com)']);
  });

  it('adding the same rule twice stores it once', () => {
    addAlwaysAllow(db, WS, 'Edit');
    addAlwaysAllow(db, WS, 'Edit');
    expect(listAlwaysAllow(db, WS)).toEqual(['Edit']);
  });

  it('rules belong to one workspace', () => {
    addAlwaysAllow(db, WS, 'Edit');
    expect(isAlwaysAllowed(db, 'C:\\Users\\me\\Crew Workspaces\\other', 'Edit')).toBe(false);
    expect(isAlwaysAllowed(db, WS + '-evil', 'Edit')).toBe(false);
    expect(listAlwaysAllow(db, '/elsewhere')).toEqual([]);
    revokeAlwaysAllow(db, '/elsewhere', 'Edit');
    expect(isAlwaysAllowed(db, WS, 'Edit')).toBe(true);
  });

  it('spells the workspace one way (slashes, trailing slash, drive-letter case on Windows)', () => {
    addAlwaysAllow(db, WS, 'Edit');
    expect(isAlwaysAllowed(db, 'c:/users/ME/crew workspaces/Scout/', 'Edit')).toBe(true);
    expect(normalizeWorkspace('C:\\A\\B\\')).toBe('c:/a/b');
    expect(normalizeWorkspace('/home/Me/ws/')).toBe('/home/Me/ws'); // POSIX stays case-sensitive
    addAlwaysAllow(db, '/home/Me/ws', 'Edit');
    expect(isAlwaysAllowed(db, '/home/me/ws', 'Edit')).toBe(false);
  });

  it('keys are matched exactly (no wildcards)', () => {
    addAlwaysAllow(db, WS, 'Bash');
    for (const key of ['bash', 'Bash%', 'Bas', 'Bash ', '%']) {
      expect(isAlwaysAllowed(db, WS, key)).toBe(false);
    }
  });
});
