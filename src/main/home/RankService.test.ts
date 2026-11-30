import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LedgerReason } from '@shared/home/economy';
import { RANKS } from '@shared/home/ranks';
import type { Db } from '../storage';
import { getKv, lifetimeBeansEarned } from '../storage/home';
import { Ledger, type LedgerChange } from './ledger';
import { RankService } from './RankService';
import { makeClock, makeDb, seqIds } from './testKit';

let seq = 0;

interface Rig {
  db: Db;
  ledger: Ledger;
  ranks: RankService;
  hidden: { value: boolean };
  updates: ReturnType<RankService['read']>[];
  earn: (amount: number, agentId?: string | null, reason?: LedgerReason) => void;
  spend: (amount: number) => void;
  restart: () => RankService;
}

function rig(options: { seedEarned?: number } = {}): Rig {
  const db = makeDb();
  const clock = makeClock();
  const ledger = new Ledger({
    db,
    now: () => clock.now,
    newId: seqIds('r'),
    utcOffsetMinutes: () => 0,
  });
  const hidden = { value: false };
  const make = (): RankService => new RankService({ db, isHidden: () => hidden.value });
  const updates: Rig['updates'] = [];
  const state = { ranks: make() };
  const earn: Rig['earn'] = (amount, agentId = 'a1', reason = 'turn_done') => {
    ledger.append({
      agentId,
      reason,
      sourceKey: `${reason}:${++seq}`,
      sourceIds: [String(seq)],
      breakdown: [{ label: 'Done', amount }],
    });
  };
  const spend: Rig['spend'] = (amount) => {
    ledger.append({
      agentId: null,
      reason: 'purchase',
      sourceKey: `purchase:${++seq}`,
      sourceIds: [String(seq)],
      breakdown: [{ label: 'Lamp', amount: -amount }],
    });
  };
  if (options.seedEarned) earn(options.seedEarned, null, 'achievement');
  ledger.onChange((change: LedgerChange) => {
    const info = state.ranks.onGains(change.gains);
    if (info) updates.push(info);
  });
  const r: Rig = {
    db,
    ledger,
    get ranks() {
      return state.ranks;
    },
    hidden,
    updates,
    earn,
    spend,
    restart: () => {
      state.ranks = make();
      state.ranks.start();
      return state.ranks;
    },
  };
  return r;
}

const nameOf = (index: number): string => RANKS[index]!.name;

describe('lifetime Beans earned (storage)', () => {
  it('sums the earning rows; spending and refunds never change it', () => {
    const r = rig();
    r.earn(100);
    r.earn(25, 'a2', 'review_accepted');
    r.spend(60);
    r.earn(500, null, 'refund');
    expect(lifetimeBeansEarned(r.db)).toBe(125);
    expect(r.ledger.wallet().beans).toBe(565);
  });

  it('is 0 for an empty ledger', () => {
    expect(lifetimeBeansEarned(makeDb())).toBe(0);
  });
});

describe('RankService', () => {
  it('a brand-new owner lands on Decaf silently and remembers it', () => {
    const r = rig();
    r.ranks.start();
    expect(r.ranks.read()).toEqual({ lifetime: 0, moment: null });
    expect(JSON.parse(getKv(r.db, 'rank')!)).toEqual({ announced: 0 });
  });

  it('retroactive first run: an existing owner gets ONE welcome note and lands on their rank', () => {
    const r = rig({ seedEarned: 12_500 });
    r.ranks.start();
    const first = r.ranks.read();
    expect(first.lifetime).toBe(12_500);
    expect(first.moment).toMatchObject({ kind: 'welcome', rank: 6 });
    expect(nameOf(first.moment!.rank)).toBe('Cortado');
    // taken once: the next read (another window) has none
    expect(r.ranks.read().moment).toBeNull();
    expect(JSON.parse(getKv(r.db, 'rank')!)).toEqual({ announced: 6 });
  });

  it('a restart after the welcome says nothing more', () => {
    const r = rig({ seedEarned: 12_500 });
    r.ranks.start();
    r.ranks.read();
    const again = r.restart();
    expect(again.read().moment).toBeNull();
  });

  it('a restart that never delivered the welcome still announces nothing (at most once, never a replay)', () => {
    const r = rig({ seedEarned: 3_100 });
    r.ranks.start();
    const again = r.restart(); // ...and the app quits before a window asked for it
    expect(again.read().moment).toBeNull();
  });

  it('a rank-up fires once, when the lifetime total crosses the threshold, with the agent that tipped it', () => {
    const r = rig();
    r.ranks.start();
    r.ranks.read();
    r.earn(60, 'a1');
    expect(r.updates.at(-1)).toEqual({ lifetime: 60, moment: null });
    r.earn(50, 'a2'); // 110: Drip at 100
    expect(r.updates.at(-1)).toEqual({
      lifetime: 110,
      moment: { kind: 'rankup', rank: 1, agentId: 'a2' },
    });
    r.earn(20, 'a2');
    expect(r.updates.at(-1)?.moment).toBeNull();
    expect(r.updates.filter((u) => u.moment)).toHaveLength(1);
  });

  it('is idempotent across restarts: a rank already announced is never announced again', () => {
    const r = rig();
    r.ranks.start();
    r.earn(450); // Pour-over (two steps at once: one moment, the highest)
    expect(r.updates.filter((u) => u.moment)).toHaveLength(1);
    expect(r.updates.at(-1)!.moment).toMatchObject({ kind: 'rankup', rank: 2 });
    const again = r.restart();
    expect(again.read()).toEqual({ lifetime: 450, moment: null });
    r.earn(10);
    expect(r.updates.at(-1)?.moment).toBeNull();
    r.earn(800); // 1,260: Americano
    expect(r.updates.at(-1)?.moment).toMatchObject({ kind: 'rankup', rank: 3 });
    expect(r.updates.filter((u) => u.moment)).toHaveLength(2);
  });

  it('spending Beans never lowers the rank or fires anything', () => {
    const r = rig();
    r.ranks.start();
    r.earn(1_300); // Americano
    const before = r.updates.length;
    r.spend(1_250);
    expect(r.updates).toHaveLength(before); // a spend carries no earnings: nothing to say
    expect(r.ranks.read()).toEqual({ lifetime: 1_300, moment: null });
    expect(r.ledger.wallet().beans).toBe(50);
    r.restart();
    expect(r.ranks.read().lifetime).toBe(1_300);
  });

  it('Professional mode hides ranks: no moment while it is on, and the owner lands on the rank silently after', () => {
    const r = rig();
    r.ranks.start();
    r.hidden.value = true;
    r.earn(130); // Drip crossed in Pro
    expect(r.updates.at(-1)).toEqual({ lifetime: 130, moment: null });
    expect(r.ranks.read().moment).toBeNull();
    r.hidden.value = false;
    r.earn(5);
    expect(r.updates.at(-1)?.moment).toBeNull();
    const again = r.restart();
    expect(again.read().moment).toBeNull();
  });

  it('a rank-up supersedes a welcome nobody took', () => {
    const r = rig({ seedEarned: 90 });
    r.ranks.start();
    r.earn(20);
    expect(r.updates.at(-1)?.moment).toMatchObject({ kind: 'rankup', rank: 1 });
    expect(r.ranks.read().moment).toBeNull();
  });
});

describe('ranks only read the economy', () => {
  it('RankService and the pure rules pay nothing, spend nothing, hold no ticket and start nothing', () => {
    const strip = (s: string): string =>
      s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    for (const file of ['src/main/home/RankService.ts', 'src/shared/home/ranks.ts']) {
      const code = strip(readFileSync(resolve(__dirname, '../../..', file), 'utf8'));
      expect(code, file).not.toMatch(
        /ledger\.append|\.append\(|adjustWallet|insertLedgerRow|mintTicket|startTurn|sendMessage|spawn|fetch\(|node:fs|electron/,
      );
    }
  });
});
