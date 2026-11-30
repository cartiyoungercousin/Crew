// A copy of the database made before an update changes its schema, beside the database itself.

import { readdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Db } from './types';

export const KEEP_BACKUPS = 2;

/** `crew.db.v23.bak`: the database as it was at schema 23 */
export const backupPath = (file: string, version: number): string => `${file}.v${version}.bak`;

const versionOf = (name: string, database: string): number | null => {
  if (!name.startsWith(`${database}.v`) || !name.endsWith('.bak')) return null;
  const digits = name.slice(database.length + 2, -'.bak'.length);
  return /^\d+$/.test(digits) ? Number(digits) : null;
};

export function backupBeforeMigration(db: Db, file: string, version: number): void {
  const target = backupPath(file, version);
  const part = `${target}.part`;
  rmSync(part, { force: true });
  try {
    db.run('VACUUM INTO ?', [part]);
    renameSync(part, target); // a whole copy takes the name, or none does
  } catch (error) {
    rmSync(part, { force: true });
    throw error;
  }
  const database = basename(file);
  const older = readdirSync(dirname(file))
    .map((name) => ({ name, version: versionOf(name, database) }))
    .filter((b) => b.version !== null && b.version !== version)
    .sort((a, b) => (b.version as number) - (a.version as number))
    .slice(KEEP_BACKUPS - 1); // the one just made, and the newest of the others
  for (const b of older) rmSync(join(dirname(file), b.name), { force: true });
}
