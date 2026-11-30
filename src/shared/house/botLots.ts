// What stands on each bot lot besides the house (Crew House bot street)

import { lotToWorld, type BotOccupant, type Lot } from './neighborhood';
import type { StreetPiece } from './streetscape';
import { PEBBLE_DRIVEWAY } from '../home/bots';

const r2 = (v: number): number => Math.round(v * 100) / 100;

interface Piece {
  kind: StreetPiece['kind'];
  id: string;
  role: StreetPiece['role'];
  x: number;
  z: number;
  /** Degrees, lot-local (0 faces +z) */
  yaw: number;
  variant?: string;
}

const item = (
  id: string,
  role: StreetPiece['role'],
  x: number,
  z: number,
  yaw: number,
  variant?: string,
): Piece => ({ kind: 'item', id, role, x, z, yaw, ...(variant ? { variant } : {}) });

/** The basketball hoop at Pebble's */
export const PEBBLE_HOOP = { x: 31, z: 9, rot: 270 } as const;
export function hoopRim(): { x: number; y: number; z: number } {
  // rebound point (0.04, 0.585) in the item's frame, 2.3 m up; local +z points to -x at rot 270
  const yaw = (PEBBLE_HOOP.rot * Math.PI) / 180;
  const lx = 0.04;
  const lz = 0.585;
  return {
    x: r2(PEBBLE_HOOP.x + lx * Math.cos(yaw) + lz * Math.sin(yaw)),
    y: 2.3,
    z: r2(PEBBLE_HOOP.z - lx * Math.sin(yaw) + lz * Math.cos(yaw)),
  };
}

export const CORAL_DECK = {
  loungers: [
    { x: 33.4, z: 7, rot: 0 },
    { x: 36.2, z: 7, rot: 0 },
  ],
  parasol: { x: 34.8, z: 10.2 },
  poles: [
    { x: 31.2, z: 3.4 },
    { x: 35.2, z: 3.4 },
    { x: 39.2, z: 3.4 },
  ],
  rect: { minX: 30.5, maxX: 39.6, minZ: 2.5, maxZ: 12 },
} as const;

// A lounger's lying spot in the lot frame: where a person's body goes and the way it faces
// (radians).
export function loungerSlot(l: { x: number; z: number; rot: number }): {
  x: number;
  z: number;
  yaw: number;
} {
  const yaw = (l.rot * Math.PI) / 180;
  const lx = -0.18;
  const lz = -0.1206;
  return {
    x: r2(l.x + lx * Math.cos(yaw) + lz * Math.sin(yaw)),
    z: r2(l.z - lx * Math.sin(yaw) + lz * Math.cos(yaw)),
    yaw,
  };
}

export function botPieces(bot: Pick<BotOccupant, 'botId'>): Piece[] {
  const out: Piece[] = [];
  switch (bot.botId) {
    case 'bramble': {
      // the overgrown front hedge: bushes of two kinds jammed together, no two turned the same way
      const row: [string, number, number, number][] = [
        ['bushLarge', 2.8, 2.7, 20],
        ['bushLarge', 4.7, 3.1, 200],
        ['bushFlowers', 6.6, 2.6, 95],
        ['bushLarge', 8.6, 3.2, 300],
        ['bushLarge', 10.4, 2.7, 150],
        ['bushFlowers', 12.2, 3.1, 40],
        ['bushLarge', 27.4, 2.9, 260],
        ['bushFlowers', 29.4, 2.5, 10],
        ['bushLarge', 31.3, 3.2, 130],
        ['bushLarge', 33.3, 2.8, 330],
        ['bushFlowers', 35.2, 3.1, 75],
      ];
      for (const [id, x, z, yaw] of row) out.push(item(id, 'bush', x, z, yaw));
      // weeds in the lawn, a flower bed Fern waters
      for (const [x, z, yaw] of [
        [14.4, 4.8, 30],
        [25.8, 5.1, 200],
        [12.6, 16.6, 110],
        [27.6, 15.2, 250],
        [8.4, 16, 330],
        [33.2, 12.4, 60],
      ] as const)
        out.push(item('fernBig', 'weeds', x, z, yaw));
      for (const [x, z, yaw] of [
        [7.4, 11.5, 0],
        [7.4, 13.1, 20],
        [11.6, 9.6, 340],
      ] as const)
        out.push(item('flowerPatch', 'weeds', x, z, yaw));
      break;
    }
    case 'pebble': {
      for (let k = 0; k < 4; k++)
        out.push({
          kind: 'module',
          id: 'driveway3',
          role: 'driveway',
          x: (PEBBLE_DRIVEWAY.x0 + PEBBLE_DRIVEWAY.x1) / 2,
          z: 1.5 + 3 * k,
          yaw: 0,
        });
      // nose toward the street, in the driveway
      out.push(item('carSportsSedan', 'car', 8.5, 7.1, 180));
      out.push(
        item('basketballHoop', 'hoop', PEBBLE_HOOP.x, PEBBLE_HOOP.z, PEBBLE_HOOP.rot, 'sky'),
      );
      out.push(item('pottedPlant', 'weeds', 17.2, 5.2, 0));
      out.push(item('pottedPlant', 'weeds', 10.8, 5.0, 0));
      break;
    }
    case 'coral': {
      for (const l of CORAL_DECK.loungers)
        out.push(item('poolLounger', 'lounger', l.x, l.z, l.rot, 'butter'));
      out.push(
        item('poolUmbrella', 'umbrella', CORAL_DECK.parasol.x, CORAL_DECK.parasol.z, 0, 'sky'),
      );
      out.push(item('pottedPlant', 'weeds', 38.4, 8.4, 0));
      out.push(item('pottedPlant', 'weeds', 31.4, 9.4, 0));
      break;
    }
    case 'summit': {
      out.push(item('pottedPlant', 'weeds', 18.4, 4.8, 0));
      out.push(item('pottedPlant', 'weeds', 23.6, 4.9, 0));
      out.push(item('parkBench', 'bench', 29.6, 4.6, 180, 'sky'));
      out.push(item('carLuxurySuv', 'car', 34, 8.4, 180));
      break;
    }
  }
  return out;
}

export function botLotPieces(lot: Lot, bot: BotOccupant): StreetPiece[] {
  return botPieces(bot).map((p) => {
    const w = lotToWorld(lot, { x: p.x, z: p.z });
    return {
      kind: p.kind,
      id: p.id,
      role: p.role,
      x: r2(w.x),
      z: r2(w.z),
      yaw: (((lot.yaw + p.yaw) % 360) + 360) % 360,
      lot: lot.id,
      ...(p.variant ? { variant: p.variant } : {}),
    };
  });
}

// Rectangles (lot-local) where the lot's random trees must not stand.
export function botZones(bot: Pick<BotOccupant, 'botId'>): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}[] {
  switch (bot.botId) {
    case 'pebble':
      return [
        { minX: PEBBLE_DRIVEWAY.x0, maxX: PEBBLE_DRIVEWAY.x1, minZ: 0, maxZ: 13 },
        { minX: 27, maxX: 35, minZ: 6, maxZ: 12 },
      ];
    case 'coral':
      return [{ ...CORAL_DECK.rect }];
    case 'summit':
      return [{ minX: 28, maxX: 38, minZ: 3, maxZ: 11 }];
    default:
      return [];
  }
}

export type PropKind = 'bin' | 'ball' | 'gnome' | 'chair' | 'cone' | 'bike';

export interface BotPropDef {
  id: string;
  kind: PropKind;
  x: number;
  z: number;
  yaw: number;
}

export function botProps(botId: string): BotPropDef[] {
  const p = (id: string, kind: PropKind, x: number, z: number, yaw = 0): BotPropDef => ({
    id: `${botId}-${id}`,
    kind,
    x,
    z,
    yaw,
  });
  switch (botId) {
    case 'bramble':
      return [
        p('bike', 'bike', 30.2, 6.2, 70),
        p('bin1', 'bin', 12.6, 3.9),
        p('bin2', 'bin', 13.5, 4.3),
        p('gnome', 'gnome', 17.6, 4.2, 200),
        p('chair', 'chair', 6.2, 8.2, 40),
        p('ball', 'ball', 20.6, 3.4),
      ];
    case 'pebble':
      return [
        p('ball1', 'ball', 27.4, 10.2),
        p('ball2', 'ball', 27.0, 7.7),
        p('bin1', 'bin', 13.2, 4.4),
        p('bin2', 'bin', 14.1, 4.7),
        p('cone1', 'cone', 6.2, 3.0),
        p('cone2', 'cone', 11.0, 3.0),
        p('gnome', 'gnome', 22, 4.6, 160),
      ];
    case 'coral':
      return [
        p('ball', 'ball', 37.6, 5.0),
        p('chair', 'chair', 31.6, 11.2, 250),
        p('gnome', 'gnome', 15, 4.6, 190),
        p('bin1', 'bin', 9.6, 4.1),
        p('cone', 'cone', 29.6, 2.6),
      ];
    case 'summit':
      return [
        p('cone1', 'cone', 26.6, 3.0),
        p('cone2', 'cone', 17.0, 3.0),
        p('bin1', 'bin', 15.8, 4.6),
        p('bin2', 'bin', 16.7, 4.8),
        p('gnome', 'gnome', 28.4, 3.6, 170),
      ];
    default:
      return [];
  }
}
