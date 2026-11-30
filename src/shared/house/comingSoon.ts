// "Coming soon: friends' houses" (Crew House street)

import { LOT } from '../home/blueprint';
import type { Vec2 } from '../home/geometry';
import { lotToWorld, type Lot, type Neighborhood } from './neighborhood';
import { gateXOf } from './streetscape';

export interface ComingSoonItem {
  id: 'visit' | 'agents' | 'rooms';
  title: string;
  body: string;
}

export const COMING_SOON = {
  // The panel's title.
  title: 'Friends’ houses are coming',
  lead: 'Crew is single-player for now. Next, your street fills up with people you know.',
  items: [
    {
      id: 'visit',
      title: 'Visit friends’ houses',
      body: 'Their house moves in next door. Walk over, ring the bell and look around, room by room.',
    },
    {
      id: 'agents',
      title: 'See their agents at work',
      body: 'Their crew at desks and on the sofa, shown only as working, waiting or idle. Never their code, chats or file names.',
    },
    {
      id: 'rooms',
      title: 'Shared rooms',
      body: 'Bring a teammate into a project room and watch the same agents together.',
    },
  ] satisfies ComingSoonItem[],
  // The honest line: what is real today.
  today:
    'Today the street is yours. The neighbours are bots (NPCs), not real people, and Crew sends nothing about your house anywhere.',
  notify: 'Notify me',
  notified: 'We’ll let you know',
  notifyOff: 'Stop',
  notifyNote:
    'Saved on this computer only. When an update brings friends’ houses, your street shows a note. No sign-up, nothing is sent.',
  notifyNoteOn:
    'Done. When an update of Crew brings friends’ houses, your street shows a note. Nothing was sent anywhere.',
  /** The one-time note after an update that brings friends' houses, for an user who asked to be told */
  announce: 'Friends’ houses are here: invite a friend from the empty lot’s mailbox.',
  // the street's pieces
  signTitle: 'COMING SOON',
  signLine: 'Visit friends’ houses',
  boardTitle: 'COMING SOON',
  boardLines: ['Visit friends’ houses', 'See their agents at work', 'Shared rooms'],
  boardPrompt: 'Read the notice board',
  lanePrompt: 'Read the sign',
  laneBanner: 'FRIENDS’ STREETS',
  laneSub: 'coming soon',
  plotSign: 'A friend’s house',
  plotSub: 'coming soon',
  mailboxTitle: 'Coming soon',
  mailboxLine: 'A friend’s house',
  // the Neighborhood panel and the empty lot
  emptyLot: 'Kept for a friend: friends’ houses are coming soon.',
  neighborhoodBlurb:
    'Bot neighbours (NPCs, not real people) keep the street lively for now. Friends’ houses are coming soon: a friend’s house will take over a bot’s lot, and the empty lot stays for the next one.',
  panelButton: 'What’s coming',
  /** The house menu's Neighborhood button */
  menuTip: 'Your street: the bot neighbours, and what’s coming soon',
} as const;

/** The flag's key (localStorage of the office window) */
export const NOTIFY_KEY = 'crew.house.notifyFriends';
export const ANNOUNCED_KEY = 'crew.house.friendsAnnounced';

export interface FlagStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function readNotify(storage: FlagStorage | null): boolean {
  try {
    return storage?.getItem(NOTIFY_KEY) === '1';
  } catch {
    return false;
  }
}

// Store (or clear) the flag. Returns what is stored afterwards (false when the storage refused).
export function writeNotify(storage: FlagStorage | null, on: boolean): boolean {
  try {
    if (!storage) return false;
    if (on) storage.setItem(NOTIFY_KEY, '1');
    else storage.removeItem(NOTIFY_KEY);
    return readNotify(storage);
  } catch {
    return false;
  }
}

export function takeAnnouncement(storage: FlagStorage | null, friendsOffered: boolean): boolean {
  if (!friendsOffered || !readNotify(storage)) return false;
  try {
    if (!storage || storage.getItem(ANNOUNCED_KEY) === '1') return false;
    storage.setItem(ANNOUNCED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

export interface Spot extends Vec2 {
  yaw: number;
}

export interface Plot {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Its little sign, at the corner nearest the lane, facing the lane */
  sign: Spot;
}

export interface ComingSoonLayout {
  // The notice board on the sidewalk across from the user's gate, its poster facing the user's
  // house
  board: Spot;
  // The COMING SOON sign on each empty lot, where the invite sign would stand (inside the fence,
  // beside the path)
  lotSigns: { lotId: string; spot: Spot }[];
  lane: { x0: number; x1: number; z: number; width: number; barrierX: number; bannerX: number };
  /** Roped-off plots either side of the lane */
  plots: Plot[];
}

export const PLATE_END_X = 190;
export const BOARD_SPOT: Spot = { x: 36.4, z: -5.45, yaw: 0 };

const r2 = (v: number): number => Math.round(v * 100) / 100;

export function lotSignSpot(lot: Lot): Spot {
  const p = lotToWorld(lot, { x: gateXOf(lot) + 1.6, z: 1.3 });
  return { x: r2(p.x), z: r2(p.z), yaw: (lot.yaw + 180) % 360 };
}

export function comingSoonLayout(n: Neighborhood): ComingSoonLayout {
  const t = n.turnaround;
  // the ring's sidewalk ends about 3 m outside the road's radius
  const x0 = r2(t.center.x + t.roadRadius + 3.2);
  const x1 = PLATE_END_X - 0.5;
  const width = 6;
  const plots: Plot[] = [];
  for (const side of [1, -1] as const) {
    const near = width / 2 + 3;
    const far = Math.min(t.center.z + LOT.d + 6, 62);
    const minZ = side > 0 ? near : -far;
    const maxZ = side > 0 ? far : -near;
    const minX = r2(x0 + 2.5);
    const maxX = r2(x1 - 1.5);
    const sz = side > 0 ? minZ + 0.6 : maxZ - 0.6;
    plots.push({
      minX,
      maxX,
      minZ: r2(minZ),
      maxZ: r2(maxZ),
      sign: { x: r2(minX + 3), z: r2(sz), yaw: side > 0 ? 180 : 0 },
    });
  }
  return {
    board: BOARD_SPOT,
    lotSigns: n.lots
      .filter((l) => l.occupant.kind === 'empty')
      .map((l) => ({ lotId: l.id, spot: lotSignSpot(l) })),
    lane: { x0, x1, z: t.center.z, width, barrierX: r2(x0 + 1.2), bannerX: r2(x0 + 5) },
    plots,
  };
}

export function inComingSoonArea(layout: ComingSoonLayout, p: Vec2): boolean {
  const l = layout.lane;
  if (p.x >= l.x0 && p.x <= l.x1 && Math.abs(p.z - l.z) <= l.width / 2) return true;
  return layout.plots.some((q) => p.x >= q.minX && p.x <= q.maxX && p.z >= q.minZ && p.z <= q.maxZ);
}
