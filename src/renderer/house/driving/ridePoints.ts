import { VEHICLE_POINTS } from '../world/catalog/models/vehicles';

export interface RidePoints {
  // The steering wheel: its middle, its radius and how it leans.
  wheel?: { x: number; y: number; z: number; r: number; tilt: number };
  bars?: { x: number; y: number; z: number };
  feet?: { x: number; y: number; z: number };
  crank?: { y: number; z: number; r: number };
  // Where somebody too small for the seat stands: on the floorboard, holding on to the leg shield
  // under the bars
  board?: { y: number; z: number; hold: { x: number; y: number; z: number } };
  passenger: boolean;
}

export const SHORT_ARMS = 0.42;
// Has it something to hold on to for somebody with short arms?
export const fitsSmall = (itemId: string): boolean => {
  const p = ridePointsOf(itemId);
  return !p.bars || p.board !== undefined;
};

const POINTS: Readonly<Record<string, RidePoints>> = {
  carSports: {
    wheel: { x: -0.38, y: 0.64, z: -0.03, r: 0.16, tilt: -0.6 },
    feet: { x: 0.09, y: 0.26, z: 0.26 },
    passenger: true,
  },
  golfCart: {
    wheel: { x: -0.25, y: 1.06, z: 0.24, r: 0.14, tilt: -0.6 },
    feet: { x: 0.09, y: 0.46, z: 0.4 },
    passenger: true,
  },
  bicycle: {
    bars: { x: 0.25, y: 0.98, z: 0.29 },
    crank: { y: 0.3, z: -0.08, r: 0.15 },
    feet: { x: 0.11, y: 0.38, z: -0.08 },
    passenger: false,
  },
  moped: {
    bars: { x: 0.3, y: 1.06, z: 0.4 },
    feet: { x: 0.1, y: 0.37, z: 0.14 },
    board: { y: 0.32, z: 0.06, hold: { x: 0.15, y: 0.88, z: 0.37 } },
    passenger: false,
  },
};

const SHUT: RidePoints = { passenger: true };

export function ridePointsOf(itemId: string): RidePoints {
  // (the racer has one seat, in the middle)
  if (VEHICLE_POINTS[itemId]?.seat.x === 0 && !POINTS[itemId]) return { passenger: false };
  return POINTS[itemId] ?? SHUT;
}

export const hidesRiders = (itemId: string): boolean => VEHICLE_POINTS[itemId]?.open !== true;
