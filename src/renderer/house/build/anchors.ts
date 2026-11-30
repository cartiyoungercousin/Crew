// upgrade anchors (Crew House C9)

import {
  TIER_IDS,
  connectorBlockRects,
  roomsOf,
  tierRank,
  type Blueprint,
  type BlueprintRoom,
  type TierId,
} from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { floorTemplateOf } from '@shared/home/floorTemplates';
import { rectsOverlap, type Rect } from '@shared/home/geometry';
import type { HomeView } from '@shared/home/ipc';
import { roomLabel } from '@shared/home/roomNames';
import { formatBeans } from '../../shared/beans/format';
import { TIER_NAMES } from './shop';

export type AnchorKind = 'tier' | 'room' | 'fitout' | 'decor';

export type AnchorTarget =
  | { kind: 'tier'; tier: TierId }
  | { kind: 'slot'; slotId: string; level: number }
  | { kind: 'decor'; level: number; roomId: string };

export interface UpgradeAnchor {
  id: string;
  kind: AnchorKind;
  level: number;
  x: number;
  z: number;
  // Height above that floor (a little above head height, under the ceiling).
  y: number;
  price: number | null;
  // The user can pay for it right now: the marker is bright; muted otherwise.
  affordable: boolean;
  chip: string | null;
  prompt: string;
  /** The panel option it opens */
  target: AnchorTarget;
}

const MARKER_HEIGHT = 2.0;
const MAX_DECOR = 3;
const LOT_FRONT_Z = 2.8;
const PATH_SIDE_M = 3.5;

let blueprintCache: Record<TierId, Blueprint> | null = null;
function blueprints(): Record<TierId, Blueprint> {
  blueprintCache ??= loadBlueprints();
  return blueprintCache;
}

export function anchorPrompt(kind: AnchorKind, name: string, price: number | null): string {
  switch (kind) {
    case 'tier':
      return `Upgrade (${formatBeans(price ?? 0)} Beans)`;
    case 'room':
      return `Add the ${name.toLowerCase()} (${formatBeans(price ?? 0)})`;
    case 'fitout':
      return `Fit out floor (${formatBeans(price ?? 0)})`;
    case 'decor':
      return 'Furnish this room';
  }
}

function centre(r: Rect): { x: number; z: number } {
  return { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
}

export function openPoint(
  room: BlueprintRoom,
  bp: Blueprint,
  level: number,
): { x: number; z: number } {
  const r = room.rect;
  const w = r.maxX - r.minX;
  const d = r.maxZ - r.minZ;
  const blocks: Rect[] = bp.connectors.flatMap((c) => connectorBlockRects(c, level));
  const grow = (b: Rect): Rect => ({
    minX: b.minX - 1,
    maxX: b.maxX + 1,
    minZ: b.minZ - 1,
    maxZ: b.maxZ + 1,
  });
  const free = (p: { x: number; z: number }): boolean =>
    !blocks.some((b) =>
      rectsOverlap(grow(b), { minX: p.x - 0.5, maxX: p.x + 0.5, minZ: p.z - 0.5, maxZ: p.z + 0.5 }),
    );
  const candidates = [
    centre(r),
    { x: r.minX + w * 0.2, z: r.minZ + d * 0.5 },
    { x: r.maxX - w * 0.15, z: r.minZ + d * 0.5 },
    { x: r.minX + w * 0.5, z: r.minZ + d * 0.88 },
    { x: r.minX + w * 0.5, z: r.minZ + d * 0.1 },
  ];
  return candidates.find(free) ?? (candidates[1] as { x: number; z: number });
}

type View = Pick<HomeView, 'tier' | 'blueprint' | 'layout' | 'wallet' | 'expansions'>;

/** Every place the house can grow, with where it is, what it says and whether it can be afforded */
export function upgradeAnchors(view: View): UpgradeAnchor[] {
  const out: UpgradeAnchor[] = [];
  const beans = view.wallet.beans;
  const bp = view.blueprint;

  // the next tier, on the front lawn beside the path to the door (never on the path)
  const next = TIER_IDS.find((t) => tierRank(t) === tierRank(view.tier) + 1);
  if (next) {
    const price = blueprints()[next].price;
    out.push({
      id: `tier:${next}`,
      kind: 'tier',
      level: 0,
      x: bp.gate.at.x + PATH_SIDE_M,
      z: LOT_FRONT_Z,
      y: MARKER_HEIGHT,
      price,
      affordable: beans >= price,
      chip: formatBeans(price),
      prompt: anchorPrompt('tier', TIER_NAMES[next], price),
      target: { kind: 'tier', tier: next },
    });
  }

  // rooms and floors for sale
  const owned = new Set(view.layout.expansions);
  for (const slot of bp.expansionSlots) {
    if (owned.has(slot.id)) continue;
    const offer = view.expansions.find((e) => e.id === slot.id);
    const price = offer?.price ?? slot.price;
    if (slot.room) {
      const p = openPoint(slot.room, bp, slot.level);
      out.push({
        id: `room:${slot.id}`,
        kind: 'room',
        level: slot.level,
        x: p.x,
        z: p.z,
        y: MARKER_HEIGHT,
        price,
        affordable: beans >= price,
        chip: formatBeans(price),
        prompt: anchorPrompt('room', slot.room.name, price),
        target: { kind: 'slot', slotId: slot.id, level: slot.level },
      });
    } else if (slot.floorTemplate && floorTemplateOf(slot.floorTemplate)) {
      const hall = bp.floors
        .find((f) => f.level === slot.level)
        ?.rooms.find((r) => r.kind === 'hall');
      if (!hall) continue;
      const p = openPoint(hall, bp, slot.level);
      out.push({
        id: `fitout:${slot.id}`,
        kind: 'fitout',
        level: slot.level,
        x: p.x,
        z: p.z,
        y: MARKER_HEIGHT,
        price,
        affordable: beans >= price,
        chip: formatBeans(price),
        prompt: anchorPrompt('fitout', '', price),
        target: { kind: 'slot', slotId: slot.id, level: slot.level },
      });
    }
  }

  // empty rooms worth filling (a few, never a floor full of them)
  const bare = roomsOf(bp, view.layout.expansions).filter((room) => {
    if (['hall', 'yard', 'pool', 'terrace', 'garage', 'lobby'].includes(room.kind)) return false;
    const area = (room.rect.maxX - room.rect.minX) * (room.rect.maxZ - room.rect.minZ);
    const items = view.layout.rooms.find((r) => r.roomId === room.id)?.items.length ?? 0;
    return area >= 6 && items === 0;
  });
  for (const room of bare.slice(0, MAX_DECOR)) {
    const level =
      bp.floors.find((f) => f.rooms.some((r) => r.id === room.id))?.level ??
      view.blueprint.expansionSlots.find((s) => s.room?.id === room.id)?.level ??
      0;
    const p = centre(room.rect);
    out.push({
      id: `decor:${room.id}`,
      kind: 'decor',
      level,
      x: p.x,
      z: p.z,
      y: MARKER_HEIGHT - 0.3,
      price: null,
      affordable: true,
      chip: null,
      prompt: anchorPrompt('decor', roomLabel(room, view.layout.roomNames), null),
      target: { kind: 'decor', level, roomId: room.id },
    });
  }
  return out;
}

export type AnchorView =
  { mode: 'walk'; level: number; outside: boolean } | { mode: 'map'; focus: number | 'all' };

export function visibleAnchors(
  anchors: readonly UpgradeAnchor[],
  view: AnchorView,
): UpgradeAnchor[] {
  return anchors.filter((a) => {
    if (a.kind === 'tier') {
      return view.mode === 'walk'
        ? view.outside || view.level === 0
        : view.focus === 'all' || view.focus === 0;
    }
    if (view.mode === 'walk') return a.level === view.level && !view.outside;
    return view.focus !== 'all' && a.level === view.focus;
  });
}

// find an anchor by id (the panel opens on the option it names).
export function anchorById(
  anchors: readonly UpgradeAnchor[],
  id: string,
): UpgradeAnchor | undefined {
  return anchors.find((a) => a.id === id);
}
