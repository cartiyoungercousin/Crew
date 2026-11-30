// The copy made before the database is updated

import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openStorage } from '.';
import { backupBeforeMigration, backupPath } from './backup';
import { openBetterSqlite } from './betterSqliteDriver';
import { latestVersion, migrations, runMigrations } from './migrations';
import type { Db } from './types';

let dir: string;
let file: string;
const open: Db[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'crew-backup-'));
  file = join(dir, 'crew.db');
});
afterEach(() => {
  for (const db of open.splice(0)) db.close();
  rmSync(dir, { recursive: true, force: true });
});

const connect = (path: string): Db => {
  const db = openBetterSqlite(path);
  open.push(db);
  return db;
};
const OLD = latestVersion() - 1;

// A database one update behind, with a row in it, its connection still open (the row is only in the
// -wal file).
function oldDatabase(): Db {
  const db = connect(file);
  runMigrations(db, migrations.slice(0, -1));
  db.exec('PRAGMA wal_autocheckpoint = 0');
  db.run("INSERT INTO settings (key, value) VALUES ('mine', 'kept')");
  return db;
}
const mine = (db: Db) => db.all<{ value: string }>("SELECT value FROM settings WHERE key = 'mine'");
const backups = () =>
  readdirSync(dir)
    .filter((n) => n.includes('.bak'))
    .sort();

describe('a copy before an update', () => {
  it('holds the database as it was, with the rows still in the write-ahead log, as one file', () => {
    oldDatabase();
    const { db, schemaVersion } = openStorage(file);
    open.push(db);
    expect(schemaVersion).toBe(latestVersion());

    expect(backups()).toEqual([`crew.db.v${OLD}.bak`]);
    const copy = connect(backupPath(file, OLD));
    expect(copy.getUserVersion()).toBe(OLD);
    expect(mine(copy)).toEqual([{ value: 'kept' }]);
  });

  it('is not made for a new database, or for one that needs no update', () => {
    openStorage(file).db.close();
    openStorage(file).db.close();
    expect(backups()).toEqual([]);
  });

  it('is not made for a database of a newer Crew, which is left alone', () => {
    const db = connect(file);
    runMigrations(db);
    db.setUserVersion(latestVersion() + 1);
    expect(() => openStorage(file)).toThrow(/newer than this app/);
    expect(backups()).toEqual([]);
  });

  it('keeps the last two: the one just made and the newest of the others', () => {
    const db = oldDatabase();
    for (const version of [20, 21, 22]) backupBeforeMigration(db, file, version);
    expect(backups()).toEqual(['crew.db.v21.bak', 'crew.db.v22.bak']);
    // an old database put back by hand and updated again keeps its own copy
    backupBeforeMigration(db, file, 3);
    expect(backups()).toEqual(['crew.db.v22.bak', 'crew.db.v3.bak']);
    // other files beside the database are not touched
    writeFileSync(join(dir, 'crew.db.vold.bak'), 'x');
    backupBeforeMigration(db, file, 23);
    expect(backups()).toEqual(['crew.db.v22.bak', 'crew.db.v23.bak', 'crew.db.vold.bak']);
  });

  it('that cannot be made stops the update: nothing is changed', () => {
    oldDatabase();
    mkdirSync(join(backupPath(file, OLD), 'in-the-way'), { recursive: true });
    expect(() => openStorage(file)).toThrow(/safety copy/);
    const again = connect(file);
    expect(again.getUserVersion()).toBe(OLD);
    expect(mine(again)).toEqual([{ value: 'kept' }]);
    expect(existsSync(`${backupPath(file, OLD)}.part`)).toBe(false);
  });
});
