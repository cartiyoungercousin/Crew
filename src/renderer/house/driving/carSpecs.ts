// How each vehicle of the catalog drives: its footprint, its wheelbase and its pace

import type { CatalogItem } from '@shared/home/catalog';
import { isBike } from '@shared/home/catalogExtras';

export interface CarSpec {
  id: string;
  /** Half the width and half the length of the body (m) */
  hx: number;
  hz: number;
  height: number;
  wheelbase: number;
  /** Top speed forward and in reverse (m/s), and how hard it pulls away (m/s²) */
  max: number;
  reverse: number;
  accel: number;
  bike: boolean;
}

const PACE: Readonly<Record<string, readonly [max: number, reverse: number, accel: number]>> = {
  carSports: [14, 4, 6.5],
  carRaceFuture: [14, 4, 7],
  carSportsSedan: [12.5, 4, 5.5],
  carElectricSuv: [11.5, 4, 5.5],
  carClassic: [10, 3.5, 3.6],
  golfCart: [6.5, 2.5, 3],
  moped: [9, 1.5, 3.8],
  bicycle: [6.5, 1.2, 2.6],
};
const CAR_PACE = [11, 3.5, 4.6] as const;

/** Half a bike's width for what it runs into: its body */
const BIKE_HALF = 0.22;

const MARGIN = 0.05;

/** the driving numbers of a catalog vehicle, or null when it is not one */
export function carSpecOf(
  cat: Pick<CatalogItem, 'id' | 'category' | 'tags' | 'footprint' | 'height'>,
): CarSpec | null {
  if (cat.category !== 'car' || !cat.footprint) return null;
  const { w, d } = cat.footprint;
  const [max, reverse, accel] = PACE[cat.id] ?? CAR_PACE;
  const bike = isBike(cat.tags);
  return {
    id: cat.id,
    hx: bike ? Math.min(BIKE_HALF, w / 2 - MARGIN) : w / 2 - MARGIN,
    hz: d / 2 - MARGIN,
    height: cat.height,
    wheelbase: d * 0.58,
    max,
    reverse,
    accel,
    bike,
  };
}
