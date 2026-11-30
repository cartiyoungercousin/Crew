import catalogJson from '../../../../assets/catalog/catalog.json';
import { validateCatalog, type CatalogItem } from '@shared/home/catalog';
import type { CatalogLookup } from '@shared/home/layout';
import { fitY } from './houseFit';

function load(): readonly CatalogItem[] {
  const result = validateCatalog(catalogJson);
  if (!result.ok) {
    console.warn('Crew House catalog is invalid; the house will be empty:', result.issues[0]);
    return [];
  }
  // the house draws a few kit models at real proportions (houseFit.ts): their heights follow
  return result.value.items.map((item) =>
    fitY(item.id) === 1
      ? item
      : { ...item, height: Math.round(item.height * fitY(item.id) * 1000) / 1000 },
  );
}

export const HOUSE_CATALOG: readonly CatalogItem[] = load();

const byId = new Map(HOUSE_CATALOG.map((item) => [item.id, item]));

export const catalogLookup: CatalogLookup = (id) => byId.get(id);
