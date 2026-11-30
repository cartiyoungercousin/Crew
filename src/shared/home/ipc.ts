import type { Blueprint, TierId } from './blueprint';
import type { ComfortReport } from './comfort';
import type { AchievementProgress, LedgerEntry, Wallet } from './economy';
import type { HomeLayout, RoomLayout } from './layout';
import type { RankMoment } from './ranks';
import { ID_PATTERN, type Issue } from './geometry';
import type { HouseSnapshotV2, PresenceFrameV1 } from './snapshot';
import type { LayoutWarning } from './layout';

// An owned item that is not placed.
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
  levels: LevelView[];
  /** Rules that warn without refusing (fewer than 8 work seats) */
  warnings: LayoutWarning[];
  wallet: Wallet;
  comfort: ComfortReport;
  nextTiers: TierOffer[];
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
  revision: number;
  rooms: RoomLayout[];
}

export interface BlockedTarget {
  target: {
    kind: 'seat' | 'station' | 'bed' | 'door' | 'connector' | 'gate';
    ref: string;
    level: number;
    /** Plain language, e.g. "The way up to level 1 is blocked." */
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

// The one real spend of the bot street: repairing a prank on the user's fence (20 Beans).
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

export type HomeActionResult = { ok: true } | { ok: false; error: string };

export const HOUSE_VISIBILITIES = ['nobody', 'whitelist', 'friends'] as const;
export type HouseVisibility = (typeof HOUSE_VISIBILITIES)[number];

export interface HousePrivacy {
  visibility: HouseVisibility;
  whitelist: string[];
  shareNames: boolean;
  shareHouseName: boolean;
  // The house name (plain text, up to 24 characters), shared only while shareHouseName is on.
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

// Monitoring mode or Crew House: the one window shows one of them (the other scene is paused).
export const VIEW_MODES = ['office', 'house'] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

export interface LedgerQuery {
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
  progress?: AchievementProgress;
  daily?: boolean;
}

export interface RankInfo {
  lifetime: number;
  moment: RankMoment | null;
}

/** "The office drank 42k tokens of coffee": informational, never a ledger row */
export interface UpkeepView {
  day: string;
  tokens: number;
  line: string;
}

export interface SnapshotExportInput {
  includeNames: boolean;
  includeHouseName?: boolean;
}

export interface SnapshotExport {
  snapshot: HouseSnapshotV2;
  presence: PresenceFrameV1;
  json: string;
  bytes: number;
  suggestedFileName: string;
  /** Plain-language lines: exactly what the file contains */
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
  decorKinds: number;
  avatar: string | null;
  characters: { slot: number; characterId: string | null; name?: string }[];
  // coarse states per slot. Null when the file carries none (a presence frame is a separate
  // document).
  states: string[] | null;
  comfort: number;
  tasksDone: number;
  houseName?: string;
}

/** `openHomeSnapshot`: an open dialog, then the strict incoming validator. Nothing is written. */
export type SnapshotOpenResult =
  | {
      ok: true;
      opened: true;
      fileName: string;
      /** The format version of the file (1 files are read only and shown as a Cottage) */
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

export interface NeighborLotInput {
  fileName: string;
  snapshot: unknown;
}
