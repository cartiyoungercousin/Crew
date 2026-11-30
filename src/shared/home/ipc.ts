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
  // It came free with a house (never bought): the storage tray keeps these folded away.
  free?: boolean;
}

export interface TierOffer {
  tier: TierId;
  name: string;
  price: number;
  /** The next tier up: the only one that can be bought */
  isNext: boolean;
  canAfford: boolean;
}

// One house the user owns (the starting one, every tier bought): any of them can be lived in, for
// free
export interface OwnedHouse {
  tier: TierId;
  name: string;
  current: boolean;
  /** The newest house bought (the next upgrade is bought from it) */
  newest: boolean;
}

export interface ExpansionOffer {
  id: string;
  name: string;
  price: number;
  owned: boolean;
  canAfford: boolean;
}

export interface HomeView {
  tier: TierId;
  blueprint: Blueprint;
  layout: HomeLayout;
  inventory: InventoryItem[];
  pins: Record<string, string>;
  /** Level -> room ids (fitted or shell), for the floor switcher and the stacks. Ascending by level. */
  levels: LevelView[];
  warnings: LayoutWarning[];
  wallet: Wallet;
  comfort: ComfortReport;
  // Tiers above the newest house owned (only the next one can be bought).
  nextTiers: TierOffer[];
  houses: OwnedHouse[];
  expansions: ExpansionOffer[];
  avatarCharacterId: string | null;
  /** Changes whenever the catalog file changes (the renderer reloads its copy) */
  catalogVersion: string;
}

export interface LevelView {
  level: number;
  kind: 'fitted' | 'shell';
  rooms: string[];
}

export interface SaveLayoutInput {
  /** The revision the edit started from; a different current revision means "stale" */
  revision: number;
  rooms: RoomLayout[];
  // renamed rooms only (room id -> the new name, or null for back to its blueprint name)
  roomNames?: RoomNameEdits;
}

export interface BlockedTarget {
  target: {
    kind: 'seat' | 'station' | 'bed' | 'door' | 'connector' | 'gate';
    ref: string;
    level: number;
    message: string;
  };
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

// `moveHouse`: live in another house the user owns. Free: it never touches the wallet or the
// ledger.
export type MoveHouseResult =
  | {
      ok: true;
      view: HomeView;
      leftBehind: number;
      // Pieces bought since the user last lived here that came along.
      carried: number;
      // Pieces of this house's own arrangement that had no place left (they wait in the inventory).
      stored: number;
    }
  | { ok: false; code: 'unknown' | 'not_owned' | 'here' | 'unavailable' };

export type HomeActionResult = { ok: true } | { ok: false; error: string };

export const HOUSE_VISIBILITIES = ['nobody', 'whitelist', 'friends'] as const;
export type HouseVisibility = (typeof HOUSE_VISIBILITIES)[number];

export interface HousePrivacy {
  visibility: HouseVisibility;
  whitelist: string[];
  shareNames: boolean;
  // Include the house name in snapshots (default false).
  shareHouseName: boolean;
  /** The house name (plain text, up to 24 characters), shared only while shareHouseName is on */
  houseName?: string;
}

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

export const VIEW_MODES = ['office', 'house'] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

export interface LedgerQuery {
  /** Only rows older than this timestamp (paging) */
  before?: number;
  limit?: number;
  agentId?: string;
}

export interface WalletChange {
  wallet: Wallet;
  // The earnings of this change (the floating "+18", the jar).
  gains: LedgerEntry[];
}

export interface AchievementView {
  id: string;
  title: string;
  description: string;
  reward: number;
  icon: string;
  earnedAt: number | null;
  /** How far along it is (count-based achievements only) */
  progress?: AchievementProgress;
  daily?: boolean;
}

export interface RankInfo {
  lifetime: number;
  moment: RankMoment | null;
}

// "The office drank 42k tokens of coffee": informational, never a ledger row.
export interface UpkeepView {
  day: string;
  tokens: number;
  line: string;
}

export interface SnapshotExportInput {
  includeNames: boolean;
  includeHouseName?: boolean;
}

// What `exportHomeSnapshot` returns. Nothing is written to disk by this call.
export interface SnapshotExport {
  snapshot: HouseSnapshotV2;
  presence: PresenceFrameV1;
  // the exact text a save dialog would write.
  json: string;
  bytes: number;
  suggestedFileName: string;
  preview: string[];
  // Plain-language lines: what is never in it.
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

export interface NeighborLotPreview {
  lot: 'lot-1';
  fileName: string;
  snapshot: HouseSnapshotV2;
  summary: SnapshotSummary;
}

export const NEIGHBOR_LOT_ID = 'lot-1';

// The input of `setNeighborLot`: a snapshot the viewer opened (it is validated again in main), or
// null to clear
export interface NeighborLotInput {
  fileName: string;
  snapshot: unknown;
}
