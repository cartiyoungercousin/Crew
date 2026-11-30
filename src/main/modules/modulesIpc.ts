import { ipcMain } from 'electron';
import { MODULES_IPC, type ModulesTurnsAnswer } from '@shared/dashModules/ipc';
import type { Db } from '../storage/types';
import { ArchiveReader } from './ArchiveReader';

export interface ModulesIpcDeps {
  // The history database (null before it opens or when it failed to).
  getDb(): Db | null;
}

export function registerModulesIpc(deps: ModulesIpcDeps): void {
  let reader: { db: Db; reader: ArchiveReader } | null = null;
  ipcMain.handle(MODULES_IPC.turns, (_event, raw: unknown): ModulesTurnsAnswer | null => {
    const db = deps.getDb();
    if (!db) return null;
    if (!reader || reader.db !== db) reader = { db, reader: new ArchiveReader(db) };
    return reader.reader.turns(raw);
  });
}
