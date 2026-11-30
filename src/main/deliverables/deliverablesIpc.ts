// The Electron side of the Deliverables space

import { BrowserWindow, clipboard, dialog, ipcMain, nativeImage, shell } from 'electron';
import {
  DELIVERABLES_IPC,
  isDeliverableId,
  parseFlag,
  parseMarkFile,
  parseSaveReply,
} from '@shared/deliverables/ipc';
import { FILE_TYPES } from '@shared/deliverables/kinds';
import {
  EMPTY_LIST,
  type DeliverableItem,
  type DeliverableList,
  type DeliverableResult,
  type DeliverableView,
} from '@shared/deliverables/types';
import type { MarkCandidate } from '@shared/deliverables/ipc';
import type { DeliverableService } from './DeliverableService';

export interface DeliverablesIpcDeps {
  getService(): DeliverableService | null;
  // The folder of a room, where the file picker opens (null = wherever it last was).
  roomFolder(roomId: string): string | null;
}

const UNAVAILABLE: DeliverableResult = { ok: false, error: 'Deliverables are unavailable.' };
const BAD: DeliverableResult = { ok: false, error: 'Bad request.' };

const thumbs = new Map<string, string | null>();
const MAX_THUMBS = 160;
const THUMB_SIZE = { width: 480, height: 340 };

async function thumbnailOf(file: string, key: string): Promise<string | null> {
  if (thumbs.has(key)) return thumbs.get(key) ?? null;
  let url: string | null;
  try {
    // Windows and macOS only: the shell's thumbnail handler for the type.
    const image = await nativeImage.createThumbnailFromPath(file, THUMB_SIZE);
    url = image.isEmpty() ? null : image.toDataURL();
  } catch {
    url = null;
  }
  thumbs.set(key, url);
  if (thumbs.size > MAX_THUMBS) {
    const oldest = thumbs.keys().next().value;
    if (oldest !== undefined) thumbs.delete(oldest);
  }
  return url;
}

const PICK_EXTENSIONS = Object.keys(FILE_TYPES);

export function registerDeliverablesIpc(deps: DeliverablesIpcDeps): void {
  ipcMain.handle(
    DELIVERABLES_IPC.list,
    (): DeliverableList => deps.getService()?.list() ?? EMPTY_LIST,
  );

  ipcMain.handle(DELIVERABLES_IPC.view, (_event, id: unknown): DeliverableView => {
    const service = deps.getService();
    if (!service || !isDeliverableId(id)) return { ok: false, code: 'unknown' };
    return service.view(id);
  });

  ipcMain.handle(
    DELIVERABLES_IPC.thumbnail,
    async (_event, id: unknown): Promise<string | null> => {
      const service = deps.getService();
      if (!service || !isDeliverableId(id)) return null;
      const found = service.servable(id);
      if (!found.ok) return null;
      const viewer = found.type.viewer;
      if (viewer !== 'pdf' && viewer !== 'external') return null;
      return thumbnailOf(found.file, `${id}:${Math.floor(found.mtimeMs)}`);
    },
  );

  ipcMain.handle(DELIVERABLES_IPC.open, async (_event, id: unknown): Promise<DeliverableResult> => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    if (!isDeliverableId(id)) return BAD;
    const found = service.servable(id);
    if (!found.ok) {
      return {
        ok: false,
        error:
          found.code === 'missing'
            ? 'That file is not there any more.'
            : 'Crew will not open that file.',
      };
    }
    // only the viewable types are ever handed to the system (never a program or a script)
    const failure = await shell.openPath(found.file);
    return failure === '' ? { ok: true } : { ok: false, error: failure };
  });

  ipcMain.handle(DELIVERABLES_IPC.reveal, (_event, id: unknown): DeliverableResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    if (!isDeliverableId(id)) return BAD;
    const found = service.servable(id);
    if (!found.ok) {
      return {
        ok: false,
        error:
          found.code === 'missing'
            ? 'That file is not there any more.'
            : 'Crew will not show that file.',
      };
    }
    shell.showItemInFolder(found.file);
    return { ok: true };
  });

  ipcMain.handle(DELIVERABLES_IPC.copyPath, (_event, id: unknown): DeliverableResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    if (!isDeliverableId(id)) return BAD;
    const row = service.row(id);
    if (!row) return { ok: false, error: 'That item is gone.' };
    clipboard.writeText(row.path);
    return { ok: true };
  });

  ipcMain.handle(DELIVERABLES_IPC.copyText, (_event, id: unknown): DeliverableResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    if (!isDeliverableId(id)) return BAD;
    const text = service.textOf(id);
    if (text === null) return { ok: false, error: 'There is no text to copy.' };
    clipboard.writeText(text);
    return { ok: true };
  });

  ipcMain.handle(DELIVERABLES_IPC.setPinned, (_event, raw: unknown): DeliverableResult => {
    const service = deps.getService();
    const flag = parseFlag(raw, 'pinned');
    if (!service) return UNAVAILABLE;
    return flag ? service.setPinned(flag.id, flag.value) : BAD;
  });

  ipcMain.handle(DELIVERABLES_IPC.setViewed, (_event, raw: unknown): DeliverableResult => {
    const service = deps.getService();
    const flag = parseFlag(raw, 'viewed');
    if (!service) return UNAVAILABLE;
    return flag ? service.setViewed(flag.id, flag.value) : BAD;
  });

  ipcMain.handle(DELIVERABLES_IPC.setHidden, (_event, raw: unknown): DeliverableResult => {
    const service = deps.getService();
    const flag = parseFlag(raw, 'hidden');
    if (!service) return UNAVAILABLE;
    return flag ? service.setHidden(flag.id, flag.value) : BAD;
  });

  ipcMain.handle(DELIVERABLES_IPC.markFile, (_event, raw: unknown): DeliverableResult => {
    const service = deps.getService();
    const input = parseMarkFile(raw);
    if (!service) return UNAVAILABLE;
    return input ? service.markFile(input) : BAD;
  });

  ipcMain.handle(
    DELIVERABLES_IPC.pickFile,
    async (event, raw: unknown): Promise<DeliverableResult> => {
      const service = deps.getService();
      if (!service) return UNAVAILABLE;
      const roomId =
        typeof raw === 'object' &&
        raw !== null &&
        typeof (raw as { roomId?: unknown }).roomId === 'string'
          ? (raw as { roomId: string }).roomId
          : null;
      const folder = roomId ? deps.roomFolder(roomId) : null;
      const win = BrowserWindow.fromWebContents(event.sender);
      const options: Electron.OpenDialogOptions = {
        title: 'Add a file to Deliverables',
        properties: ['openFile'],
        filters: [{ name: 'Documents, pictures, video and audio', extensions: PICK_EXTENSIONS }],
        ...(folder ? { defaultPath: folder } : {}),
      };
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options);
      const file = result.canceled ? undefined : result.filePaths[0];
      if (!file) return { ok: true };
      return service.markFile({ path: file });
    },
  );

  ipcMain.handle(DELIVERABLES_IPC.saveReply, (_event, raw: unknown): DeliverableResult => {
    const service = deps.getService();
    const input = parseSaveReply(raw);
    if (!service) return UNAVAILABLE;
    return input ? service.saveReply(input) : BAD;
  });

  ipcMain.handle(
    DELIVERABLES_IPC.candidates,
    (): MarkCandidate[] => deps.getService()?.candidates() ?? [],
  );
}

export function broadcastDeliverables(list: DeliverableList): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(DELIVERABLES_IPC.changed, list);
  }
}

export function broadcastNewDeliverables(items: DeliverableItem[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(DELIVERABLES_IPC.fresh, items);
  }
}
