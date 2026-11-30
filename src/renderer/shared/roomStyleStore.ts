import { useEffect, useSyncExternalStore } from 'react';
import { emptyStyle, type RoomStyle } from '@shared/roomStyle/style';
import type { RoomStyleView } from '@shared/roomStyle/ipc';
import { ListStore } from './listStore';

export const EMPTY_STYLE_VIEW: RoomStyleView = {
  rooms: {},
  account: { level: 1, owned: {} },
};

export const roomStyleStore = new ListStore<RoomStyleView>(
  () => ({
    list: () => window.crew.roomStyle.get(),
    onChanged: (listener) => window.crew.roomStyle.onChanged(listener),
  }),
  EMPTY_STYLE_VIEW,
  'roomStyle',
);

const BARE: RoomStyle = emptyStyle();

export function styleOfRoom(view: RoomStyleView, roomId: string | null): RoomStyle {
  return (roomId !== null ? view.rooms[roomId] : undefined) ?? BARE;
}

export function useRoomStyleView(): RoomStyleView {
  useEffect(() => {
    roomStyleStore.start();
  }, []);
  return useSyncExternalStore(roomStyleStore.subscribe, roomStyleStore.getSnapshot);
}

export function useRoomStyle(roomId: string | null): RoomStyle {
  const view = useRoomStyleView();
  return styleOfRoom(view, roomId);
}
