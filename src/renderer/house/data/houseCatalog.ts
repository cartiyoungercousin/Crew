import catalogJson from '../../../../assets/catalog/catalog.json';
import { validateCatalog, type CatalogItem } from '@shared/home/catalog';
import type { CatalogLookup } from '@shared/home/layout';

function load(): readonly CatalogItem[] {
  const result = validateCatalog(catalogJson);
  if (!result.ok) {
    console.warn('Crew House catalog is invalid; the house will be empty:', result.issues[0]);
    return [];
  }
  return result.value.items;
}

export const HOUSE_CATALOG: readonly CatalogItem[] = load();

const byId = new Map(HOUSE_CATALOG.map((item) => [item.id, item]));

export const catalogLookup: CatalogLookup = (id) => byId.get(id);
