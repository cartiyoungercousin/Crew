import { BrowserWindow, ClipboardItem, clipboard, dialog, ipcMain } from 'electron';
import { writeFileSync } from 'node:fs';
import {
  WRAPPED_IPC,
  parseWrappedRequest,
  type WrappedCopyResult,
  type WrappedDevSeedResult,
  type WrappedSaveResult,
} from '@shared/wrapped/ipc';
import type { WrappedBundle } from '@shared/wrapped/types';
import type { WrappedService } from './WrappedService';
import { copyCardImage, saveCardImage } from './wrappedFiles';
import type { WrappedDevEnv } from './wrappedDev';
import { DEV_HISTORY_KINDS, type DevAgent, type DevHistoryKind } from './devHistory';

export interface WrappedIpcDeps {
  getService(): WrappedService | null;
  dev: {
    env: WrappedDevEnv;
    agents(): DevAgent[];
    seed(kind: DevHistoryKind, agents: DevAgent[]): number;
  } | null;
}

export function registerWrappedIpc(deps: WrappedIpcDeps): void {
  ipcMain.handle(WRAPPED_IPC.get, (_event, raw: unknown): WrappedBundle | null => {
    return deps.getService()?.bundle(parseWrappedRequest(raw)) ?? null;
  });

  ipcMain.handle(WRAPPED_IPC.saveImage, (event, raw: unknown): Promise<WrappedSaveResult> =>
    saveCardImage(
      {
        choosePath: async (suggestedName) => {
          // development only: answer the native dialog from the environment (a script cannot click
          // it)
          const override = deps.dev?.env.savePath();
          if (override !== undefined) return override;
          const win = BrowserWindow.fromWebContents(event.sender);
          const options: Electron.SaveDialogOptions = {
            title: 'Save your Crew Wrapped card',
            defaultPath: suggestedName,
            filters: [{ name: 'PNG image', extensions: ['png'] }],
          };
          const result = win
            ? await dialog.showSaveDialog(win, options)
            : await dialog.showSaveDialog(options);
          return result.canceled ? null : (result.filePath ?? null);
        },
        write: (path, bytes) => writeFileSync(path, bytes),
      },
      raw,
    ),
  );

  ipcMain.handle(WRAPPED_IPC.copyImage, (_event, raw: unknown): Promise<WrappedCopyResult> =>
    copyCardImage(
      {
        writeImage: async (png) => {
          const copyPath = deps.dev?.env.copyPath();
          if (copyPath !== undefined) {
            // development only: a throwaway profile leaves the user's clipboard alone and writes
            // the picture to a file
            writeFileSync(copyPath, png);
            return true;
          }
          // Electron 45's clipboard is the W3C one: one item carrying the picture as image/png
          await clipboard.write([
            new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) }),
          ]);
          return true;
        },
      },
      raw,
    ),
  );

  if (deps.dev) {
    const dev = deps.dev;
    ipcMain.handle(WRAPPED_IPC.devSeed, (_event, kind: unknown): WrappedDevSeedResult => {
      const chosen = DEV_HISTORY_KINDS.find((k) => k === kind);
      if (!chosen) return { ok: false, turns: 0, agents: 0 };
      const agents = dev.agents();
      return { ok: true, turns: dev.seed(chosen, agents), agents: agents.length };
    });
  }
}
