import { randomUUID } from 'node:crypto';
import {
  EARN_REASONS,
  dayKey,
  total,
  type BreakdownLine,
  type Currency,
  type LedgerEntry,
  type LedgerReason,
  type Wallet,
} from '@shared/home/economy';
import type { Db } from '../storage';
import {
  adjustWallet,
  bumpDaily,
  insertLedgerRow,
  ledgerHasKey,
  listLedger,
  readWallet,
} from '../storage/home';

export class InsufficientFundsError extends Error {
  constructor(
    readonly currency: Currency,
    readonly needed: number,
  ) {
    super(`Not enough ${currency}: ${needed} needed.`);
  }
}

export interface LedgerDraft {
  agentId: string | null;
  currency?: Currency;
  reason: LedgerReason;
  sourceKey: string;
  sourceIds: string[];
  breakdown: BreakdownLine[];
  // Defaults to now.
  ts?: number;
}

export interface LedgerChange {
  wallet: Wallet;
  // entries appended by this transaction (spending included).
  appended: LedgerEntry[];
  gains: LedgerEntry[];
}

export interface LedgerOptions {
  db: Db;
  now?: () => number;
  newId?: () => string;
  utcOffsetMinutes?: (ts: number) => number;
}

export class Ledger {
  private readonly db: Db;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly offset: (ts: number) => number;
  private readonly listeners = new Set<(change: LedgerChange) => void>();
  private depth = 0;
  private pending: LedgerEntry[] = [];

  constructor(options: LedgerOptions) {
    this.db = options.db;
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => randomUUID());
    this.offset = options.utcOffsetMinutes ?? ((ts) => -new Date(ts).getTimezoneOffset());
  }

  dayOf(ts: number): string {
    return dayKey(ts, this.offset(ts));
  }

  today(): string {
    return this.dayOf(this.now());
  }

  /** Minutes east of UTC at `ts`, for the callers that need the local hour */
  offsetAt(ts: number): number {
    return this.offset(ts);
  }

  wallet(): Wallet {
    return readWallet(this.db);
  }

  list(q: { before?: number; limit?: number; agentId?: string } = {}): LedgerEntry[] {
    const limit = Math.max(1, Math.min(200, Math.floor(q.limit ?? 50)));
    return listLedger(this.db, {
      limit,
      ...(q.before !== undefined ? { before: q.before } : {}),
      ...(q.agentId !== undefined ? { agentId: q.agentId } : {}),
    });
  }

  onChange(listener: (change: LedgerChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  transaction<T>(fn: () => T): T {
    this.depth++;
    try {
      const result = this.db.transaction(fn);
      this.depth--;
      if (this.depth === 0) this.flush();
      return result;
    } catch (error) {
      this.depth--;
      if (this.depth === 0) this.pending = [];
      throw error;
    }
  }

  append(draft: LedgerDraft): LedgerEntry | null {
    return this.transaction(() => {
      if (ledgerHasKey(this.db, draft.sourceKey)) return null;
      const amount = total(draft.breakdown);
      if (!Number.isInteger(amount) || amount === 0) {
        throw new Error(`Ledger row ${draft.sourceKey} must have a non-zero whole amount.`);
      }
      const currency = draft.currency ?? 'beans';
      if (amount < 0 && this.wallet()[currency] + amount < 0) {
        throw new InsufficientFundsError(currency, -amount);
      }
      const ts = draft.ts ?? this.now();
      const entry: LedgerEntry = {
        id: this.newId(),
        ts,
        day: this.dayOf(ts),
        agentId: draft.agentId,
        currency,
        amount,
        reason: draft.reason,
        sourceKey: draft.sourceKey,
        sourceIds: draft.sourceIds,
        breakdown: draft.breakdown,
      };
      insertLedgerRow(this.db, entry);
      adjustWallet(this.db, currency, amount);
      if (amount > 0 && currency === 'beans' && EARN_REASONS.includes(draft.reason)) {
        bumpDaily(this.db, entry.day, { earned: amount });
      }
      this.pending.push(entry);
      return entry;
    });
  }

  private flush(): void {
    const appended = this.pending;
    this.pending = [];
    if (appended.length === 0) return;
    const change: LedgerChange = {
      wallet: this.wallet(),
      appended,
      gains: appended.filter((e) => e.amount > 0),
    };
    for (const listener of [...this.listeners]) {
      try {
        listener(change);
      } catch {
        // one broken listener must not stop the others (or the economy)
      }
    }
  }
}
