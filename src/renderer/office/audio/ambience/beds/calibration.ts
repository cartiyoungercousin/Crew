import type { BedKind } from '../mixer';

export const BED_CALIBRATION_DB: Readonly<Record<BedKind, number>> = {
  waterfall: -14.7,
  stream: -11.6,
  fountain: -9.2,
  rain: -12.5,
  wind: -10.3,
  leaves: 6.1,
  birds: -11.1,
  'night-insects': 0.1,
  waves: -12.6,
  city: -13.6,
  fire: -9.3,
  room: -2.8,
};

export const calibrationGain = (kind: BedKind): number =>
  Math.pow(10, BED_CALIBRATION_DB[kind] / 20);
