import { openBetterSqlite } from './betterSqliteDriver';
import { runMigrations } from './migrations';
import type { Db } from './types';

export type { Db } from './types';

export interface Storage {
  db: Db;
  schemaVersion: number;
}

export function openStorage(filename: string): Storage {
  const db = openBetterSqlite(filename);
  try {
    return { db, schemaVersion: runMigrations(db) };
  } catch (error) {
    db.close();
    throw error;
  }
}
