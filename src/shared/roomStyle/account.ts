import { isRoomLevel, MAX_ROOM_LEVEL } from './levels';
import { itemOf, parseStashKey, stashKey } from './shop';
import type { PlacedDecor, RoomStyle } from './style';

export const ACCOUNT_KEY = 'roomaccount:v1';

/** The most kinds of look the account may own, and the most copies of one */
export const MAX_OWNED_KINDS = 2000;
export const MAX_OWNED_COPIES = 99;

export interface AccountStyle {
  level: number;
  owned: Record<string, number>;
}

export function emptyAccount(): AccountStyle {
  return { level: 1, owned: {} };
}

// Read the stored account defensively (it came from a file on disk).
export function normalizeAccount(raw: unknown): AccountStyle {
  const out = emptyAccount();
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Record<string, unknown>;
  if (isRoomLevel(r.level)) out.level = r.level;
  if (typeof r.owned === 'object' && r.owned !== null) {
    for (const [key, n] of Object.entries(r.owned as Record<string, unknown>)) {
      if (Object.keys(out.owned).length >= MAX_OWNED_KINDS) break;
      if (!parseStashKey(key)) continue;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) continue;
      out.owned[key] = Math.min(MAX_OWNED_COPIES, n);
    }
  }
  return out;
}

/** The pieces standing in a room and in its storage, counted by `item|variant` */
export function countOf(
  decor: RoomStyle['decor'],
  stash: RoomStyle['stash'] = {},
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of Object.values(decor)) {
    const key = stashKey(d.item, d.variant);
    out[key] = (out[key] ?? 0) + 1;
  }
  for (const [key, n] of Object.entries(stash)) out[key] = (out[key] ?? 0) + n;
  return out;
}

export function deriveStash(
  owned: Readonly<Record<string, number>>,
  decor: RoomStyle['decor'],
): Record<string, number> {
  const placed = countOf(decor);
  const out: Record<string, number> = {};
  for (const [key, n] of Object.entries(owned)) {
    const left = n - (placed[key] ?? 0);
    if (left > 0) out[key] = Math.min(MAX_OWNED_COPIES, left);
  }
  return out;
}

/** The style a room shows */
export function effectiveStyle(account: AccountStyle, room: RoomStyle): RoomStyle {
  return {
    level: account.level,
    decor: room.decor,
    stash: deriveStash(account.owned, room.decor),
    view: room.view,
    mood: room.mood,
    theme: room.theme,
  };
}

/** one purchase the ledger remembers */
export interface PurchaseRow {
  room: string;
  what: string;
}

const LEVEL_WHAT = /^level-(\d{1,2})$/;

export function purchaseRows(
  rows: readonly { sourceKey: string; sourceIds: readonly string[] }[],
): PurchaseRow[] {
  const out: PurchaseRow[] = [];
  for (const r of rows) {
    // (the house shop writes purchase rows too: only the office's own keys count)
    if (!/^purchase:room-(decor|level)-/.test(r.sourceKey) && !/^purchase:account-level-/.test(r.sourceKey))
      continue;
    const [room, what] = r.sourceIds;
    if (typeof room === 'string' && typeof what === 'string') out.push({ room, what });
  }
  return out;
}

const same = (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): boolean => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

export function reconcileAccount(
  account: AccountStyle,
  rooms: readonly Pick<RoomStyle, 'level' | 'decor' | 'stash'>[],
  ledger: readonly PurchaseRow[] = [],
): AccountStyle {
  let level = account.level;
  for (const r of rooms) if (isRoomLevel(r.level)) level = Math.max(level, r.level);
  for (const p of ledger) {
    const m = LEVEL_WHAT.exec(p.what);
    if (m && isRoomLevel(Number(m[1]))) level = Math.max(level, Number(m[1]));
  }
  level = Math.min(MAX_ROOM_LEVEL, level);

  const owned: Record<string, number> = { ...account.owned };
  for (const r of rooms) {
    for (const [key, n] of Object.entries(countOf(r.decor, r.stash))) {
      if (!parseStashKey(key)) continue;
      if ((owned[key] ?? 0) < n) owned[key] = Math.min(MAX_OWNED_COPIES, n);
    }
  }
  // the ledger floor, item by item: the most bought for one room against the copies owned in any
  // look
  const boughtFor = new Map<string, Map<string, number>>();
  for (const p of ledger) {
    if (LEVEL_WHAT.test(p.what) || !itemOf(p.what)) continue;
    const perRoom = boughtFor.get(p.what) ?? new Map<string, number>();
    perRoom.set(p.room, (perRoom.get(p.room) ?? 0) + 1);
    boughtFor.set(p.what, perRoom);
  }
  for (const [item, perRoom] of boughtFor) {
    const most = Math.max(...perRoom.values());
    let have = 0;
    for (const [key, n] of Object.entries(owned)) if (parseStashKey(key)?.item === item) have += n;
    if (have < most) {
      const key = stashKey(item, null);
      owned[key] = Math.min(MAX_OWNED_COPIES, (owned[key] ?? 0) + (most - have));
    }
  }
  const next: AccountStyle = { level, owned };
  return level === account.level && same(owned, account.owned) ? account : next;
}

export const ownedCount = (account: Pick<AccountStyle, 'owned'>, item: string, variant: string | null): number =>
  account.owned[stashKey(item, variant)] ?? 0;

export type { PlacedDecor };
