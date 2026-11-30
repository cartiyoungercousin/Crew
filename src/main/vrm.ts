// The Electron-facing half of VRM loading: the open-file dialog. File reading is in vrmFile.ts.

import { BrowserWindow, dialog } from 'electron';
import type { VrmFile } from '@shared/ipc';
import { readVrmFile } from './vrmFile';

export async function pickVrm(parent: BrowserWindow | null): Promise<VrmFile | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose a VRM character',
    properties: ['openFile'],
    filters: [{ name: 'VRM character', extensions: ['vrm'] }],
  };
  const result =
    parent && !parent.isDestroyed()
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
  const path = result.filePaths[0];
  if (result.canceled || !path) return null;
  return readVrmFile(path); // throws a readable error if too large; the renderer shows it
}
