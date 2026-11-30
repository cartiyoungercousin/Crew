import { backupBeforeMigration } from './backup';
import { openBetterSqlite } from './betterSqliteDriver';
import { latestVersion, runMigrations } from './migrations';
import type { Db } from './types';

export type { Db } from './types';

export interface Storage {
  db: Db;
  schemaVersion: number;
}

// Open (creating if needed) the database file and apply any pending migrations, after copying what
// is there
export function openStorage(filename: string): Storage {
  const db = openBetterSqlite(filename);
  try {
    const current = db.getUserVersion();
    // 0 = a new database: there is nothing to keep
    if (filename !== ':memory:' && current > 0 && current < latestVersion()) {
      try {
        backupBeforeMigration(db, filename, current);
      } catch (cause) {
        throw new Error('Could not make a safety copy before updating the database.', { cause });
      }
    }
    return { db, schemaVersion: runMigrations(db) };
  } catch (error) {
    db.close();
    throw error;
  }
}
