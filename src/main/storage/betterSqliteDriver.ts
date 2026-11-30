import Database from 'better-sqlite3';
import type { Db, SqlParams } from './types';

export function openBetterSqlite(filename: string): Db {
  const db = new Database(filename);
  try {
    db.pragma('journal_mode = WAL'); // better concurrency + crash safety (ignored for :memory:)
    db.pragma('foreign_keys = ON'); // SQLite does not enforce foreign keys unless asked
  } catch (error) {
    // Not a database (or a read-only / locked one): the first pragma is where that shows
    db.close();
    throw error;
  }

  return {
    driver: 'better-sqlite3',
    exec: (sql) => void db.exec(sql),
    run: (sql, params: SqlParams = []) => void db.prepare(sql).run(...params),
    all: <T>(sql: string, params: SqlParams = []) => db.prepare(sql).all(...params) as T[],
    getUserVersion: () => db.pragma('user_version', { simple: true }) as number,
    // PRAGMA user_version can't take bound parameters, so the number is validated first.
    setUserVersion(version) {
      if (!Number.isInteger(version) || version < 0) throw new Error(`Bad version: ${version}`);
      db.pragma(`user_version = ${version}`);
    },
    transaction: <T>(fn: () => T) => db.transaction(fn)(),
    close: () => void db.close(),
  };
}
