import type { FloorTemplate } from '../house/moduleTable';
import { FLOOR_TEMPLATES } from '../house/moduleTable';
import { snap, type Rect } from './geometry';

export interface TemplateItem {
  itemId: string;
  fx: number;
  fz: number;
  rot: number;
  variant?: string;
}

export interface FloorTemplateDef {
  id: FloorTemplate;
  name: string;
  blurb: string;
  floorMat: string;
  wallMat: string;
  items: TemplateItem[];
}

export const FLOOR_TEMPLATE_DEFS: Readonly<Record<FloorTemplate, FloorTemplateDef>> = {
  office: {
    id: 'office',
    name: 'Office floor',
    blurb: 'More work seats, shelves, a lounge corner and plants.',
    floorMat: 'floorSlate',
    wallMat: 'wallPeriwinkle',
    items: [
      { itemId: 'benchDesk', fx: 0.16, fz: 0.2, rot: 90 },
      { itemId: 'benchDesk', fx: 0.16, fz: 0.44, rot: 90 },
      { itemId: 'desk', fx: 0.9, fz: 0.2, rot: 180 },
      { itemId: 'desk', fx: 0.9, fz: 0.325, rot: 180 },
      { itemId: 'desk', fx: 0.9, fz: 0.45, rot: 180 },
      // the bench desks' seats are on their east side, two to a bench, the chairs turned toward the
      // bench
      { itemId: 'chairDesk', fx: 0.22, fz: 0.17, rot: 270 },
      { itemId: 'chairDesk', fx: 0.22, fz: 0.23, rot: 270 },
      { itemId: 'chairDesk', fx: 0.22, fz: 0.41, rot: 270 },
      { itemId: 'chairDesk', fx: 0.22, fz: 0.47, rot: 270 },
      { itemId: 'chairDesk', fx: 0.84, fz: 0.2, rot: 90 },
      { itemId: 'chairDesk', fx: 0.84, fz: 0.325, rot: 90 },
      { itemId: 'chairDesk', fx: 0.84, fz: 0.45, rot: 90 },
      { itemId: 'bookcaseClosedWide', fx: 0.05, fz: 0.7, rot: 90 },
      { itemId: 'bookcaseOpen', fx: 0.05, fz: 0.82, rot: 90 },
      { itemId: 'loungeSofa', fx: 0.5, fz: 0.93, rot: 180 },
      { itemId: 'tableCoffee', fx: 0.5, fz: 0.86, rot: 0 },
      { itemId: 'rugRectangle', fx: 0.5, fz: 0.88, rot: 0 },
      { itemId: 'lampRoundFloor', fx: 0.34, fz: 0.93, rot: 0 },
      { itemId: 'pottedPlant', fx: 0.96, fz: 0.9, rot: 0 },
      { itemId: 'fiddleFig', fx: 0.04, fz: 0.94, rot: 0 },
      { itemId: 'plantStand', fx: 0.34, fz: 0.07, rot: 0 },
    ],
  },
  game: {
    id: 'game',
    name: 'Game floor',
    blurb: 'Ping-pong, a pool table, an arcade cabinet and a console corner.',
    floorMat: 'floorSlate',
    wallMat: 'wallSky',
    items: [
      { itemId: 'pingPongTable', fx: 0.14, fz: 0.26, rot: 90 },
      { itemId: 'poolTable', fx: 0.14, fz: 0.56, rot: 90 },
      { itemId: 'arcadeCabinet', fx: 0.96, fz: 0.18, rot: 270 },
      { itemId: 'arcadeCabinet', fx: 0.96, fz: 0.3, rot: 270 },
      { itemId: 'gameNook', fx: 0.88, fz: 0.52, rot: 270 },
      { itemId: 'loungeDesignSofa', fx: 0.5, fz: 0.93, rot: 180 },
      { itemId: 'tableCoffee', fx: 0.5, fz: 0.86, rot: 0 },
      { itemId: 'rugRound', fx: 0.14, fz: 0.4, rot: 0 },
      { itemId: 'lampSquareFloor', fx: 0.34, fz: 0.93, rot: 0 },
      { itemId: 'pottedPlant', fx: 0.04, fz: 0.94, rot: 0 },
    ],
  },
  garden: {
    id: 'garden',
    name: 'Sky garden',
    blurb: 'A calm floor of plants, a reading nook and benches among the green.',
    floorMat: 'floorSage',
    wallMat: 'wallMint',
    items: [
      { itemId: 'readingNook', fx: 0.16, fz: 0.55, rot: 90 },
      { itemId: 'fiddleFig', fx: 0.05, fz: 0.12, rot: 0 },
      { itemId: 'fiddleFig', fx: 0.05, fz: 0.3, rot: 0 },
      { itemId: 'fernBig', fx: 0.3, fz: 0.1, rot: 0 },
      { itemId: 'fernBig', fx: 0.3, fz: 0.34, rot: 0 },
      { itemId: 'cactusTall', fx: 0.95, fz: 0.12, rot: 0 },
      { itemId: 'pottedPlant', fx: 0.95, fz: 0.26, rot: 0 },
      { itemId: 'pottedPlant', fx: 0.95, fz: 0.4, rot: 0 },
      { itemId: 'plantStand', fx: 0.88, fz: 0.52, rot: 0 },
      { itemId: 'benchCushion', fx: 0.4, fz: 0.93, rot: 180 },
      { itemId: 'benchCushion', fx: 0.6, fz: 0.93, rot: 180 },
      { itemId: 'rugRound', fx: 0.5, fz: 0.88, rot: 0 },
      { itemId: 'loungeChair', fx: 0.86, fz: 0.88, rot: 180 },
      { itemId: 'fiddleFig', fx: 0.04, fz: 0.94, rot: 0 },
    ],
  },
  residential: {
    id: 'residential',
    name: 'Residential floor',
    blurb: 'Beds and bedside lamps, a sofa and a rug: somewhere to actually live.',
    floorMat: 'floorBirch',
    wallMat: 'wallButter',
    items: [
      { itemId: 'bedDouble', fx: 0.14, fz: 0.18, rot: 90 },
      { itemId: 'bedSingle', fx: 0.14, fz: 0.42, rot: 90 },
      { itemId: 'bedSingle', fx: 0.9, fz: 0.2, rot: 270 },
      { itemId: 'lampSquareFloor', fx: 0.05, fz: 0.3, rot: 90 },
      { itemId: 'cabinetBedDrawer', fx: 0.05, fz: 0.56, rot: 90 },
      { itemId: 'loungeSofa', fx: 0.5, fz: 0.93, rot: 180 },
      { itemId: 'tableCoffee', fx: 0.5, fz: 0.86, rot: 0 },
      { itemId: 'rugRectangle', fx: 0.5, fz: 0.89, rot: 0 },
      { itemId: 'lampRoundFloor', fx: 0.32, fz: 0.93, rot: 0 },
      { itemId: 'bookcaseOpenLow', fx: 0.95, fz: 0.46, rot: 270 },
      { itemId: 'pottedPlant', fx: 0.96, fz: 0.9, rot: 0 },
    ],
  },
  gym: {
    id: 'gym',
    name: 'Gym',
    blurb: 'Mats, benches, mirrors and water breaks for a quick reset.',
    floorMat: 'floorSlate',
    wallMat: 'wallCream',
    items: [
      { itemId: 'rugRectangle', fx: 0.14, fz: 0.2, rot: 90 },
      { itemId: 'rugRectangle', fx: 0.14, fz: 0.4, rot: 90 },
      { itemId: 'rugRectangle', fx: 0.88, fz: 0.2, rot: 90 },
      { itemId: 'rugRectangle', fx: 0.88, fz: 0.4, rot: 90 },
      { itemId: 'benchCushion', fx: 0.34, fz: 0.93, rot: 180 },
      { itemId: 'benchCushion', fx: 0.5, fz: 0.93, rot: 180 },
      { itemId: 'benchCushion', fx: 0.66, fz: 0.93, rot: 180 },
      { itemId: 'stoolBar', fx: 0.05, fz: 0.62, rot: 0 },
      { itemId: 'stoolBar', fx: 0.05, fz: 0.72, rot: 0 },
      { itemId: 'cactusTall', fx: 0.96, fz: 0.62, rot: 0 },
      { itemId: 'pottedPlant', fx: 0.96, fz: 0.9, rot: 0 },
      { itemId: 'plantStand', fx: 0.34, fz: 0.07, rot: 0 },
    ],
  },
};

export function floorTemplateOf(id: string): FloorTemplateDef | null {
  return (FLOOR_TEMPLATES as readonly string[]).includes(id)
    ? FLOOR_TEMPLATE_DEFS[id as FloorTemplate]
    : null;
}

export function templatePoint(item: TemplateItem, rect: Rect): { x: number; z: number } {
  return {
    x: snap(rect.minX + item.fx * (rect.maxX - rect.minX)),
    z: snap(rect.minZ + item.fz * (rect.maxZ - rect.minZ)),
  };
}
