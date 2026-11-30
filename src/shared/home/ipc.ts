import type { Blueprint, TierId } from './blueprint';
import type { ComfortReport } from './comfort';
import type { AchievementProgress, LedgerEntry, Wallet } from './economy';
import type { HomeLayout, RoomLayout } from './layout';
import type { RankMoment } from './ranks';
import type { RoomNameEdits } from './roomNames';
import { ID_PATTERN, type Issue } from './geometry';
import type { HouseSnapshotV2, PresenceFrameV1 } from './snapshot';
import type { LayoutWarning } from './layout';

export interface InventoryItem {
  uid: string;
  itemId: string;
  variant: string | null;
}

export interface TierOffer {
  tier: TierId;
  name: string;
  price: number;
  isNext: boolean;
  canAfford: boolean;
}

export interface OwnedHouse {
  tier: TierId;
  name: string;
  /** The user lives here now */
  current: boolean;
  newest: boolean;
}

export interface ExpansionOffer {
  id: string;
  name: string;
  price: number;
  owned: boolean;
  canAfford: boolean;
}

// everything the windows need to draw the home.
export interface HomeView {
  tier: TierId;
  blueprint: Blueprint;
  layout: HomeLayout;
  inventory: InventoryItem[];
  /** agent id -> uid of the work-spot item the user pinned the agent to (missing = no pin) */
  pins: Record<string, string>;
  levels: LevelView[];
  /** Rules that warn without refusing (fewer than 8 work seats) */
  warnings: LayoutWarning[];
  wallet: Wallet;
  comfort: ComfortReport;
  nextTiers: TierOffer[];
  // Every house the user owns, up the ladder (the current one marked): moving between them is free.
  houses: OwnedHouse[];
  expansions: ExpansionOffer[];
  avatarCharacterId: string | null;
  catalogVersion: string;
}

export interface LevelView {
  level: number;
  kind: 'fitted' | 'shell';
  rooms: string[];
}

export interface SaveLayoutInput {
  revision: number;
  rooms: RoomLayout[];
  roomNames?: RoomNameEdits;
}

export interface BlockedTarget {
  /** What became unreachable: a work seat, a door, a station, a bed, a connector entry or the gate */
  target: {
    kind: 'seat' | 'station' | 'bed' | 'door' | 'connector' | 'gate';
    ref: string;
    level: number;
    message: string;
  };
  // Items whose removal makes it reachable again (they pulse in build mode).
  blockers: string[];
}

export type SaveLayoutResult =
  | { ok: true; revision: number }
  | {
      ok: false;
      code: 'stale' | 'invalid' | 'unreachable' | 'unavailable';
      issues: Issue[];
      blocked?: BlockedTarget[];
    };

export interface BuyItemInput {
  itemId: string;
  variant?: string;
}

export type BuyItemResult =
  | { ok: true; uid: string; wallet: Wallet }
  | {
      ok: false;
      code:
        'not_for_sale' | 'locked' | 'limit' | 'funds' | 'unknown' | 'bad_variant' | 'unavailable';
    };

export interface PayFenceRepairInput {
  prankId: string;
}

export type PayFenceRepairResult =
  | { ok: true; wallet: Wallet; alreadyPaid: boolean }
  | { ok: false; code: 'funds' | 'invalid' | 'unavailable' };

export type UpgradeResult =
  | {
      ok: true;
      view: HomeView;
      toInventory: number;
      gifts: number;
    }
  | { ok: false; code: 'not_next' | 'funds' | 'unknown' | 'owned' | 'unavailable' };

export function newestHouse(view: Pick<HomeView, 'tier' | 'houses'>): TierId {
  return view.houses.find((h) => h.newest)?.tier ?? view.tier;
}

export type MoveHouseResult =
  | {
      ok: true;
      view: HomeView;
      leftBehind: number;
      carried: number;
    }
  | { ok: false; code: 'unknown' | 'not_owned' | 'here' | 'unavailable' };

export type HomeActionResult = { ok: true } | { ok: false; error: string };

// Who may see the house (stored locally only; enforced by the server in a later phase, no network
// now).
export const HOUSE_VISIBILITIES = ['nobody', 'whitelist', 'friends'] as const;
export type HouseVisibility = (typeof HOUSE_VISIBILITIES)[number];

export interface HousePrivacy {
  visibility: HouseVisibility;
  whitelist: string[];
  shareNames: boolean;
  // include the house name in snapshots (default false).
  shareHouseName: boolean;
  houseName?: string;
}

// A house name: letters, digits, spaces and a little punctuation (the same rule the snapshot
// validator applies)
export const HOUSE_NAME_PATTERN = /^[\p{L}\p{N} .'_-]{1,24}$/u;

export const DEFAULT_PRIVACY: HousePrivacy = {
  visibility: 'nobody',
  whitelist: [],
  shareNames: false,
  shareHouseName: false,
};

export const MAX_WHITELIST = 100;

export function parseHousePrivacy(raw: unknown): HousePrivacy | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const allowed = ['visibility', 'whitelist', 'shareNames', 'shareHouseName', 'houseName'];
  if (Object.keys(r).some((k) => !allowed.includes(k))) return null;
  if (!HOUSE_VISIBILITIES.includes(r.visibility as HouseVisibility)) return null;
  if (!Array.isArray(r.whitelist) || r.whitelist.length > MAX_WHITELIST) return null;
  if (!r.whitelist.every((x) => typeof x === 'string' && ID_PATTERN.test(x))) return null;
  if (typeof r.shareNames !== 'boolean' || typeof r.shareHouseName !== 'boolean') return null;
  if (r.houseName !== undefined) {
    if (typeof r.houseName !== 'string') return null;
    if (r.houseName !== '' && !HOUSE_NAME_PATTERN.test(r.houseName.trim())) return null;
  }
  const houseName = typeof r.houseName === 'string' ? r.houseName.trim() : '';
  return {
    visibility: r.visibility as HouseVisibility,
    whitelist: [...new Set(r.whitelist as string[])],
    shareNames: r.shareNames,
    shareHouseName: r.shareHouseName,
    ...(houseName !== '' ? { houseName } : {}),
  };
}

/** Monitoring mode or Crew House: the one window shows one of them (the other scene is paused) */
export const VIEW_MODES = ['office', 'house'] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

export interface LedgerQuery {
  before?: number;
  /** 1..200, default 50 */
  limit?: number;
  agentId?: string;
}

// Broadcast after earnings or spending.
export interface WalletChange {
  wallet: Wallet;
  gains: LedgerEntry[];
}

export interface AchievementView {
  id: string;
  title: string;
  description: string;
  reward: number;
  icon: string;
  earnedAt: number | null;
  progress?: AchievementProgress;
  daily?: boolean;
}

export interface RankInfo {
  lifetime: number;
  moment: RankMoment | null;
}

export interface UpkeepView {
  day: string;
  tokens: number;
  line: string;
}

export interface SnapshotExportInput {
  includeNames: boolean;
  /** Include the house name (default false) */
  includeHouseName?: boolean;
}

export interface SnapshotExport {
  snapshot: HouseSnapshotV2;
  presence: PresenceFrameV1;
  /** the exact text a save dialog would write */
  json: string;
  bytes: number;
  suggestedFileName: string;
  // Plain-language lines: exactly what the file contains.
  preview: string[];
  excluded: string[];
}

export type SnapshotExportResult = ({ ok: true } & SnapshotExport) | { ok: false; error: string };

export type SnapshotSaveResult =
  | { ok: true; saved: true; path: string; fileName: string; bytes: number }
  | { ok: true; saved: false }
  | { ok: false; error: string };

export interface SnapshotSummary {
  tierName: string;
  day: string;
  rooms: number;
  decorCount: number;
  /** Different kinds of decor (catalog ids) */
  decorKinds: number;
  avatar: string | null;
  characters: { slot: number; characterId: string | null; name?: string }[];
  // Coarse states per slot. Null when the file carries none (a presence frame is a separate
  // document).
  states: string[] | null;
  comfort: number;
  tasksDone: number;
  houseName?: string;
}

export type SnapshotOpenResult =
  | {
      ok: true;
      opened: true;
      fileName: string;
      version: 1 | 2;
      snapshot: HouseSnapshotV2;
      summary: SnapshotSummary;
    }
  | { ok: true; opened: false }
  | { ok: false; error: string };

// What is kept for "neighbor lot 1": a validated snapshot and its file name, on this computer only.
export interface NeighborLotPreview {
  lot: 'lot-1';
  fileName: string;
  snapshot: HouseSnapshotV2;
  summary: SnapshotSummary;
}

export const NEIGHBOR_LOT_ID = 'lot-1';

export interface NeighborLotInput {
  fileName: string;
  snapshot: unknown;
}
