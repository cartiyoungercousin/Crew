// The shop catalog as main sees it

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { normalizeCatalog, validateCatalog, type CatalogItem } from '@shared/home/catalog';
import type { CatalogLookup } from '@shared/home/layout';

export interface CatalogStore {
  version: string;
  items: readonly CatalogItem[];
  lookup: CatalogLookup;
  // Legacy utility items (monitoring mode only) that the catalog file still carries and the house
  // ignores.
  excluded: readonly string[];
}

export function createCatalogStore(
  items: readonly CatalogItem[],
  version?: string,
  excluded: readonly string[] = [],
): CatalogStore {
  const byId = new Map(items.map((i) => [i.id, i]));
  return {
    version: version ?? createHash('sha1').update(JSON.stringify(items)).digest('hex').slice(0, 12),
    items,
    lookup: (id) => byId.get(id),
    excluded,
  };
}

export type CatalogLoad = { ok: true; store: CatalogStore } | { ok: false; error: string };

export function parseCatalog(text: string): CatalogLoad {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `catalog.json is not valid JSON: ${(error as Error).message}` };
  }
  // The shipped file may still be schema 1 (utility items, deskSlot, old tier ids)
  const excluded = normalizeCatalog(json).excluded;
  const result = validateCatalog(json);
  if (!result.ok) {
    return {
      ok: false,
      error: `catalog.json is invalid: ${result.issues
        .slice(0, 5)
        .map((i) => `${i.path} ${i.message}`)
        .join('; ')}`,
    };
  }
  return {
    ok: true,
    store: createCatalogStore(
      result.value.items,
      createHash('sha1').update(text).digest('hex').slice(0, 12),
      excluded,
    ),
  };
}

export function loadCatalog(path: string): CatalogLoad {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    return { ok: false, error: `no catalog at ${path}: ${(error as Error).message}` };
  }
  return parseCatalog(text);
}
