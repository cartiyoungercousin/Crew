import {
  BrowserWindow,
  ClipboardItem,
  ShareMenu,
  app,
  clipboard,
  dialog,
  ipcMain,
  shell,
} from 'electron';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import {
  WRAPPED_IPC,
  parseWrappedRequest,
  type WrappedCopyResult,
  type WrappedDevSeedResult,
  type WrappedSaveResult,
  type WrappedShareNativeResult,
  type WrappedShareSiteResult,
} from '@shared/wrapped/ipc';
import type { WrappedBundle } from '@shared/wrapped/types';
import { saveDialogTitle } from '@shared/wrapped/image';
import type { WrappedService } from './WrappedService';
import { copyCardImage, saveCardImage } from './wrappedFiles';
import { shareFileFor, shareNatively, shareToSite } from './wrappedShare';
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

const SHARE_TEMP = 'share-tmp';
const SHARE_KEEP_MS = 10 * 60 * 1000;

function shareTempDir(): string {
  return join(app.getPath('userData'), SHARE_TEMP);
}

function purgeShareTemp(): void {
  try {
    rmSync(shareTempDir(), { recursive: true, force: true });
  } catch {
    // a file still in use goes with the folder on the next start
  }
}

async function writeClipboardImage(
  png: Uint8Array,
  devCopyPath: string | undefined,
): Promise<boolean> {
  if (devCopyPath !== undefined) {
    // development only: a throwaway profile leaves the user's clipboard alone and writes the
    // picture to a file
    writeFileSync(devCopyPath, png);
    return true;
  }
  await clipboard.write([
    new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) }),
  ]);
  return true;
}

export function registerWrappedIpc(deps: WrappedIpcDeps): void {
  purgeShareTemp();
  app.once('will-quit', purgeShareTemp);

  ipcMain.handle(WRAPPED_IPC.get, (_event, raw: unknown): WrappedBundle | null => {
    const bundle = deps.getService()?.bundle(parseWrappedRequest(raw)) ?? null;
    const allTokens = deps.dev?.env.allTokens(); // development only: look at another card
    if (!bundle || !deps.dev) return bundle;
    const feats = deps.dev.env.allFeats()
      ? (Object.fromEntries(
          Object.keys(bundle.feats).map((k) => [k, 1e12]),
        ) as unknown as typeof bundle.feats)
      : bundle.feats;
    return { ...bundle, feats, allTokens: allTokens ?? bundle.allTokens };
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
            title: saveDialogTitle(suggestedName),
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
    copyCardImage({ writeImage: (png) => writeClipboardImage(png, deps.dev?.env.copyPath()) }, raw),
  );

  ipcMain.handle(WRAPPED_IPC.shareSite, (_event, raw: unknown): Promise<WrappedShareSiteResult> =>
    shareToSite(
      {
        writeImage: (png) => writeClipboardImage(png, deps.dev?.env.copyPath()),
        open: async (url) => {
          const sink = deps.dev?.env.linksPath();
          if (sink !== undefined) {
            // development only: the address goes to a file and no browser is started
            appendFileSync(sink, `${url}\n`);
            return;
          }
          await shell.openExternal(url);
        },
      },
      raw,
    ),
  );

  ipcMain.handle(WRAPPED_IPC.shareNative, (_event, raw: unknown): WrappedShareNativeResult =>
    shareNatively(
      {
        platform: process.platform,
        writeTemp: (fileName, png) => {
          // a folder of its own per share: two shares never overwrite or delete each other's
          // picture
          const { folder, path } = shareFileFor(shareTempDir(), fileName, randomUUID());
          mkdirSync(folder, { recursive: true });
          writeFileSync(path, png);
          return path;
        },
        popup: (path, done) => {
          new ShareMenu({ filePaths: [path] }).popup({ callback: done });
        },
        remove: (path) => {
          const timer = setTimeout(() => {
            try {
              rmSync(dirname(path), { recursive: true, force: true });
            } catch {
              // it goes with the folder on the next start
            }
          }, SHARE_KEEP_MS);
          timer.unref();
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
