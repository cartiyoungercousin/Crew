// IPC of the Room panel (shared/roomStyle/ipc.ts)

import { BrowserWindow, ipcMain } from 'electron';
import { normalizeAt, type FreeAt } from '@shared/roomStyle/free';
import { ROOM_STYLE_IPC, type RoomStyleResult, type RoomStyleView } from '@shared/roomStyle/ipc';
import type { RoomStyleService } from './RoomStyleService';

const unavailable: RoomStyleResult = { ok: false, code: 'unavailable' };
const bad: RoomStyleResult = { ok: false, code: 'bad_request' };

const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 80): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max;
/** A quarter turn (0 to 3), or absent */
const turnOf = (v: unknown): boolean =>
  v === undefined || (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3);
const variantOf = (v: unknown): v is string | null =>
  v === null || (typeof v === 'string' && v.length > 0 && v.length <= 32);

function placeOf(raw: Record<string, unknown>): { slotId?: string; at?: FreeAt } | null {
  const hasSlot = raw.slotId !== undefined;
  const hasAt = raw.at !== undefined;
  if (hasSlot === hasAt) return null;
  if (hasSlot) return text(raw.slotId, 24) ? { slotId: raw.slotId } : null;
  const at = normalizeAt(raw.at);
  return at ? { at } : null;
}

// Send the view to every window after it changed.
export function broadcastRoomStyle(view: RoomStyleView): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(ROOM_STYLE_IPC.changed, view);
  }
}

export function registerRoomStyleIpc(deps: { getService(): RoomStyleService | null }): void {
  const svc = (): RoomStyleService | null => deps.getService();

  ipcMain.handle(
    ROOM_STYLE_IPC.get,
    (): RoomStyleView =>
      svc()?.getView() ?? { rooms: {}, account: { level: 1, owned: {} } },
  );

  ipcMain.handle(ROOM_STYLE_IPC.buyLevel, (_e, raw: unknown): RoomStyleResult => {
    if (!plain(raw) || !text(raw.roomId, 64)) return bad;
    if (typeof raw.toLevel !== 'number' || typeof raw.price !== 'number') return bad;
    return (
      svc()?.buyLevel({ roomId: raw.roomId, toLevel: raw.toLevel, price: raw.price }) ?? unavailable
    );
  });

  ipcMain.handle(ROOM_STYLE_IPC.buyDecor, (_e, raw: unknown): RoomStyleResult => {
    if (!plain(raw) || !text(raw.roomId, 64) || !text(raw.item, 40)) return bad;
    const where = placeOf(raw);
    if (!where) return bad;
    if (!variantOf(raw.variant) || typeof raw.price !== 'number' || !text(raw.requestId, 64))
      return bad;
    if (!turnOf(raw.turn)) return bad;
    return (
      svc()?.buyDecor({
        roomId: raw.roomId,
        ...where,
        item: raw.item,
        variant: raw.variant,
        price: raw.price,
        requestId: raw.requestId,
        turn: typeof raw.turn === 'number' ? raw.turn : 0,
      }) ?? unavailable
    );
  });

  ipcMain.handle(ROOM_STYLE_IPC.place, (_e, raw: unknown): RoomStyleResult => {
    if (!plain(raw) || !text(raw.roomId, 64) || !text(raw.item, 40)) return bad;
    const where = placeOf(raw);
    if (!where) return bad;
    if (!variantOf(raw.variant) || !turnOf(raw.turn)) return bad;
    return (
      svc()?.place({
        roomId: raw.roomId,
        ...where,
        item: raw.item,
        variant: raw.variant,
        turn: typeof raw.turn === 'number' ? raw.turn : 0,
      }) ?? unavailable
    );
  });

  ipcMain.handle(ROOM_STYLE_IPC.remove, (_e, raw: unknown): RoomStyleResult => {
    if (!plain(raw) || !text(raw.roomId, 64) || !text(raw.slotId, 24)) return bad;
    return svc()?.remove({ roomId: raw.roomId, slotId: raw.slotId }) ?? unavailable;
  });

  ipcMain.handle(ROOM_STYLE_IPC.move, (_e, raw: unknown): RoomStyleResult => {
    if (!plain(raw) || !text(raw.roomId, 64) || !text(raw.from, 24)) return bad;
    if (!turnOf(raw.turn)) return bad;
    // to a spot of the old layout (`to`), or to a free position (`at`)
    const hasTo = raw.to !== undefined;
    const hasAt = raw.at !== undefined;
    if (hasTo === hasAt) return bad;
    if (hasTo && !text(raw.to, 24)) return bad;
    const at = hasAt ? normalizeAt(raw.at) : null;
    if (hasAt && !at) return bad;
    return (
      svc()?.move({
        roomId: raw.roomId,
        from: raw.from,
        ...(hasTo ? { to: raw.to as string } : { at: at as FreeAt }),
        turn: typeof raw.turn === 'number' ? raw.turn : 0,
      }) ?? unavailable
    );
  });

  ipcMain.handle(ROOM_STYLE_IPC.turn, (_e, raw: unknown): RoomStyleResult => {
    if (!plain(raw) || !text(raw.roomId, 64) || !text(raw.slotId, 24)) return bad;
    if (typeof raw.turn !== 'number' || !turnOf(raw.turn)) return bad;
    return svc()?.turn({ roomId: raw.roomId, slotId: raw.slotId, turn: raw.turn }) ?? unavailable;
  });

  ipcMain.handle(ROOM_STYLE_IPC.restore, (_e, raw: unknown): RoomStyleResult => {
    if (!plain(raw) || !text(raw.roomId, 64) || !plain(raw.decor)) return bad;
    // (the service reads the arrangement defensively
    if (Object.keys(raw.decor).length > 400) return bad;
    return (
      svc()?.restore({
        roomId: raw.roomId,
        decor: raw.decor as Record<string, { item: string; variant: string | null }>,
      }) ?? unavailable
    );
  });

  ipcMain.handle(ROOM_STYLE_IPC.setOption, (_e, raw: unknown): RoomStyleResult => {
    if (!plain(raw) || !text(raw.roomId, 64) || !text(raw.value, 24)) return bad;
    if (raw.key !== 'view' && raw.key !== 'mood' && raw.key !== 'theme') return bad;
    return svc()?.setOption({ roomId: raw.roomId, key: raw.key, value: raw.value }) ?? unavailable;
  });
}
