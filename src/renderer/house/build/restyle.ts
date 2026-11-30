// Restyling a placed piece in build mode (Crew House, pure, tested)

import type { CatalogItem } from '@shared/home/catalog';

export interface StyleChoice {
  id: string | null;
  name: string;
  /** #RRGGBB for the swatch (the own look has none: the HUD draws the thumbnail's tone) */
  swatch: string | null;
}

export function styleChoices(cat: Pick<CatalogItem, 'variants'> | undefined): StyleChoice[] {
  if (!cat || cat.variants.length === 0) return [];
  return [
    { id: null, name: 'Original', swatch: null },
    ...cat.variants.map((v) => ({ id: v.id, name: v.name, swatch: v.swatch })),
  ];
}

export function nextStyle(
  cat: Pick<CatalogItem, 'variants'> | undefined,
  current: string | null,
  dir: 1 | -1,
): string | null {
  const choices = styleChoices(cat);
  if (choices.length === 0) return current;
  const at = Math.max(
    0,
    choices.findIndex((c) => c.id === current),
  );
  const next = (at + dir + choices.length) % choices.length;
  return (choices[next] as StyleChoice).id;
}

export function restyleLabel(itemName: string, choice: StyleChoice | undefined): string {
  return `Restyled the ${itemName.toLowerCase()}${choice ? `: ${choice.name}` : ''}`;
}
