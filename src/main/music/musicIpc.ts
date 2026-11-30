import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import { MUSIC_IPC, MUSIC_SCHEME, type MusicLibraryView } from '@shared/music/types';
import type { SettingsValues } from '@shared/settings';
import { createDevFolderPicker } from '../devFolderPicks';
import { log } from '../log';
import { MusicLibrary } from './musicLibrary';
import { checkMusicFolder } from './musicScan';
import { createMusicHandler } from './musicServer';
import { openSpotifyShortcut } from './spotifyOpen';

export const MUSIC_SCHEME_REGISTRATION: Electron.CustomScheme = {
  scheme: MUSIC_SCHEME,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    stream: true, // the music reads through Range requests
    corsEnabled: true,
  },
};

export interface MusicIpcDeps {
  settings: () => {
    getAll(): SettingsValues;
    set(key: unknown, value: unknown): unknown;
  };
}

function broadcast(view: MusicLibraryView): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(MUSIC_IPC.changed, view);
  }
}

export function registerMusicIpc(deps: MusicIpcDeps): MusicLibrary {
  const library = new MusicLibrary(() => deps.settings().getAll()['music.folder']);
  const devFolders = createDevFolderPicker(process.env, app.isPackaged);

  protocol.handle(
    MUSIC_SCHEME,
    createMusicHandler((id) => library.lookup(id)),
  );
  log(`${MUSIC_SCHEME}:// serves the songs of the owner's music folder, read only`);

  ipcMain.handle(MUSIC_IPC.library, (): Promise<MusicLibraryView> => library.view());

  ipcMain.handle(MUSIC_IPC.rescan, async (): Promise<MusicLibraryView> => {
    const view = (await library.rescan()).view;
    broadcast(view);
    return view;
  });

  ipcMain.handle(MUSIC_IPC.pickFolder, async (event): Promise<MusicLibraryView | null> => {
    let chosen: string | undefined;
    const dev = devFolders.next();
    if (dev !== undefined) {
      chosen = dev ?? undefined;
    } else {
      const win = BrowserWindow.fromWebContents(event.sender);
      const current = deps.settings().getAll()['music.folder'];
      const options: Electron.OpenDialogOptions = {
        title: 'Choose your music folder',
        properties: ['openDirectory'],
        defaultPath: current !== '' ? current : app.getPath('music'),
      };
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options);
      chosen = result.canceled ? undefined : result.filePaths[0];
    }
    if (!chosen) return null;
    const checked = await checkMusicFolder(chosen, [app.getPath('userData')]);
    if (!checked.ok) {
      log(`music folder refused: ${checked.error}`);
      return { ...(await library.view()), error: checked.error };
    }
    deps.settings().set('music.folder', checked.folder);
    const view = (await library.rescan()).view;
    broadcast(view);
    return view;
  });

  ipcMain.handle(MUSIC_IPC.clearFolder, (): MusicLibraryView => {
    deps.settings().set('music.folder', '');
    const view = library.clear();
    broadcast(view);
    return view;
  });

  ipcMain.handle(MUSIC_IPC.openSpotify, (_event, raw: unknown) =>
    openSpotifyShortcut(raw, {
      openExternal: (uri) => shell.openExternal(uri),
      devSink: process.env['CREW_DEV_SPOTIFY_LINKS'],
      isPackaged: app.isPackaged,
      log,
    }),
  );

  return library;
}
