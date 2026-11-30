// IPC of the Room panel

import type { AccountStyle } from './account';
import type { FreeAt } from './free';
import type { PlacedDecor, RoomStyle, StyleError } from './style';

export const ROOM_STYLE_IPC = {
  get: 'roomStyle:get',
  // main -> renderer (event, both windows): the whole view after any change.
  changed: 'roomStyle:changed',
  buyLevel: 'roomStyle:buy-level',
  buyDecor: 'roomStyle:buy-decor',
  place: 'roomStyle:place',
  remove: 'roomStyle:remove',
  move: 'roomStyle:move',
  turn: 'roomStyle:turn',
  restore: 'roomStyle:restore',
  setOption: 'roomStyle:set-option',
} as const;

export interface RoomStyleView {
  rooms: Record<string, RoomStyle>;
  account: AccountStyle;
}

export interface BuyLevelInput {
  roomId: string;
  // The level the user confirmed (must be the next one).
  toLevel: number;
  price: number;
}

export interface BuyDecorInput {
  roomId: string;
  slotId?: string;
  // Where the piece stands (free placement): the floor, a wall or the top of something
  // (shared/roomStyle/free.ts)
  at?: FreeAt;
  item: string;
  variant: string | null;
  price: number;
  // One per confirm click: a repeated call with the same id charges once.
  requestId: string;
  turn?: number;
}

export interface PlaceInput {
  roomId: string;
  slotId?: string;
  at?: FreeAt;
  item: string;
  variant: string | null;
  turn?: number;
}

export interface MoveInput {
  roomId: string;
  from: string;
  to?: string;
  at?: FreeAt;
  turn?: number;
}

export interface TurnInput {
  roomId: string;
  slotId: string;
  turn: number;
}

export interface RestoreInput {
  roomId: string;
  decor: Record<string, PlacedDecor>;
}

export interface RemoveInput {
  roomId: string;
  slotId: string;
}

export interface OptionInput {
  roomId: string;
  key: 'view' | 'mood' | 'theme';
  value: string;
}

export type RoomStyleResult =
  | {
      ok: true;
      style: RoomStyle;
      spent: number;
      duplicate?: boolean;
    }
  | { ok: false; code: StyleError };

export const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;
