import { sourceKey } from '@shared/home/economy';
import {
  ACCOUNT_KEY,
  MAX_OWNED_COPIES,
  MAX_OWNED_KINDS,
  deriveStash,
  effectiveStyle,
  normalizeAccount,
  purchaseRows,
  reconcileAccount,
  type AccountStyle,
} from '@shared/roomStyle/account';
import { REQUEST_ID } from '@shared/roomStyle/ipc';
import type {
  BuyDecorInput,
  BuyLevelInput,
  MoveInput,
  OptionInput,
  PlaceInput,
  RemoveInput,
  RestoreInput,
  RoomStyleResult,
  RoomStyleView,
  TurnInput,
} from '@shared/roomStyle/ipc';
import { itemOf, stashKey } from '@shared/roomStyle/shop';
import {
  levelUp,
  moveDecor,
  moveFree,
  normalizeStyle,
  placeBought,
  placeBoughtFree,
  placeOwned,
  placeOwnedFree,
  quoteDecor,
  quoteFree,
  quoteLevel,
  removeFrom,
  restoreDecor,
  setOption,
  turnDecor,
  type RoomStyle,
  type StyleError,
  type StyleResult,
} from '@shared/roomStyle/style';
import type { Db } from '../storage';
import { getKv, ledgerRowsOfReasons, listKvByPrefix, setKv, setKvJson } from '../storage/home';
import { InsufficientFundsError, type Ledger } from '../home/ledger';

export const STYLE_KEY_PREFIX = 'roomstyle:';
const keyOf = (roomId: string): string => `${STYLE_KEY_PREFIX}${roomId}`;

export interface RoomStyleOptions {
  db: Db;
  ledger: Ledger;
  roomIds: () => readonly string[];
  // Called after a change, with the whole view (it goes to both windows).
  onChanged?: (view: RoomStyleView) => void;
}

const fail = (code: StyleError): RoomStyleResult => ({ ok: false, code });
const isText = (v: unknown, max = 80): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max;

const parse = (text: string | null): unknown => {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

export class RoomStyleService {
  private readonly db: Db;
  private readonly ledger: Ledger;
  private readonly roomIds: () => readonly string[];
  private readonly onChanged: ((view: RoomStyleView) => void) | undefined;

  constructor(options: RoomStyleOptions) {
    this.db = options.db;
    this.ledger = options.ledger;
    this.roomIds = options.roomIds;
    this.onChanged = options.onChanged;
    this.reconcile();
  }

  // What the user owns across every room.
  accountOf(): AccountStyle {
    return normalizeAccount(parse(getKv(this.db, ACCOUNT_KEY)));
  }

  private writeAccount(account: AccountStyle): void {
    setKvJson(this.db, ACCOUNT_KEY, { v: 1, level: account.level, owned: account.owned });
  }

  private reconcile(): void {
    const text = getKv(this.db, ACCOUNT_KEY);
    const current = normalizeAccount(parse(text));
    const rooms = listKvByPrefix(this.db, STYLE_KEY_PREFIX).map((r) => normalizeStyle(parse(r.value)));
    const ledger = purchaseRows(ledgerRowsOfReasons(this.db, ['purchase']));
    const next = reconcileAccount(current, rooms, ledger);
    if (text === null || next !== current) this.writeAccount(next);
  }

  private roomOf(roomId: string, level: number): RoomStyle {
    return normalizeStyle(parse(getKv(this.db, keyOf(roomId))), level);
  }

  private effective(roomId: string, account: AccountStyle = this.accountOf()): RoomStyle {
    return effectiveStyle(account, this.roomOf(roomId, account.level));
  }

  styleOf(roomId: string): RoomStyle {
    return this.effective(roomId);
  }

  getView(): RoomStyleView {
    const account = this.accountOf();
    const rooms: Record<string, RoomStyle> = {};
    for (const id of this.roomIds()) rooms[id] = this.effective(id, account);
    return { rooms, account };
  }

  private exists(roomId: unknown): roomId is string {
    return isText(roomId, 64) && this.roomIds().includes(roomId);
  }

  private writeRoom(roomId: string, style: RoomStyle, account: AccountStyle): void {
    setKvJson(this.db, keyOf(roomId), {
      level: account.level,
      decor: style.decor,
      stash: deriveStash(account.owned, style.decor),
      view: style.view,
      mood: style.mood,
      theme: style.theme,
    });
  }

  private syncLevels(level: number): void {
    for (const { key, value } of listKvByPrefix(this.db, STYLE_KEY_PREFIX)) {
      const raw = parse(value);
      if (typeof raw !== 'object' || raw === null) continue;
      setKv(this.db, key, JSON.stringify({ ...(raw as Record<string, unknown>), level }));
    }
  }

  buyLevel(input: BuyLevelInput): RoomStyleResult {
    if (typeof input !== 'object' || input === null) return fail('bad_request');
    const { roomId, toLevel, price } = input;
    if (!this.exists(roomId)) return fail('unknown_room');
    const account = this.accountOf();
    const quote = quoteLevel(account);
    if (!quote) return fail('max_level');
    if (toLevel !== quote.toLevel) return fail('not_next');
    if (price !== quote.price) return fail('price_changed');
    // the room the user pressed it in shows the new level's own theme; the other rooms keep the
    // pick they made
    const leveled = levelUp(this.effective(roomId, account));
    if (!leveled.ok) return fail(leveled.code);
    const next: AccountStyle = { ...account, level: quote.toLevel };
    return this.spend(roomId, {
      // one key per level of the OFFICE: a level can be bought once, whichever room the user is in
      key: sourceKey('purchase', { id: `account-level-${quote.toLevel}` }),
      ids: ['account', `level-${quote.toLevel}`],
      label: `Office level ${quote.toLevel}`,
      price: quote.price,
      write: () => {
        this.writeAccount(next);
        this.syncLevels(next.level);
        this.writeRoom(roomId, leveled.style, next);
      },
    });
  }

  buyDecor(input: BuyDecorInput): RoomStyleResult {
    if (typeof input !== 'object' || input === null) return fail('bad_request');
    const { roomId, slotId, at, item, variant, price, requestId } = input;
    const turn = typeof input.turn === 'number' ? input.turn : 0;
    if (!this.exists(roomId)) return fail('unknown_room');
    if (typeof requestId !== 'string' || !REQUEST_ID.test(requestId)) return fail('bad_request');
    const account = this.accountOf();
    const style = this.effective(roomId, account);
    const quote =
      at !== undefined
        ? quoteFree(style, item, variant ?? null, at)
        : quoteDecor(style, slotId, item, variant ?? null);
    if (!quote.ok) return fail(quote.code);
    if (price !== quote.quote.price) return fail('price_changed');
    const placed =
      at !== undefined
        ? placeBoughtFree(style, item, variant ?? null, at)
        : placeBought(style, slotId as string, item, variant ?? null, turn);
    if (!placed.ok) return fail(placed.code);
    const key = stashKey(item, variant ?? null);
    const have = account.owned[key] ?? 0;
    if (have >= MAX_OWNED_COPIES || (have === 0 && Object.keys(account.owned).length >= MAX_OWNED_KINDS))
      return fail('full');
    const next: AccountStyle = { ...account, owned: { ...account.owned, [key]: have + 1 } };
    const def = itemOf(item)!;
    return this.spend(roomId, {
      key: sourceKey('purchase', { id: `room-decor-${roomId}-${requestId}` }),
      ids: [roomId, def.id],
      label: def.name,
      price: quote.quote.price,
      write: () => {
        this.writeAccount(next);
        this.writeRoom(roomId, placed.style, next);
      },
    });
  }

  private spend(
    roomId: string,
    args: { key: string; ids: string[]; label: string; price: number; write: () => void },
  ): RoomStyleResult {
    let duplicate = false;
    try {
      this.ledger.transaction(() => {
        const entry = this.ledger.append({
          agentId: null,
          reason: 'purchase',
          sourceKey: args.key,
          sourceIds: args.ids,
          breakdown: [{ label: args.label, amount: -args.price }],
        });
        if (entry === null) {
          duplicate = true;
          return;
        }
        args.write();
      });
    } catch (error) {
      if (error instanceof InsufficientFundsError) return fail('funds');
      throw error;
    }
    const style = this.effective(roomId);
    if (!duplicate) this.emit();
    return duplicate
      ? { ok: true, style, spent: 0, duplicate: true }
      : { ok: true, style, spent: args.price };
  }

  place(input: PlaceInput): RoomStyleResult {
    if (typeof input !== 'object' || input === null) return fail('bad_request');
    if (!this.exists(input.roomId)) return fail('unknown_room');
    const turn = typeof input.turn === 'number' ? input.turn : 0;
    const at = input.at;
    return this.change(input.roomId, (s) =>
      at !== undefined
        ? placeOwnedFree(s, input.item, input.variant ?? null, at)
        : placeOwned(s, input.slotId as string, input.item, input.variant ?? null, turn),
    );
  }

  remove(input: RemoveInput): RoomStyleResult {
    if (typeof input !== 'object' || input === null) return fail('bad_request');
    if (!this.exists(input.roomId)) return fail('unknown_room');
    return this.change(input.roomId, (s) => removeFrom(s, input.slotId));
  }

  move(input: MoveInput): RoomStyleResult {
    if (typeof input !== 'object' || input === null) return fail('bad_request');
    if (!this.exists(input.roomId)) return fail('unknown_room');
    const turn = typeof input.turn === 'number' ? input.turn : 0;
    const at = input.at;
    return this.change(input.roomId, (s) =>
      at !== undefined ? moveFree(s, input.from, at) : moveDecor(s, input.from, input.to, turn),
    );
  }

  turn(input: TurnInput): RoomStyleResult {
    if (typeof input !== 'object' || input === null) return fail('bad_request');
    if (!this.exists(input.roomId)) return fail('unknown_room');
    return this.change(input.roomId, (s) => turnDecor(s, input.slotId, input.turn));
  }

  restore(input: RestoreInput): RoomStyleResult {
    if (typeof input !== 'object' || input === null) return fail('bad_request');
    if (!this.exists(input.roomId)) return fail('unknown_room');
    return this.change(input.roomId, (s) => restoreDecor(s, input.decor));
  }

  setOption(input: OptionInput): RoomStyleResult {
    if (typeof input !== 'object' || input === null) return fail('bad_request');
    if (!this.exists(input.roomId)) return fail('unknown_room');
    return this.change(input.roomId, (s) => setOption(s, input.key, input.value));
  }

  private change(roomId: string, fn: (style: RoomStyle) => StyleResult): RoomStyleResult {
    const account = this.accountOf();
    const next = fn(this.effective(roomId, account));
    if (!next.ok) return fail(next.code);
    this.writeRoom(roomId, next.style, account);
    this.emit();
    return { ok: true, style: this.effective(roomId, account), spent: 0 };
  }

  private emit(): void {
    this.onChanged?.(this.getView());
  }
}

