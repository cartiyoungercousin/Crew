// The Electron side of the history export

import { BrowserWindow, clipboard, dialog, ipcMain } from 'electron';
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EXPORT_FORMATS,
  HISTORY_EXPORT_IPC,
  type ExportCopyResult,
  type ExportReadResult,
  type ExportSaveResult,
} from '@shared/historyExport/ipc';
import type { WrappedDevEnv } from '../wrapped/wrappedDev';
import {
  copyExportText,
  readExportTurns,
  saveExportFile,
  type ExportRuns,
} from './historyExportFiles';

export interface HistoryExportIpcDeps {
  getRuns(): ExportRuns | null;
  // DEV ONLY (CREW_WRAPPED_DEV=1 in an unpackaged run): answer the dialog and the clipboard from
  // the environment
  dev: WrappedDevEnv | null;
}

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

export function registerHistoryExportIpc(deps: HistoryExportIpcDeps): void {
  ipcMain.handle(HISTORY_EXPORT_IPC.read, (_event, raw: unknown): ExportReadResult =>
    readExportTurns(deps.getRuns(), raw),
  );

  ipcMain.handle(HISTORY_EXPORT_IPC.save, (event, raw: unknown): Promise<ExportSaveResult> =>
    saveExportFile(
      {
        choosePath: async (suggestedName, format) => {
          const override = deps.dev?.savePath();
          if (override !== undefined) {
            if (override === null) return null;
            return isDirectory(override) ? join(override, suggestedName) : override;
          }
          const win = BrowserWindow.fromWebContents(event.sender);
          const info = EXPORT_FORMATS.find((f) => f.id === format);
          const options: Electron.SaveDialogOptions = {
            title: 'Save the export',
            defaultPath: suggestedName,
            filters: [{ name: info?.filter ?? 'File', extensions: [info?.ext ?? '*'] }],
          };
          const result = win
            ? await dialog.showSaveDialog(win, options)
            : await dialog.showSaveDialog(options);
          return result.canceled ? null : (result.filePath ?? null);
        },
        write: (path, data) => writeFileSync(path, data),
      },
      raw,
    ),
  );

  ipcMain.handle(HISTORY_EXPORT_IPC.copyText, (_event, raw: unknown): Promise<ExportCopyResult> =>
    copyExportText(
      {
        writeText: (text) => {
          const copyPath = deps.dev?.copyPath();
          // development only: a throwaway profile leaves the user's clipboard alone and writes the
          // text to a file
          if (copyPath !== undefined) writeFileSync(copyPath, text, 'utf8');
          else clipboard.writeText(text);
        },
      },
      raw,
    ),
  );
}
