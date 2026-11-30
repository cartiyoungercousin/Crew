// Shared setup for the home and economy tests (never imported by app code).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { catalogItems } from '@shared/home/fixtures';
import type { HomeView } from '@shared/home/ipc';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { createCatalogStore, parseCatalog, type CatalogStore } from './catalogStore';
import { Ledger } from './ledger';
import { HomeService, type HomeServiceOptions } from './HomeService';

export interface Clock {
  now: number;
  tick(ms?: number): number;
}

export function makeClock(start = Date.UTC(2026, 10, 18, 12, 0, 0)): Clock {
  const clock: Clock = {
    now: start,
    tick(ms = 1000) {
      clock.now += ms;
      return clock.now;
    },
  };
  return clock;
}

export function makeDb(): Db {
  const db = openBetterSqlite(':memory:');
  runMigrations(db);
  return db;
}

export function addAgent(db: Db, id: string, createdAt = 1): void {
  db.run('INSERT INTO agents (id, name, created_at) VALUES (?, ?, ?)', [
    id,
    `Agent ${id}`,
    createdAt,
  ]);
}

export function makeCatalog(): CatalogStore {
  return createCatalogStore(catalogItems);
}

export function realCatalog(): CatalogStore {
  const text = readFileSync(resolve(__dirname, '../../../assets/catalog/catalog.json'), 'utf8');
  const loaded = parseCatalog(text);
  if (!loaded.ok) throw new Error(loaded.error);
  return loaded.store;
}

let counter = 0;
export function seqIds(prefix = 'id'): () => string {
  return () => `${prefix}-${++counter}`;
}

export interface HomeRig {
  db: Db;
  clock: Clock;
  ledger: Ledger;
  catalog: CatalogStore;
  home: HomeService;
  views: HomeView[];
}

export function makeHome(
  options: Partial<HomeServiceOptions> & { agents?: string[]; beans?: number } = {},
): HomeRig {
  const db = options.db ?? makeDb();
  const clock = makeClock();
  const ledger = new Ledger({
    db,
    now: () => clock.now,
    newId: seqIds('l'),
    utcOffsetMinutes: () => 0,
  });
  const catalog = options.catalog ?? makeCatalog();
  options.agents?.forEach((id, i) => addAgent(db, id, i + 1));
  const views: HomeView[] = [];
  const home = new HomeService({
    db,
    ledger,
    catalog,
    now: () => clock.now,
    newId: seqIds('u'),
    onChanged: (v) => views.push(v),
    ...options,
  });
  home.start();
  if (options.beans) giveBeans(ledger, options.beans);
  return { db, clock, ledger, catalog, home, views };
}

// Put Beans in the wallet through the real ledger (as an achievement would).
export function giveBeans(ledger: Ledger, amount: number, key = `test-grant-${++counter}`): void {
  ledger.append({
    agentId: null,
    reason: 'achievement',
    sourceKey: `achievement:${key}`,
    sourceIds: [key],
    breakdown: [{ label: 'test', amount }],
  });
}
