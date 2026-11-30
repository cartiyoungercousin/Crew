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

export interface ExpansionOffer {
  id: string;
  name: string;
  price: number;
  owned: boolean;
  canAfford: boolean;
}

/** Everything the windows need to draw the home */
export interface HomeView {
  tier: TierId;
  blueprint: Blueprint;
  layout: HomeLayout;
  inventory: InventoryItem[];
  // agent id -> uid of the work-spot item the user pinned the agent to (missing = no pin).
  pins: Record<string, string>;
  levels: LevelView[];
  // rules that warn without refusing (fewer than 8 work seats).
  warnings: LayoutWarning[];
  wallet: Wallet;
  comfort: ComfortReport;
  nextTiers: TierOffer[];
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
  /** Renamed rooms only (room id -> the new name, or null for back to its blueprint name) */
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

export type HomeActionResult = { ok: true } | { ok: false; error: string };

// Who may see the house (stored locally only; enforced by the server in a later phase, no network
// now)
export const HOUSE_VISIBILITIES = ['nobody', 'whitelist', 'friends'] as const;
export type HouseVisibility = (typeof HOUSE_VISIBILITIES)[number];

export interface HousePrivacy {
  visibility: HouseVisibility;
  whitelist: string[];
  shareNames: boolean;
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

// Strict parse of privacy settings: the exact keys, a known visibility, plain ids only (never paths
// or names)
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
  // ms since epoch, or null while locked.
  earnedAt: number | null;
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

export interface SnapshotExport {
  snapshot: HouseSnapshotV2;
  // The presence frame for this moment (what a viewer would be told). Built locally, sent nowhere.
  presence: PresenceFrameV1;
  json: string;
  bytes: number;
  suggestedFileName: string;
  preview: string[];
  /** Plain-language lines: what is never in it */
  excluded: string[];
}

export type SnapshotExportResult = ({ ok: true } & SnapshotExport) | { ok: false; error: string };

export type SnapshotSaveResult =
  | { ok: true; saved: true; path: string; fileName: string; bytes: number }
  | { ok: true; saved: false }
  | { ok: false; error: string };

/** The plain facts of a snapshot, for the read-only summary card */
export interface SnapshotSummary {
  tierName: string;
  day: string;
  rooms: number;
  decorCount: number;
  decorKinds: number;
  /** your own avatar and each agent slot: a bundled character id, or null for the default figure */
  avatar: string | null;
  characters: { slot: number; characterId: string | null; name?: string }[];
  states: string[] | null;
  comfort: number;
  tasksDone: number;
  houseName?: string;
}

// `openHomeSnapshot`: an open dialog, then the strict incoming validator. Nothing is written.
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

export interface NeighborLotInput {
  fileName: string;
  snapshot: unknown;
}
