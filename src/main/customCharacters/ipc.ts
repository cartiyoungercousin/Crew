// The Electron side of custom characters

import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { IPC } from '@shared/ipc';
import type { SettingsValues } from '@shared/settings';
import { CUSTOM_LIMITS, IMPORT_EXTENSIONS } from '@shared/customCharacter/limits';
import { MODEL_ERRORS } from '@shared/customCharacter/modelError';
import type {
  CustomEditResult,
  ImportResult,
  PickedModelFile,
  RemoveCustomResult,
} from '@shared/customCharacter/types';
import { log } from '../log';
import {
  importCharacter,
  isCharacterId,
  removeCustomFolder,
  replaceCharacterModel,
  updateCustomCharacter,
} from './importer';
import { basename } from 'node:path';

export interface CustomCharacterDeps {
  /** <userData>/characters */
  root: () => string;
  agents: () => {
    list(): { config: { id: string; characterId?: string | null } }[];
    setCharacter(agentId: string, characterId: unknown): unknown;
  } | null;
  settings: () => {
    getAll(): SettingsValues;
    set(key: unknown, value: unknown): unknown;
  };
}

/** Tell every window the user's characters changed (the roster rescans) */
export function broadcastCharactersChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.charactersChanged);
  }
}

export function forgetCharacter(
  deps: CustomCharacterDeps,
  id: string,
): { agentsReset: number; avatarReset: boolean } {
  let agentsReset = 0;
  for (const agent of deps.agents()?.list() ?? []) {
    if (agent.config.characterId === id) {
      deps.agents()?.setCharacter(agent.config.id, null); // the office draws a new roster character for it
      agentsReset++;
    }
  }
  const settings = deps.settings();
  const all = settings.getAll();
  let avatarReset = false;
  if (all['owner.avatar'] === id) {
    settings.set('owner.avatar', '');
    avatarReset = true;
  }
  for (const key of [
    'characters.accepted',
    'characters.excluded',
    'characters.included',
    'characters.favorites',
  ] as const) {
    const list = all[key];
    if (list.includes(id))
      settings.set(
        key,
        list.filter((x) => x !== id),
      );
  }
  return { agentsReset, avatarReset };
}

export function registerCustomCharacterIpc(deps: CustomCharacterDeps): void {
  ipcMain.handle(IPC.pickCharacterFile, async (event): Promise<PickedModelFile | null> => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: 'Add a character',
      properties: ['openFile'],
      filters: [
        { name: 'Characters (.vrm, .glb, .gltf)', extensions: [...IMPORT_EXTENSIONS] },
        { name: 'All files', extensions: ['*'] },
      ],
    };
    const result =
      parent && !parent.isDestroyed()
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    return { path, name: basename(path) };
  });

  ipcMain.handle(IPC.importCharacter, async (_event, path: unknown): Promise<ImportResult> => {
    if (typeof path !== 'string')
      return { ok: false, code: 'bad-request', error: MODEL_ERRORS.badRequest };
    const result = await importCharacter(deps.root(), path);
    if (result.ok) {
      const settings = deps.settings();
      const accepted = settings.getAll()['characters.accepted'];
      if (!accepted.includes(result.id))
        settings.set('characters.accepted', [...accepted, result.id]);
      log(
        `custom character imported: ${result.id} (${result.report.kind}, ${result.report.triangles} triangles)`,
      );
      broadcastCharactersChanged();
    }
    return result;
  });

  ipcMain.handle(
    IPC.updateCustomCharacter,
    async (_event, id: unknown, patch: unknown): Promise<CustomEditResult> => {
      const result = await updateCustomCharacter(deps.root(), id, patch);
      if (result.ok) broadcastCharactersChanged();
      return result;
    },
  );

  ipcMain.handle(
    IPC.replaceCharacterModel,
    async (_event, id: unknown, bytes: unknown): Promise<CustomEditResult> => {
      // The renderer shrank the textures; accept the new bytes only as a Uint8Array (structured
      // clone keeps the type).
      const result = await replaceCharacterModel(deps.root(), id, bytes);
      if (result.ok) broadcastCharactersChanged();
      return result;
    },
  );

  ipcMain.handle(
    IPC.removeCustomCharacter,
    async (_event, id: unknown): Promise<RemoveCustomResult> => {
      if (!isCharacterId(id)) return { ok: false, error: MODEL_ERRORS.notFound };
      const removed = await removeCustomFolder(deps.root(), id);
      if (!removed.ok) return removed;
      const reset = forgetCharacter(deps, id);
      log(`custom character removed: ${id}`);
      broadcastCharactersChanged();
      return { ok: true, ...reset };
    },
  );

  ipcMain.handle(IPC.revealCharactersFolder, async (): Promise<void> => {
    const root = deps.root();
    const { mkdir } = await import('node:fs/promises');
    await mkdir(root, { recursive: true });
    await shell.openPath(root);
  });
}

export { CUSTOM_LIMITS };
