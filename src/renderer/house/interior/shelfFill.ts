// What stands on the open shelves of the house (tested: every group stays inside its bay)

import type { RoomKind } from '@shared/home/blueprint';
import type { Parts } from './pieces';
import { BOOK_SETS, GROUPS, LEATHER, type ShelfGroup } from './shelfGroups';

export interface Board {
  y: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** how tall a thing may stand on it */
  clear: number;
  top?: boolean;
}

const rows = (
  ys: readonly number[],
  x: number,
  z0: number,
  z1: number,
  clear: number,
  more: Partial<Board> = {},
): Board[] => ys.map((y) => ({ y, x0: -x, x1: x, z0, z1, clear, ...more }));

export const SHELVES: Readonly<Record<string, readonly Board[]>> = {
  bookcaseOpen: rows([0.25, 0.71, 1.18], 0.31, -0.15, 0.19, 0.38),
  bookcaseOpenLow: rows([0.26], 0.31, -0.18, 0.19, 0.4),
  bookcaseClosedWide: [
    ...rows([0.13, 0.58, 1.03], 0.67, -0.19, 0.19, 0.37),
    ...rows([1.48], 0.62, -0.15, 0.15, 0.26, { top: true }),
  ],
  cabinetTelevision: [
    { y: 0.14, x0: -0.6, x1: -0.05, z0: -0.13, z1: 0.15, clear: 0.13 },
    { y: 0.14, x0: 0.05, x1: 0.6, z0: -0.13, z1: 0.15, clear: 0.13 },
  ],
};

export const SHELF_THEMES = [
  'reading',
  'office',
  'scholar',
  'workshop',
  'cellar',
  'kitchen',
  'kids',
  'sport',
  'games',
  'music',
  'media',
] as const;
export type ShelfTheme = (typeof SHELF_THEMES)[number];

/** What a room keeps on its shelves, by its kind and by what the blueprint calls it */
export function shelfTheme(
  room: { id: string; name: string; kind: RoomKind; seed?: string },
  itemId = '',
): ShelfTheme {
  if (itemId === 'cabinetTelevision') return 'media';
  const tag = `${room.id} ${room.name}`.toLowerCase();
  const castle = (room.seed ?? '').startsWith('castle:');
  if (/music|listening/.test(tag)) return 'music';
  if (/wine|cellar/.test(tag)) return 'cellar';
  if (room.kind === 'garage' || /workshop|smithy/.test(tag)) return 'workshop';
  if (room.kind === 'kitchen' || room.kind === 'nook') return 'kitchen';
  if (/dining|poolhouse/.test(tag)) return 'kitchen';
  if (room.kind === 'gym' || /spa|sauna/.test(tag)) return 'sport';
  if (/kid|child|play/.test(tag)) return 'kids';
  if (room.kind === 'game' || /arcade|card/.test(tag)) return 'games';
  if (room.kind === 'office' || room.kind === 'work' || room.kind === 'meeting')
    return castle || /study|library|reading/.test(tag) ? 'scholar' : 'office';
  if (/work ?room|office/.test(tag)) return castle ? 'scholar' : 'office';
  return castle && /library|observ|star/.test(tag) ? 'scholar' : 'reading';
}

/** A small repeatable random source (0 to 1) */
function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const THEMES: Readonly<Record<ShelfTheme, { main: string[]; rest: string[]; top: string[] }>> = {
  reading: {
    main: ['bookRow', 'bookStack', 'bookRow'],
    rest: ['plant', 'photo', 'vase', 'paintBox', 'clock', 'bookStack'],
    top: ['plant', 'bookStack', 'vase', 'basket'],
  },
  office: {
    main: ['binders', 'cardBox', 'bookRow', 'binders'],
    rest: ['trays', 'plant', 'photo', 'bookStack', 'clock', 'cardBox'],
    top: ['cardBox', 'plant', 'trays'],
  },
  scholar: {
    main: ['bookRow', 'scrolls', 'bookRow', 'bookStack'],
    rest: ['globe', 'candle', 'clock', 'vase', 'scrolls', 'paintBox', 'photo', 'vials'],
    top: ['globe', 'bookStack', 'scrolls', 'candle'],
  },
  workshop: {
    main: ['bins', 'tins', 'cardBox', 'jars'],
    rest: ['toolbox', 'tins', 'jars', 'bookStack'],
    top: ['toolbox', 'cardBox', 'tins'],
  },
  cellar: {
    main: ['bottles', 'bottlePile', 'bottles'],
    rest: ['crate', 'jars', 'basket', 'bottlePile'],
    top: ['crate', 'basket'],
  },
  kitchen: {
    main: ['plates', 'jars', 'cups', 'bookRow'],
    rest: ['basket', 'vase', 'plant', 'jars', 'bottles'],
    top: ['basket', 'vase'],
  },
  kids: {
    main: ['bookRow', 'blocks', 'paintBox', 'gameBoxes'],
    rest: ['teddy', 'ball', 'car', 'blocks', 'photo'],
    top: ['teddy', 'ball'],
  },
  sport: {
    main: ['towels', 'flasks', 'towels'],
    rest: ['kettlebell', 'plant', 'basket', 'trophy'],
    top: ['towels', 'flasks'],
  },
  games: {
    main: ['gameBoxes', 'bookRow', 'gameBoxes'],
    rest: ['trophy', 'plant', 'photo', 'paintBox', 'trophy'],
    top: ['trophy', 'gameBoxes'],
  },
  music: {
    main: ['records', 'bookRow', 'records'],
    rest: ['plant', 'photo', 'paintBox', 'trophy'],
    top: ['plant', 'paintBox'],
  },
  media: { main: ['cases', 'deck'], rest: ['cases'], top: [] },
};

export interface PlacedGroup {
  board: Board;
  group: string;
  // Its left end and its width along the board.
  x: number;
  w: number;
}

// Which group stands where on every board of a case
export function planShelf(itemId: string, theme: ShelfTheme, seed: number): PlacedGroup[] {
  const boards = SHELVES[itemId] ?? [];
  const r = rngOf(seed * 7919 + 17);
  const set = THEMES[theme];
  const out: PlacedGroup[] = [];
  const once = new Set<string>();
  const of = (name: string): ShelfGroup => GROUPS[name] as ShelfGroup;
  let before: string;
  const start = Math.floor(r() * set.main.length);
  boards.forEach((b, bi) => {
    if (b.top && r() < 0.25) return;
    const room = b.x1 - b.x0;
    before = '';
    // (the end a board is filled from changes, so the gap at its other end does too)
    const flip = r() < 0.5;
    let x = b.top ? r() * room * 0.45 : r() * 0.02;
    let accents = 0;
    const most = b.top ? 1 + Math.floor(r() * 2) : 9;
    const fits = (name: string): boolean =>
      of(name).w[0] <= room - x && of(name).h <= b.clear && !once.has(name) && name !== before;
    for (let k = 0; k < most; k++) {
      const accent =
        k > 0 && accents < Math.max(1, Math.round(room / 0.65)) && (k === 1 || r() < 0.5);
      const names = (
        b.top
          ? set.top
          : k === 0
            ? [set.main[(start + bi) % set.main.length] as string]
            : accent
              ? set.rest
              : set.main
      ).filter(fits);
      let name: string | undefined = names[Math.floor(r() * names.length)];
      if (!name && !b.top) {
        // the end of the board: the first thing small enough, or a gap
        if (k > 0 && r() < 0.4) break;
        name = [...set.rest, ...set.main].find(fits);
      }
      if (!name) break;
      const g = of(name);
      const w = Math.min(g.w[0] + r() * (g.w[1] - g.w[0]), room - x);
      out.push({ board: b, group: name, x: flip ? b.x1 - x - w : b.x0 + x, w });
      if (g.once) once.add(name);
      if (set.rest.includes(name)) accents++;
      before = name;
      x += w + 0.015 + r() * 0.05;
    }
  });
  return out;
}

export function fillShelf(p: Parts, itemId: string, theme: ShelfTheme, seed: number): void {
  const r = rngOf(seed * 104729 + 3);
  // a case keeps to one set of book colours, so a wall of books reads as a collection and not as
  // confetti
  const sets = theme === 'scholar' ? LEATHER : BOOK_SETS;
  const books = sets[Math.floor(r() * sets.length)] as readonly string[];
  for (const q of planShelf(itemId, theme, seed)) {
    const b = q.board;
    const slot = { p, x: q.x, y: b.y, front: b.z1, deep: b.z1 - b.z0, clear: b.clear, r, books };
    (GROUPS[q.group] as ShelfGroup).draw(slot, q.w);
  }
}
