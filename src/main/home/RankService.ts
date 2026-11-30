import { settleRank, isRankMemory, type RankMemory, type RankMoment } from '@shared/home/ranks';
import type { RankInfo } from '@shared/home/ipc';
import type { LedgerEntry } from '@shared/home/economy';
import type { Db } from '../storage';
import { getKvJson, lifetimeBeansEarned, setKvJson } from '../storage/home';

const KV_RANK = 'rank';

export interface RankOptions {
  db: Db;
  isHidden?: () => boolean;
}

export class RankService {
  private readonly db: Db;
  private readonly isHidden: () => boolean;
  /** A moment nobody has taken yet (the welcome note, found before any window was open) */
  private pending: RankMoment | null = null;

  constructor(options: RankOptions) {
    this.db = options.db;
    this.isHidden = options.isHidden ?? (() => false);
  }

  private memory(): RankMemory | null {
    const stored = getKvJson<unknown>(this.db, KV_RANK, null);
    return isRankMemory(stored) ? stored : null;
  }

  private settle(agentId: string | null): RankMoment | null {
    const lifetime = lifetimeBeansEarned(this.db);
    const { memory, moment } = settleRank(this.memory(), lifetime, agentId);
    const before = this.memory();
    if (before === null || before.announced !== memory.announced)
      setKvJson(this.db, KV_RANK, memory);
    return this.isHidden() ? null : moment;
  }

  start(): void {
    const moment = this.settle(null);
    if (moment) this.pending = moment;
  }

  // The rank for a window that is loading, with the one moment nobody has seen yet (taken
  read(): RankInfo {
    const moment = this.pending;
    this.pending = null;
    return { lifetime: lifetimeBeansEarned(this.db), moment: this.isHidden() ? null : moment };
  }

  onGains(gains: readonly LedgerEntry[]): RankInfo | null {
    const earning = gains.find((g) => g.currency === 'beans' && g.amount > 0);
    if (!earning) return null;
    const moment = this.settle(earning.agentId);
    if (moment) this.pending = null; // a newer moment supersedes a welcome nobody took
    return { lifetime: lifetimeBeansEarned(this.db), moment };
  }
}
