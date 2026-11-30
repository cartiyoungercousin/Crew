import { loadBlueprints } from '@shared/home/blueprints';
import {
  connectorBlockRects,
  doorsOf,
  fixturesAt,
  roomsOf,
  windowsOf,
  type TierId,
} from '@shared/home/blueprint';
import type { HomeLayout } from '@shared/home/layout';
import { catalogLookup } from '../data/houseCatalog';
import { planItems } from '../world/plan';
import type { DressBlock, DressItem, DressOpening, DressRoom } from './dressPlan';

export function dressInputs(
  tier: TierId,
  // A saved layout to dress instead of the blueprint's starter (a home after upgrades or moves).
  saved?: HomeLayout,
): {
  rooms: DressRoom[];
  items: DressItem[];
  openings: DressOpening[];
  blocks: DressBlock[];
} {
  const bp = loadBlueprints()[tier];
  // the blueprint's own starter furnishing (what a new home of that tier gets)
  const layout: HomeLayout = saved ?? {
    schema: 2,
    tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: bp.starter
        .filter((e) => e.roomId === r.id)
        .map((e) => ({
          uid: e.key,
          itemId: e.itemId,
          roomId: e.roomId,
          x: e.x,
          z: e.z,
          rot: e.rot,
          variant: null,
        })),
    })),
  };
  const expansions = saved?.expansions ?? [];
  const levels = [...new Set(bp.floors.map((f) => f.level))];
  const rooms: DressRoom[] = [];
  const openings: DressOpening[] = [];
  const blocks: DressBlock[] = [];
  for (const level of levels) {
    for (const r of roomsOf(bp, expansions, level))
      rooms.push({
        id: r.id,
        name: r.name,
        kind: r.kind,
        level,
        rect: r.rect,
        seed: `${tier}:${level}:${r.id}`,
      });
    for (const d of doorsOf(bp, expansions, level))
      openings.push({
        level,
        axis: d.axis,
        at: d.at,
        center: d.center,
        width: d.width,
        kind: 'door',
      });
    for (const w of windowsOf(bp, level))
      openings.push({
        level,
        axis: w.axis,
        at: w.at,
        center: w.center,
        width: w.width,
        kind: 'window',
      });
    for (const c of bp.connectors)
      for (const rect of connectorBlockRects(c, level)) blocks.push({ level, rect });
    for (const f of fixturesAt(bp, level)) blocks.push({ level, rect: f.rect });
  }
  const items: DressItem[] = planItems(bp, layout, catalogLookup, expansions).map((p) => ({
    uid: p.item.uid,
    itemId: p.cat.id,
    category: p.cat.category,
    roomId: p.item.roomId,
    level: p.level,
    x: p.x,
    z: p.z,
    yaw: p.yaw,
    w: p.cat.footprint?.w ?? 0.4,
    d: p.cat.footprint?.d ?? 0.4,
    dx: p.cat.footprint?.dx ?? 0,
    dz: p.cat.footprint?.dz ?? 0,
    height: p.cat.height,
    placeOn: p.cat.placeOn,
    work: !!p.cat.workSpot,
  }));
  return { rooms, items, openings, blocks };
}
