import {
  MAX_ROOM_LEVEL,
  isLightMood,
  isRoomLevel,
  isWindowView,
  moodAllowed,
  nextLevel,
  stepCost,
  viewAllowed,
  type LightMood,
  type WindowView,
} from './levels';
import { countOf, deriveStash } from './account';
import {
  cleanAt,
  freeKindOf,
  freeTurns,
  isFreeKey,
  isRoomSurface,
  nextFreeKey,
  normalizeAt,
  type FreeAt,
} from './free';
import {
  fitProblem,
  hasVariant,
  itemOf,
  parseStashKey,
  priceOf,
  stashKey,
  turnAllowed,
} from './shop';
import { ZONE_SPOTS, isLegacySlot, slotInfo, type SlotInfo } from './slots';
import {
  isRewardTheme,
  isThemeId,
  rewardThemeAllowed,
  themeForLevel,
  themeUnlocked,
  type ThemeId,
} from './themes';

export interface PlacedDecor {
  item: string;
  variant: string | null;
  /** Quarter turns (1 to 3, each 90 degrees) given on top of the way the spot faces */
  turn?: number;
  at?: FreeAt;
}

export function placed(item: string, variant: string | null, turn = 0, at?: FreeAt): PlacedDecor {
  if (at) return { item, variant, at: cleanAt(at) };
  return turn > 0 ? { item, variant, turn } : { item, variant };
}

export interface RoomStyle {
  level: number;
  decor: Record<string, PlacedDecor>;
  stash: Record<string, number>;
  view: WindowView;
  mood: LightMood;
  // The theme the user picked among the ones the room has reached, or null
  theme: ThemeId | null;
}

export function emptyStyle(): RoomStyle {
  return { level: 1, decor: {}, stash: {}, view: 'none', mood: 'default', theme: null };
}

export const MAX_DECOR = 150;
export const MAX_STASH_KINDS = 200;
export const MAX_STASH_COUNT = 99;

export type StyleError =
  | 'bad_request'
  | 'unknown_room'
  | 'unknown_slot'
  | 'unknown_item'
  | 'bad_variant'
  | 'slot_locked'
  | 'item_locked'
  | 'wrong_slot'
  | 'too_big'
  | 'too_tall'
  | 'not_owned'
  | 'empty_slot'
  | 'bad_option'
  | 'option_locked'
  | 'reward_locked'
  | 'max_level'
  | 'not_next'
  | 'price_changed'
  | 'funds'
  | 'full'
  | 'needs_anchor'
  | 'cannot_turn'
  | 'same_slot'
  | 'changed'
  | 'unavailable';

export type StyleResult = { ok: true; style: RoomStyle } | { ok: false; code: StyleError };

const fail = (code: StyleError): StyleResult => ({ ok: false, code });

const MOVE_TARGETS: readonly string[] = [
  ...ZONE_SPOTS.map((z) => z.id),
  'rug.lounge',
  'rug.island',
];

function stowItem(stash: Record<string, number>, item: string, variant: string | null): void {
  const key = stashKey(item, variant);
  if (!(key in stash) && Object.keys(stash).length >= MAX_STASH_KINDS) return;
  stash[key] = Math.min(MAX_STASH_COUNT, (stash[key] ?? 0) + 1);
}

export function normalizeStyle(raw: unknown, levelOverride?: number): RoomStyle {
  const out = emptyStyle();
  if (typeof raw !== 'object' || raw === null) {
    if (levelOverride !== undefined && isRoomLevel(levelOverride)) out.level = levelOverride;
    return out;
  }
  const r = raw as Record<string, unknown>;
  // the level the picks are read at
  if (levelOverride !== undefined && isRoomLevel(levelOverride)) out.level = levelOverride;
  else if (isRoomLevel(r.level)) out.level = r.level;
  if (isWindowView(r.view) && viewAllowed(out.level, r.view)) out.view = r.view;
  if (isLightMood(r.mood) && moodAllowed(out.level, r.mood)) out.mood = r.mood;
  if (isThemeId(r.theme) && themeUnlocked(out.level, r.theme)) out.theme = r.theme;
  if (typeof r.stash === 'object' && r.stash !== null) {
    for (const [key, count] of Object.entries(r.stash as Record<string, unknown>)) {
      if (Object.keys(out.stash).length >= MAX_STASH_KINDS) break;
      const parsed = parseStashKey(key);
      const item = parsed ? itemOf(parsed.item) : null;
      if (!parsed || !item || !hasVariant(item, parsed.variant)) continue;
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) continue;
      out.stash[key] = Math.min(MAX_STASH_COUNT, count);
    }
  }
  if (typeof r.decor === 'object' && r.decor !== null) {
    const moving: { slot: string; item: string; variant: string | null }[] = [];
    let seen = 0;
    for (const [slot, value] of Object.entries(r.decor as Record<string, unknown>).sort(
      ([x], [y]) => (x < y ? -1 : x > y ? 1 : 0),
    )) {
      if (seen >= MAX_DECOR) break;
      if (typeof value !== 'object' || value === null) continue;
      const v = value as Record<string, unknown>;
      const item = typeof v.item === 'string' ? itemOf(v.item) : null;
      const variant = v.variant === null || v.variant === undefined ? null : v.variant;
      if (!item || (variant !== null && typeof variant !== 'string')) continue;
      if (!hasVariant(item, variant as string | null)) continue;
      seen++;
      // a free piece: its key is its own and its position is stored with it
      const at = v.at === undefined ? null : normalizeAt(v.at);
      if (at !== null && isFreeKey(slot)) {
        if (freeKindOf(item) === at.k)
          out.decor[slot] = placed(item.id, variant as string | null, 0, at);
        else stowItem(out.stash, item.id, variant as string | null);
        continue;
      }
      const info = slotInfo(slot);
      if (info && fitProblem(item, info) === null) {
        const turn = typeof v.turn === 'number' ? v.turn : 0;
        // (a turn this spot cannot take is dropped: the piece stands as the spot faces)
        out.decor[slot] = placed(
          item.id,
          variant as string | null,
          turn > 0 && turnAllowed(item, info, turn) ? turn : 0,
        );
      } else if (isLegacySlot(slot)) {
        moving.push({ slot, item: item.id, variant: variant as string | null });
      } else {
        // an unknown spot, or one that no longer takes this item: the item goes to storage
        stowItem(out.stash, item.id, variant as string | null);
      }
    }
    for (const m of moving) {
      const item = itemOf(m.item);
      const target = item
        ? MOVE_TARGETS.find((id) => {
            const info = slotInfo(id);
            return (
              info !== null &&
              out.decor[id] === undefined &&
              info.minLevel <= out.level &&
              fitProblem(item, info) === null
            );
          })
        : undefined;
      if (target) out.decor[target] = { item: m.item, variant: m.variant };
      else stowItem(out.stash, m.item, m.variant);
    }
  }
  return out;
}

const clone = (s: RoomStyle): RoomStyle => ({
  level: s.level,
  decor: { ...s.decor },
  stash: { ...s.stash },
  view: s.view,
  mood: s.mood,
  theme: s.theme,
});

export function supportMet(support: SlotInfo['support'], decor: RoomStyle['decor']): boolean {
  if (!support) return true;
  const under = decor[support.slot];
  if (!under) return false;
  if (support.role !== null && itemOf(under.item)?.role !== support.role) return false;
  // the anchor itself stands only if what it depends on does (a sofa needs its table, the table its
  // rug)
  return supportMet(slotInfo(support.slot)?.support ?? null, decor);
}

export function placementProblem(
  style: Pick<RoomStyle, 'level'>,
  slotId: unknown,
  itemId: unknown,
  variant: unknown,
): StyleError | null {
  if (typeof slotId !== 'string' || typeof itemId !== 'string') return 'bad_request';
  if (variant !== null && typeof variant !== 'string') return 'bad_request';
  const slot = slotInfo(slotId);
  if (!slot) return 'unknown_slot';
  const item = itemOf(itemId);
  if (!item) return 'unknown_item';
  if (!hasVariant(item, variant as string | null)) return 'bad_variant';
  if (style.level < slot.minLevel) return 'slot_locked';
  if (style.level < item.minLevel) return 'item_locked';
  const fit = fitProblem(item, slot);
  if (fit === 'wrong_kind') return 'wrong_slot';
  if (fit === 'too_big') return 'too_big';
  if (fit === 'too_tall') return 'too_tall';
  return null;
}

export function supportProblem(slotId: string, decor: RoomStyle['decor']): 'needs_anchor' | null {
  const info = slotInfo(slotId);
  return info && !supportMet(info.support, decor) ? 'needs_anchor' : null;
}

export interface Quote {
  price: number;
}

/** The price of buying an item in a look for a slot, or the reason it cannot be bought there now */
export function quoteDecor(
  style: Pick<RoomStyle, 'level'>,
  slotId: unknown,
  itemId: unknown,
  variant: unknown,
): { ok: true; quote: Quote } | { ok: false; code: StyleError } {
  const problem = placementProblem(style, slotId, itemId, variant);
  if (problem) return { ok: false, code: problem };
  const item = itemOf(itemId as string)!;
  return { ok: true, quote: { price: priceOf(item, variant as string | null) } };
}

export function quoteFree(
  style: Pick<RoomStyle, 'level'>,
  itemId: unknown,
  variant: unknown,
  at: unknown,
): { ok: true; quote: Quote } | { ok: false; code: StyleError } {
  const problem = freePlacementProblem(style, itemId, variant, at);
  if (problem) return { ok: false, code: problem };
  const item = itemOf(itemId as string)!;
  return { ok: true, quote: { price: priceOf(item, variant as string | null) } };
}

export function quoteLevel(
  style: Pick<RoomStyle, 'level'>,
): { toLevel: number; price: number } | null {
  const to = nextLevel(style.level);
  return to === null ? null : { toLevel: to, price: stepCost(to) };
}

function stow(style: RoomStyle, slotId: string): void {
  const held = style.decor[slotId];
  if (!held) return;
  const key = stashKey(held.item, held.variant);
  style.stash[key] = Math.min(MAX_STASH_COUNT, (style.stash[key] ?? 0) + 1);
  delete style.decor[slotId];
}

export function placeBought(
  style: RoomStyle,
  slotId: string,
  itemId: string,
  variant: string | null,
  turn = 0,
): StyleResult {
  const problem = placementProblem(style, slotId, itemId, variant);
  if (problem) return fail(problem);
  if (!turnFits(slotId, itemId, turn)) return fail('cannot_turn');
  if (supportProblem(slotId, style.decor)) return fail('needs_anchor');
  const held = style.decor[slotId];
  if (!held && Object.keys(style.decor).length >= MAX_DECOR) return fail('full');
  const next = clone(style);
  stow(next, slotId);
  next.decor[slotId] = placed(itemId, variant, turn);
  stowOrphans(next);
  return { ok: true, style: next };
}

export function placeOwned(
  style: RoomStyle,
  slotId: string,
  itemId: string,
  variant: string | null,
  turn = 0,
): StyleResult {
  const problem = placementProblem(style, slotId, itemId, variant);
  if (problem) return fail(problem);
  if (!turnFits(slotId, itemId, turn)) return fail('cannot_turn');
  if (supportProblem(slotId, style.decor)) return fail('needs_anchor');
  const key = stashKey(itemId, variant);
  if ((style.stash[key] ?? 0) < 1) return fail('not_owned');
  const next = clone(style);
  const left = (next.stash[key] ?? 0) - 1;
  if (left > 0) next.stash[key] = left;
  else delete next.stash[key];
  stow(next, slotId);
  next.decor[slotId] = placed(itemId, variant, turn);
  stowOrphans(next);
  return { ok: true, style: next };
}

export function freePlacementProblem(
  style: Pick<RoomStyle, 'level'>,
  itemId: unknown,
  variant: unknown,
  at: unknown,
): StyleError | null {
  if (typeof itemId !== 'string') return 'bad_request';
  if (variant !== null && typeof variant !== 'string') return 'bad_request';
  const pos = normalizeAt(at);
  if (!pos) return 'bad_request';
  const item = itemOf(itemId);
  if (!item) return 'unknown_item';
  if (!hasVariant(item, variant as string | null)) return 'bad_variant';
  if (style.level < item.minLevel) return 'item_locked';
  if (freeKindOf(item) !== pos.k) return 'wrong_slot';
  return null;
}

function topHeld(decor: RoomStyle['decor'], at: FreeAt, self: string | null = null): boolean {
  if (at.k !== 'top' || at.on === undefined || isRoomSurface(at.on)) return true;
  return at.on !== self && decor[at.on] !== undefined;
}

export function placeBoughtFree(
  style: RoomStyle,
  itemId: string,
  variant: string | null,
  at: FreeAt,
): StyleResult {
  const problem = freePlacementProblem(style, itemId, variant, at);
  if (problem) return fail(problem);
  const pos = normalizeAt(at) as FreeAt;
  if (!topHeld(style.decor, pos)) return fail('needs_anchor');
  if (Object.keys(style.decor).length >= MAX_DECOR) return fail('full');
  const next = clone(style);
  next.decor[nextFreeKey(next.decor)] = placed(itemId, variant, 0, pos);
  return { ok: true, style: next };
}

export function placeOwnedFree(
  style: RoomStyle,
  itemId: string,
  variant: string | null,
  at: FreeAt,
): StyleResult {
  const problem = freePlacementProblem(style, itemId, variant, at);
  if (problem) return fail(problem);
  const pos = normalizeAt(at) as FreeAt;
  if (!topHeld(style.decor, pos)) return fail('needs_anchor');
  const key = stashKey(itemId, variant);
  if ((style.stash[key] ?? 0) < 1) return fail('not_owned');
  if (Object.keys(style.decor).length >= MAX_DECOR) return fail('full');
  const next = clone(style);
  const left = (next.stash[key] ?? 0) - 1;
  if (left > 0) next.stash[key] = left;
  else delete next.stash[key];
  next.decor[nextFreeKey(next.decor)] = placed(itemId, variant, 0, pos);
  return { ok: true, style: next };
}

export function moveFree(style: RoomStyle, key: unknown, at: FreeAt): StyleResult {
  if (typeof key !== 'string') return fail('bad_request');
  const moving = style.decor[key];
  if (!moving) return fail('empty_slot');
  const problem = freePlacementProblem(style, moving.item, moving.variant, at);
  if (problem) return fail(problem);
  const pos = normalizeAt(at) as FreeAt;
  if (!topHeld(style.decor, pos, key)) return fail('needs_anchor');
  const next = clone(style);
  if (isFreeKey(key)) {
    next.decor[key] = placed(moving.item, moving.variant, 0, pos);
  } else {
    // a spot of the old layout: the piece leaves it for a key of its own, and what stood on it
    // keeps standing on it
    const fresh = nextFreeKey(next.decor);
    delete next.decor[key];
    next.decor[fresh] = placed(moving.item, moving.variant, 0, pos);
    for (const [k, d] of Object.entries(next.decor))
      if (d.at?.k === 'top' && d.at.on === key) next.decor[k] = placed(d.item, d.variant, 0, { ...d.at, on: fresh });
  }
  stowOrphans(next);
  return { ok: true, style: next };
}

function turnFits(slotId: string, itemId: string, turn: number): boolean {
  if (turn === 0) return true;
  const slot = slotInfo(slotId);
  const item = itemOf(itemId);
  return !!slot && !!item && turnAllowed(item, slot, turn);
}

function stowOrphans(style: RoomStyle): void {
  for (let again = true; again; ) {
    again = false;
    for (const slot of Object.keys(style.decor)) {
      const info = slotInfo(slot);
      const held = style.decor[slot];
      // a free piece on the top of another stands only while that piece does
      const loose = held?.at !== undefined && !topHeld(style.decor, held.at, slot);
      if ((info?.support && !supportMet(info.support, style.decor)) || loose) {
        stow(style, slot);
        again = true;
      }
    }
  }
}

export function removeFrom(style: RoomStyle, slotId: unknown): StyleResult {
  if (typeof slotId !== 'string') return fail('unknown_slot');
  if (!style.decor[slotId]) return fail(slotInfo(slotId) || isFreeKey(slotId) ? 'empty_slot' : 'unknown_slot');
  const next = clone(style);
  stow(next, slotId);
  stowOrphans(next);
  return { ok: true, style: next };
}

export function moveDecor(style: RoomStyle, fromId: unknown, toId: unknown, turn = 0): StyleResult {
  if (typeof fromId !== 'string' || typeof toId !== 'string') return fail('bad_request');
  if (!slotInfo(fromId) || !slotInfo(toId)) return fail('unknown_slot');
  if (fromId === toId) return fail('same_slot');
  const moving = style.decor[fromId];
  if (!moving) return fail('empty_slot');
  const problem = placementProblem(style, toId, moving.item, moving.variant);
  if (problem) return fail(problem);
  if (!turnFits(toId, moving.item, turn)) return fail('cannot_turn');
  const without = { ...style.decor };
  delete without[fromId];
  if (supportProblem(toId, without)) return fail('needs_anchor');
  const next = clone(style);
  const displaced = next.decor[toId];
  delete next.decor[fromId];
  next.decor[toId] = placed(moving.item, moving.variant, turn);
  if (displaced) {
    // it takes the place the first one left when it fits there, else it is put away
    if (
      placementProblem(style, fromId, displaced.item, displaced.variant) === null &&
      turnFits(fromId, displaced.item, displaced.turn ?? 0)
    )
      next.decor[fromId] = displaced;
    else stowItem(next.stash, displaced.item, displaced.variant);
  }
  stowOrphans(next);
  return { ok: true, style: next };
}

// Turn what stands in a slot to this quarter turn (0 to 3). Free.
export function turnDecor(style: RoomStyle, slotId: unknown, turn: unknown): StyleResult {
  if (typeof slotId !== 'string') return fail('unknown_slot');
  const free = style.decor[slotId]?.at !== undefined;
  if (!free && !slotInfo(slotId) && !isFreeKey(slotId)) return fail('unknown_slot');
  if (typeof turn !== 'number' || !Number.isInteger(turn) || turn < 0 || turn > 3)
    return fail('bad_request');
  const held = style.decor[slotId];
  if (!held) return fail('empty_slot');
  if (held.at) {
    const item = itemOf(held.item);
    if (!item || (turn !== held.at.q && freeTurns(item, held.at).length < 2)) return fail('cannot_turn');
    const nextFree = clone(style);
    nextFree.decor[slotId] = placed(held.item, held.variant, 0, { ...held.at, q: turn });
    return { ok: true, style: nextFree };
  }
  if (!turnFits(slotId, held.item, turn)) return fail('cannot_turn');
  const next = clone(style);
  next.decor[slotId] = placed(held.item, held.variant, turn);
  return { ok: true, style: next };
}

export function restoreDecor(style: RoomStyle, decor: unknown): StyleResult {
  if (typeof decor !== 'object' || decor === null) return fail('bad_request');
  const before = normalizeStyle(
    { level: style.level, decor, stash: {}, view: style.view, mood: style.mood, theme: style.theme },
    style.level,
  );
  const owned = countOf(style.decor, style.stash);
  const used = countOf(before.decor);
  for (const [key, n] of Object.entries(used)) if (n > (owned[key] ?? 0)) return fail('changed');
  for (const [slot, d] of Object.entries(before.decor)) {
    if (d.at) {
      // a free piece: its place must be of the right kind, and what it stands on must be there
      if (freePlacementProblem(before, d.item, d.variant, d.at) !== null) return fail('changed');
      if (!topHeld(before.decor, d.at, slot)) return fail('changed');
      continue;
    }
    if (placementProblem(before, slot, d.item, d.variant) !== null) return fail('changed');
    if (supportProblem(slot, before.decor)) return fail('changed');
  }
  return { ok: true, style: { ...before, stash: deriveStash(owned, before.decor) } };
}

export function levelUp(style: RoomStyle): StyleResult {
  if (style.level >= MAX_ROOM_LEVEL) return fail('max_level');
  // a new level shows its own theme (a pick made at the old level ends here)
  const theme = style.theme !== null && isRewardTheme(style.theme) ? style.theme : null;
  return { ok: true, style: { ...clone(style), level: style.level + 1, theme } };
}

export type OptionKey = 'view' | 'mood' | 'theme';

export function setOption(
  style: RoomStyle,
  key: unknown,
  value: unknown,
  rewards: readonly string[] = [],
): StyleResult {
  if (key === 'view') {
    if (!isWindowView(value)) return fail('bad_option');
    if (!viewAllowed(style.level, value)) return fail('option_locked');
    return { ok: true, style: { ...clone(style), view: value } };
  }
  if (key === 'mood') {
    if (!isLightMood(value)) return fail('bad_option');
    if (!moodAllowed(style.level, value)) return fail('option_locked');
    return { ok: true, style: { ...clone(style), mood: value } };
  }
  if (key === 'theme') {
    // 'auto' (or the theme of the room's own level) follows the level
    if (value === 'auto') return { ok: true, style: { ...clone(style), theme: null } };
    if (!isThemeId(value)) return fail('bad_option');
    if (!themeUnlocked(style.level, value)) return fail('option_locked');
    if (!rewardThemeAllowed(value, rewards)) return fail('reward_locked');
    return {
      ok: true,
      style: { ...clone(style), theme: value === themeForLevel(style.level).id ? null : value },
    };
  }
  return fail('bad_request');
}

export function stashTotal(style: Pick<RoomStyle, 'stash'>): number {
  return Object.values(style.stash).reduce((a, b) => a + b, 0);
}

// Plain sentences for the refusals (the panel shows these; no codes reach the user).
export const STYLE_ERROR_TEXT: Readonly<Record<StyleError, string>> = {
  bad_request: 'That was not understood.',
  unknown_room: 'That room is gone.',
  unknown_slot: 'That spot is not in this room.',
  unknown_item: 'That item is not in the shop.',
  bad_variant: 'That look is not made for this item.',
  slot_locked: 'This spot opens at a higher room level.',
  item_locked: 'This item opens at a higher room level.',
  wrong_slot: 'That does not go there.',
  too_big: 'That is too big for this spot.',
  too_tall: 'That is too tall for this spot.',
  not_owned: 'This room does not own that yet.',
  empty_slot: 'Nothing stands there.',
  bad_option: 'That choice does not exist.',
  option_locked: 'This opens at a higher room level.',
  reward_locked: 'This one is not available yet.',
  max_level: 'This room is at the top level.',
  not_next: 'Levels go up one at a time.',
  price_changed: 'The price changed. Look again.',
  funds: 'Not enough Beans.',
  full: 'This room has no space for more decor.',
  needs_anchor: 'Put the piece it belongs with down first.',
  cannot_turn: 'That cannot turn here.',
  same_slot: 'It is already there.',
  changed: 'The room changed since. Nothing was undone.',
  unavailable: 'Room styling is not available right now.',
};
