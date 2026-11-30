// Test fixtures for the home schemas.

import shipped from '../../../assets/catalog/catalog.json';
import type { Blueprint, BlueprintRoom } from './blueprint';
import type { CatalogItem } from './catalog';
import type { HomeLayout, PlacedItem } from './layout';

export const flatRoom: BlueprintRoom = {
  id: 'work',
  name: 'Office',
  kind: 'work',
  rect: { minX: 0, maxX: 12.25, minZ: 0, maxZ: 12.5 },
  floorMat: 'floorParquet',
  wallMat: 'wallCream',
};

export const flatBlueprint: Blueprint = {
  schema: 2,
  tier: 'cottage',
  name: 'Flat',
  price: 0,
  style: 'cottage',
  lot: { w: 40, d: 48 },
  floors: [
    {
      level: 0,
      kind: 'fitted',
      rooms: [flatRoom],
      doors: [
        {
          id: 'front',
          rooms: ['work', 'outside'],
          axis: 'z',
          at: 0,
          center: 1.5,
          width: 1,
          module: 'd100',
        },
      ],
      windows: [
        { id: 'w1', roomId: 'work', axis: 'x', at: 0, center: 5.5, width: 2, module: 'w200' },
      ],
    },
  ],
  connectors: [],
  roofs: [],
  entrance: { roomId: 'work', at: { x: 1.5, z: 0.8 } },
  gate: { at: { x: 1.5, z: 0 } },
  workSeats: 8,
  starter: Array.from({ length: 8 }, (_, i) => ({
    key: `desk-${i + 1}`,
    itemId: 'desk',
    roomId: 'work',
    x: 2.5 + (i % 4) * 1.25,
    z: 4 + Math.floor(i / 4) * 2.5,
    rot: 0,
  })),
  expansionSlots: [
    {
      id: 'nook',
      level: 0,
      price: 800,
      room: {
        id: 'nook',
        name: 'Nook',
        kind: 'nook',
        rect: { minX: 12.25, maxX: 16.25, minZ: 0, maxZ: 5 },
        floorMat: 'floorParquet',
        wallMat: 'wallCream',
      },
      door: {
        id: 'nook-door',
        rooms: ['work', 'nook'],
        axis: 'x',
        at: 12.25,
        center: 2.5,
        width: 1,
        module: 'd100',
      },
    },
  ],
  unlocks: [],
};

export const twoRoomBlueprint: Blueprint = {
  ...flatBlueprint,
  tier: 'house',
  style: 'house',
  name: 'Two rooms',
  price: 1500,
  floors: [
    {
      level: 0,
      kind: 'fitted',
      rooms: [
        flatRoom,
        {
          id: 'lounge',
          name: 'Lounge',
          kind: 'lounge',
          rect: { minX: 12.25, maxX: 18.25, minZ: 0, maxZ: 12.5 },
          floorMat: 'floorParquet',
          wallMat: 'wallSage',
        },
      ],
      doors: [
        {
          id: 'front',
          rooms: ['work', 'outside'],
          axis: 'z',
          at: 0,
          center: 1.5,
          width: 1,
          module: 'd100',
        },
        {
          id: 'inner',
          rooms: ['work', 'lounge'],
          axis: 'x',
          at: 12.25,
          center: 6,
          width: 1,
          module: 'd100',
        },
      ],
      windows: [],
    },
  ],
  expansionSlots: [],
  unlocks: ['rugs', 'lamps'],
};

const base = {
  schema: 2 as const,
  variants: [],
  tierUnlock: 'cottage' as const,
  tags: [],
  thumbnail: 'ui/catalog/x',
  license: 'CC0-1.0',
  walkable: false,
};

const fixtureItems: CatalogItem[] = [
  {
    ...base,
    id: 'desk',
    name: 'Desk',
    category: 'desk',
    price: { currency: 'beans', amount: 150 },
    comfort: 0,
    def: 'desk',
    footprint: { w: 0.9, d: 1.8 },
    height: 0.6,
    placeOn: 'floor',
    workSpot: { seats: 1 },
  },
  {
    ...base,
    id: 'sofa',
    name: 'Sofa',
    category: 'seating',
    price: { currency: 'beans', amount: 400 },
    comfort: 20,
    def: 'loungeSofa',
    footprint: { w: 1.8, d: 0.8 },
    height: 0.8,
    placeOn: 'floor',
  },
  {
    ...base,
    id: 'plant',
    name: 'Plant',
    category: 'plant',
    price: { currency: 'beans', amount: 40 },
    comfort: 8,
    def: 'pottedPlant',
    footprint: { w: 0.4, d: 0.4 },
    height: 0.9,
    placeOn: 'floor',
  },
  {
    ...base,
    id: 'rug',
    name: 'Rug',
    category: 'rug',
    price: { currency: 'beans', amount: 120 },
    comfort: 10,
    def: 'rugRound',
    footprint: { w: 2, d: 2 },
    height: 0.01,
    placeOn: 'floor',
    walkable: true,
  },
  {
    ...base,
    id: 'art',
    name: 'Wall art',
    category: 'decor',
    price: { currency: 'beans', amount: 30 },
    comfort: 5,
    def: null,
    footprint: { w: 0.6, d: 0.05 },
    height: 0.5,
    placeOn: 'wall',
  },
  {
    ...base,
    id: 'books',
    name: 'Books',
    category: 'decor',
    price: { currency: 'beans', amount: 20 },
    comfort: 3,
    def: 'books',
    footprint: null,
    height: 0.2,
    placeOn: 'surface',
  },
  {
    ...base,
    id: 'pool',
    name: 'Pool table',
    category: 'station',
    price: { currency: 'beans', amount: 700 },
    comfort: 15,
    def: 'poolTable',
    footprint: { w: 2.2, d: 1.2 },
    height: 0.8,
    placeOn: 'floor',
    activity: 'pool',
    tierUnlock: 'house',
    maxPerHome: 1,
  },
  // The real ids and footprints the shipped blueprints' starter furnishing uses
  {
    ...base,
    id: 'loungeSofa',
    name: 'Lounge sofa',
    category: 'seating',
    price: { currency: 'beans', amount: 360 },
    comfort: 20,
    def: 'loungeSofa',
    footprint: { w: 1.6, d: 0.75 },
    height: 0.8,
    placeOn: 'floor',
    rest: 'sofa',
  },
  {
    ...base,
    id: 'pottedPlant',
    name: 'Potted plant',
    category: 'plant',
    price: { currency: 'beans', amount: 40 },
    comfort: 8,
    def: 'pottedPlant',
    footprint: { w: 0.5, d: 0.5 },
    height: 0.9,
    placeOn: 'floor',
  },
  {
    ...base,
    id: 'rugRound',
    name: 'Round rug',
    category: 'rug',
    price: { currency: 'beans', amount: 180 },
    comfort: 10,
    def: 'rugRound',
    footprint: { w: 3.5, d: 3.5 },
    height: 0.01,
    placeOn: 'floor',
    walkable: true,
  },
  {
    ...base,
    id: 'table',
    name: 'Table',
    category: 'table',
    price: { currency: 'beans', amount: 160 },
    comfort: 4,
    def: 'table',
    footprint: { w: 1.25, d: 0.75 },
    height: 0.7,
    placeOn: 'floor',
  },
  {
    ...base,
    id: 'kitchenTable',
    name: 'Kitchen table',
    category: 'table',
    price: { currency: 'beans', amount: 300 },
    comfort: 6,
    def: 'tableLong',
    footprint: { w: 2, d: 1 },
    height: 0.75,
    placeOn: 'floor',
    workSpot: { seats: 4 },
  },
  {
    ...base,
    id: 'bed',
    name: 'Bed',
    category: 'seating',
    price: { currency: 'beans', amount: 520 },
    comfort: 25,
    def: 'bedDouble',
    footprint: { w: 1.75, d: 2.25 },
    height: 0.6,
    placeOn: 'floor',
    rest: 'bed',
    tierUnlock: 'house',
  },
  {
    ...base,
    id: 'coffeeChat',
    name: 'Coffee corner',
    category: 'station',
    price: { currency: 'beans', amount: 200 },
    comfort: 5,
    def: 'kitchenBar',
    footprint: { w: 1.5, d: 0.5 },
    height: 1,
    placeOn: 'floor',
    activity: 'coffeeChat',
  },
];

export const catalogItems: CatalogItem[] = [
  ...fixtureItems,
  ...(shipped.items as unknown as CatalogItem[]).filter(
    (i) => !fixtureItems.some((f) => f.id === i.id),
  ),
];

export const lookup = (id: string): CatalogItem | undefined =>
  catalogItems.find((c) => c.id === id);

let n = 0;
export function placed(
  itemId: string,
  x: number,
  z: number,
  extra: Partial<PlacedItem> = {},
): PlacedItem {
  n++;
  return { uid: `u${n}`, itemId, roomId: 'work', x, z, rot: 0, variant: null, ...extra };
}

export function starterLayout(): HomeLayout {
  return {
    schema: 2,
    tier: 'cottage',
    expansions: [],
    revision: 0,
    rooms: [
      {
        roomId: 'work',
        floorMat: null,
        wallMat: null,
        items: [
          placed('desk', 2.5, 3, { uid: 'desk-a' }),
          placed('desk', 2.5, 5.5, { uid: 'desk-b' }),
          placed('rug', 6, 3.5, { uid: 'rug' }),
          placed('sofa', 2, 11.5, { uid: 'sofa' }),
          placed('plant', 0.5, 12, { uid: 'plant-1' }),
          placed('art', 0, 8, { uid: 'art-1', rot: 90, mountY: 1.5 }),
          placed('books', 2.5, 3.25, { uid: 'books', on: 'desk-a' }),
        ],
      },
    ],
  };
}
