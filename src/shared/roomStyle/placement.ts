import { PLACE_TEXT, freeTurns, homeText, isRoomSurface, type FreeAt, type FreeKind, type PlaceCode } from './free';
import { itemOf, turnsOf, type OfficeItem } from './shop';
import { slotInfo, type ItemRole, type SlotInfo } from './slots';
import {
  MAX_DECOR,
  freePlacementProblem,
  placementProblem,
  supportMet,
  type RoomStyle,
  type StyleError,
} from './style';

/** the plural of what a role is, for "Plants do not go here." */
const ROLE_NOUN: Readonly<Record<ItemRole, string>> = {
  plant: 'Plants',
  smallPlant: 'Small plants',
  lamp: 'Floor lamps',
  side: 'Side tables',
  chair: 'Armchairs',
  sofa: 'Sofas',
  sofaLong: 'Corner sofas',
  pouf: 'Stools and poufs',
  table: 'Coffee tables',
  storage: 'Tall pieces',
  coat: 'Coat stands',
  coffee: 'Coffee stations',
  pet: 'Pet beds',
  aquarium: 'Aquariums',
  rug: 'Rugs',
  mat: 'Doormats',
  art: 'Pictures',
  wallShelf: 'Wall shelves',
  wallLamp: 'Wall lights',
  hooks: 'Hooks',
  deskware: 'Desk things',
  appliance: 'Appliances',
  desktoy: 'Little things',
  sillware: 'Sill things',
  feature: 'Statement pieces',
  petware: 'Pet things',
};

export type VerdictCode =
  | 'ok'
  | 'wrong_kind'
  | 'wrong_role'
  | 'too_big'
  | 'too_tall'
  | 'item_locked'
  | 'slot_locked'
  | 'needs_anchor'
  | 'full'
  | 'unknown'
  | PlaceCode;

export interface Verdict {
  ok: boolean;
  code: VerdictCode;
  text: string;
}

const OK: Verdict = { ok: true, code: 'ok', text: '' };
const no = (code: VerdictCode, text: string): Verdict => ({ ok: false, code, text });

function homeOf(item: OfficeItem): string {
  if (item.kinds.includes('wall')) return 'on a wall';
  if (item.kinds.includes('rug')) return 'on a rug spot';
  if (item.kinds.includes('surface') && !item.kinds.includes('floor'))
    return 'on a desk, a shelf or a sill';
  return 'on the floor';
}

export function verdictFor(
  style: Pick<RoomStyle, 'level' | 'decor'>,
  slotId: string,
  itemId: string,
  variant: string | null,
  options: { moving?: string | null; labelOf?: (slot: string) => string } = {},
): Verdict {
  const slot: SlotInfo | null = slotInfo(slotId);
  const item = itemOf(itemId);
  if (!slot || !item) return no('unknown', 'That is not a spot in this room.');
  const problem: StyleError | null = placementProblem(style, slotId, itemId, variant);
  if (problem === 'item_locked') return no('item_locked', `Opens at Level ${item.minLevel}.`);
  if (problem === 'slot_locked') return no('slot_locked', `This spot opens at Level ${slot.minLevel}.`);
  if (problem === 'wrong_slot') {
    // the kind first (a lamp on a wall), then the role among the pieces of that kind (a plant in a
    // sofa spot)
    if (!item.kinds.includes(slot.kind)) return no('wrong_kind', `This goes ${homeOf(item)}.`);
    return no('wrong_role', `${ROLE_NOUN[item.role]} do not go here.`);
  }
  if (problem === 'too_big') return no('too_big', 'Too big for this spot.');
  if (problem === 'too_tall') return no('too_tall', 'Too tall for this spot.');
  if (problem) return no('unknown', 'That does not fit here.');
  const decor = { ...style.decor };
  if (options.moving) delete decor[options.moving];
  if (!supportMet(slot.support, decor)) {
    const anchor = slot.support ? (options.labelOf?.(slot.support.slot) ?? 'the piece below') : '';
    return no('needs_anchor', `Fill ${anchor} first.`);
  }
  if (!decor[slotId] && Object.keys(decor).length >= MAX_DECOR)
    return no('full', 'There is no room for more decor.');
  return OK;
}

export function turnChoices(itemId: string, slotId: string): number[] {
  const item = itemOf(itemId);
  const slot = slotInfo(slotId);
  return item && slot ? turnsOf(item, slot) : [0];
}

/** The next turn after this one among the ones allowed (wraps round to 0) */
export function nextTurn(current: number, allowed: readonly number[]): number {
  const sorted = [...allowed].sort((a, b) => a - b);
  return sorted.find((t) => t > current) ?? sorted[0] ?? 0;
}

export function freeVerdictFor(
  style: Pick<RoomStyle, 'level' | 'decor'>,
  itemId: string,
  variant: string | null,
  at: FreeAt,
  options: { moving?: string | null } = {},
): Verdict {
  const item = itemOf(itemId);
  if (!item) return no('unknown', 'That is not in the shop.');
  const problem = freePlacementProblem(style, itemId, variant, at);
  if (problem === 'item_locked') return no('item_locked', `Opens at Level ${item.minLevel}.`);
  if (problem === 'wrong_slot') return no('wrong_kind', homeText(item));
  if (problem) return no('unknown', 'That does not fit here.');
  if (at.k === 'top' && at.on !== undefined && !isRoomSurface(at.on)) {
    const held = options.moving !== at.on && style.decor[at.on] !== undefined;
    if (!held) return no('needs_anchor', PLACE_TEXT.no_support);
  }
  if (!options.moving && Object.keys(style.decor).length >= MAX_DECOR)
    return no('full', 'There is no room for more decor.');
  return OK;
}

export function freeTurnChoices(itemId: string, kind: FreeKind): number[] {
  const item = itemOf(itemId);
  return item ? freeTurns(item, { k: kind }) : [0];
}
