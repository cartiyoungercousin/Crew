import { useEffect, useSyncExternalStore } from 'react';
import type { LedgerEntry, Wallet } from '@shared/home/economy';
import { ACHIEVEMENTS, DAILY_GOAL, EMPTY_WALLET, dayKey } from '@shared/home/economy';
import type { AchievementView, RankInfo, UpkeepView, WalletChange } from '@shared/home/ipc';
import type { RankMoment } from '@shared/home/ranks';
import { agentStore } from '../agentStore';
import { GainPlanner, type GainPlan } from './gains';
import { earnedOn, streakInfo, type StreakInfo } from './receipts';

export interface BeansState {
  ready: boolean;
  wallet: Wallet;
  ledger: readonly LedgerEntry[];
  hasMore: boolean;
  achievements: readonly AchievementView[];
  upkeep: UpkeepView | null;
  lifetime: number;
}

export type ArrivalListener = (plan: GainPlan, change: WalletChange) => void;
export type AchievementListener = (achievement: AchievementView) => void;
export type RankMomentListener = (moment: RankMoment, lifetime: number) => void;

const PAGE = 200;
const MAX_START_PAGES = 5;
const TITLES_KEY = 'crewBeansTaskTitles';
const MAX_TITLES = 400;

export function localToday(now = Date.now()): string {
  return dayKey(now, -new Date(now).getTimezoneOffset());
}

function hasEconomy(): boolean {
  return (
    typeof window.crew?.onWalletChanged === 'function' &&
    typeof window.crew?.getWallet === 'function'
  );
}

class BeansStore {
  private state: BeansState = {
    ready: false,
    wallet: { ...EMPTY_WALLET },
    ledger: [],
    hasMore: false,
    achievements: [],
    upkeep: null,
    lifetime: 0,
  };
  private readonly reactListeners = new Set<() => void>();
  private readonly arrivalListeners = new Set<ArrivalListener>();
  private readonly achievementListeners = new Set<AchievementListener>();
  private readonly rankListeners = new Set<RankMomentListener>();
  /** Moments that arrived before anyone listened (the window loads before the toast host mounts) */
  private rankBacklog: { moment: RankMoment; lifetime: number }[] = [];
  private readonly planner = new GainPlanner();
  private titles: Record<string, string> | null = null;
  private listening = false;
  private loaded = false;
  private loadingMore = false;
  private upkeepTimer = 0;

  startArrivals(): void {
    if (this.listening || !hasEconomy()) return;
    this.listening = true;
    window.crew.onWalletChanged((change) => this.onWallet(change));
    window.crew.onLedgerAppended((entries) => this.onLedger(entries));
    if (typeof window.crew.onRankChanged === 'function') {
      window.crew.onRankChanged((info) => this.onRank(info));
    }
  }

  start(): void {
    this.startArrivals();
    if (this.loaded || !hasEconomy()) return;
    this.loaded = true;
    void this.loadAll();
  }

  private async loadAll(): Promise<void> {
    try {
      const [wallet, firstPage, achievements, upkeep, rank] = await Promise.all([
        window.crew.getWallet(),
        window.crew.getLedger({ limit: PAGE }),
        window.crew.listAchievements(),
        window.crew.getUpkeep(),
        window.crew.getRank(),
      ]);
      // A broadcast that arrived before the read is newer than the read's wallet: keep what is
      // newer
      this.set({
        ready: true,
        wallet: this.state.ready ? this.state.wallet : wallet,
        ledger: mergeLedger(this.state.ledger, firstPage),
        hasMore: firstPage.length >= PAGE,
        achievements,
        upkeep,
        lifetime: Math.max(this.state.lifetime, rank.lifetime),
      });
      if (rank.moment) this.deliverMoment(rank.moment, rank.lifetime);
      // "Today" has to be complete: keep paging while the page is still all today
      const today = localToday();
      for (let i = 1; i < MAX_START_PAGES; i++) {
        const oldest = this.state.ledger[this.state.ledger.length - 1];
        if (!this.state.hasMore || !oldest || oldest.day !== today) break;
        await this.loadMore();
      }
    } catch (error) {
      console.error('beans: reading the wallet failed', error);
    }
  }

  async loadMore(): Promise<void> {
    if (this.loadingMore || !this.state.hasMore) return;
    const oldest = this.state.ledger[this.state.ledger.length - 1];
    if (!oldest) return;
    this.loadingMore = true;
    try {
      const page = await window.crew.getLedger({ before: oldest.ts, limit: PAGE });
      this.set({
        ...this.state,
        ledger: mergeLedger(this.state.ledger, page),
        hasMore: page.length >= PAGE,
      });
    } catch (error) {
      console.error('beans: reading older receipts failed', error);
    } finally {
      this.loadingMore = false;
    }
  }

  private onWallet(change: WalletChange): void {
    this.set({ ...this.state, ready: true, wallet: change.wallet });
    const plan = this.planner.plan(change.gains, performance.now());
    for (const gain of change.gains) {
      if (gain.currency !== 'beans') continue;
      if (gain.reason === 'turn_done' && gain.agentId) this.rememberTitle(gain);
    }
    if (plan) for (const listener of [...this.arrivalListeners]) listener(plan, change);
    const earned = change.gains.filter((g) => g.reason === 'achievement');
    if (earned.length > 0) {
      for (const row of earned) {
        const def =
          ACHIEVEMENTS.find((a) => a.id === row.sourceIds[0]) ??
          (row.sourceIds[0] === DAILY_GOAL.id ? DAILY_GOAL : undefined);
        if (!def) continue;
        const view: AchievementView = {
          id: def.id,
          title: def.title,
          description: def.description,
          reward: def.reward,
          icon: def.icon,
          earnedAt: row.ts,
        };
        for (const listener of [...this.achievementListeners]) listener(view);
      }
      void this.refreshAchievements();
    }
    this.scheduleUpkeep();
  }

  private onRank(info: RankInfo): void {
    // The total only grows: a late answer from before a newer broadcast must not move the bar back.
    this.set({ ...this.state, lifetime: Math.max(this.state.lifetime, info.lifetime) });
    if (info.moment) this.deliverMoment(info.moment, info.lifetime);
  }

  private deliverMoment(moment: RankMoment, lifetime: number): void {
    if (this.rankListeners.size === 0) {
      this.rankBacklog.push({ moment, lifetime });
      return;
    }
    for (const listener of [...this.rankListeners]) listener(moment, lifetime);
  }

  private onLedger(entries: LedgerEntry[]): void {
    if (!this.loaded) return;
    this.set({ ...this.state, ledger: mergeLedger(this.state.ledger, entries) });
  }

  async refreshAchievements(): Promise<void> {
    try {
      this.set({ ...this.state, achievements: await window.crew.listAchievements() });
    } catch (error) {
      console.error('beans: listAchievements failed', error);
    }
  }

  async refreshUpkeep(): Promise<void> {
    try {
      this.set({ ...this.state, upkeep: await window.crew.getUpkeep() });
    } catch (error) {
      console.error('beans: getUpkeep failed', error);
    }
  }

  // A finished turn moves the upkeep figure too (it is not a ledger row), shortly after the Beans.
  private scheduleUpkeep(): void {
    if (!this.loaded) return;
    window.clearTimeout(this.upkeepTimer);
    this.upkeepTimer = window.setTimeout(() => void this.refreshUpkeep(), 400);
  }

  private rememberTitle(entry: LedgerEntry): void {
    const title = agentStore.getAgent(entry.agentId ?? '')?.taskTitle.trim();
    if (!title) return;
    const titles = this.readTitles();
    titles[entry.id] = title;
    const keys = Object.keys(titles);
    if (keys.length > MAX_TITLES)
      for (const k of keys.slice(0, keys.length - MAX_TITLES)) delete titles[k];
    try {
      localStorage.setItem(TITLES_KEY, JSON.stringify(titles));
    } catch {
      // storage can be blocked; the titles then last until the window closes
    }
    this.set({ ...this.state });
  }

  private readTitles(): Record<string, string> {
    if (this.titles) return this.titles;
    let parsed: Record<string, string> = {};
    try {
      const raw = localStorage.getItem(TITLES_KEY);
      if (raw) {
        const value = JSON.parse(raw) as unknown;
        if (value && typeof value === 'object' && !Array.isArray(value))
          parsed = value as Record<string, string>;
      }
    } catch {
      // unreadable: start empty
    }
    this.titles = parsed;
    return parsed;
  }

  /** The task a finished turn was about, if this window saw it finish */
  taskTitleOf(entry: LedgerEntry): string | null {
    return this.readTitles()[entry.id] ?? null;
  }

  earnedToday(): number {
    return earnedOn(this.state.ledger, localToday());
  }

  streak(): StreakInfo | null {
    return streakInfo(this.state.ledger, localToday());
  }

  debugArrive(change: WalletChange): void {
    this.onWallet(change);
  }

  subscribeArrivals(listener: ArrivalListener): () => void {
    this.arrivalListeners.add(listener);
    return () => this.arrivalListeners.delete(listener);
  }

  subscribeAchievements(listener: AchievementListener): () => void {
    this.achievementListeners.add(listener);
    return () => this.achievementListeners.delete(listener);
  }

  subscribeRankMoments(listener: RankMomentListener): () => void {
    this.rankListeners.add(listener);
    const backlog = this.rankBacklog;
    this.rankBacklog = [];
    for (const item of backlog) listener(item.moment, item.lifetime);
    return () => this.rankListeners.delete(listener);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.reactListeners.add(listener);
    return () => this.reactListeners.delete(listener);
  };

  getSnapshot = (): BeansState => this.state;

  private set(next: BeansState): void {
    this.state = next;
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.reactListeners]) listener();
  }
}

// Newest first, no duplicates (the same row can arrive by broadcast and by a page read).
export function mergeLedger(
  have: readonly LedgerEntry[],
  incoming: readonly LedgerEntry[],
): LedgerEntry[] {
  if (incoming.length === 0) return [...have];
  const seen = new Set(have.map((e) => e.id));
  const merged = [...have];
  for (const e of incoming) {
    if (!seen.has(e.id)) {
      seen.add(e.id);
      merged.push(e);
    }
  }
  return merged.sort((a, b) => b.ts - a.ts);
}

export const beansStore = new BeansStore();

// Dev builds and crew.dev = 1 (the same switch as window.__office): a handle for looking at the
// feedback
function devHandle(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return localStorage.getItem('crew.' + 'dev') === '1';
  } catch {
    return false;
  }
}
if (typeof window !== 'undefined' && devHandle()) Object.assign(window, { __beans: beansStore });

export function useBeans(): BeansState {
  useEffect(() => {
    beansStore.start();
  }, []);
  return useSyncExternalStore(beansStore.subscribe, beansStore.getSnapshot);
}
