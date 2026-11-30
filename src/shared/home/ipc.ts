import type { AchievementProgress, LedgerEntry, Wallet } from './economy';
import type { RankMoment } from './ranks';

export const VIEW_MODES = ['office'] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

export interface LedgerQuery {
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
  /** ms since epoch, or null while locked */
  earnedAt: number | null;
  /** How far along it is (count-based achievements only) */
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

