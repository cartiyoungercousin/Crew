// Where an agent sits to work at a desk or a table (Crew House, pure, tested).
// is a separate piece the user (or the starter home) put down beside it

/** The seated body of a house character (1.62 tall, metres), what the tests check the fit with */
export const SEATED = {
  thigh: 0.37,
  thighThick: 0.14,
  torsoFront: 0.13,
  // The knee's own radius, past the thigh's end.
  knee: 0.06,
} as const;

/** How thick a desk's top is, under its surface (the kit desks and tables are 0.1 to 0.12) */
export const TOP_THICK = 0.12;
export const CHAIR_REACH = 0.7;
const SLIDE = 0.07;
const KEYS_IN = 0.17;
const REACH = 0.4;

export interface FitDesk {
  x: number;
  z: number;
  yaw: number;
  // Footprint (before the turn) and its offset.
  w: number;
  d: number;
  dx: number;
  dz: number;
  top: number;
}

export interface FitChair {
  x: number;
  z: number;
  yaw: number;
  /** The seat's height above the floor and where its middle is in the chair's frame (z forward) */
  seat: number;
  seatZ: number;
}

export interface DeskSeat {
  // Where the hips are (lot metres), the way the agent faces (toward the desk) and the seat's
  // height
  x: number;
  z: number;
  yaw: number;
  seat: number;
  keys: { x: number; z: number; y: number };
  edge: number;
  /** The chair it sits on, if any */
  onChair: boolean;
}

// The distance from a point along a direction to where it meets a desk's footprint (Infinity if it
// misses)
export function rayToDesk(desk: FitDesk, x: number, z: number, fx: number, fz: number): number {
  // into the desk's frame: local = R(-yaw) (p - origin) - offset
  const c = Math.cos(desk.yaw);
  const s = Math.sin(desk.yaw);
  const px = x - desk.x;
  const pz = z - desk.z;
  const lx = px * c - pz * s - desk.dx;
  const lz = px * s + pz * c - desk.dz;
  const dx = fx * c - fz * s;
  const dz = fx * s + fz * c;
  const hx = desk.w / 2;
  const hz = desk.d / 2;
  let t0 = -Infinity;
  let t1 = Infinity;
  for (const [p, d, h] of [
    [lx, dx, hx],
    [lz, dz, hz],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p) > h) return Infinity;
      continue;
    }
    const a = (-h - p) / d;
    const b = (h - p) / d;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (t1 < Math.max(0, t0)) return Infinity;
  return Math.max(0, t0);
}

export function kneeRoom(desk: FitDesk, seat: number): boolean {
  return desk.top - TOP_THICK >= seat + SEATED.thighThick;
}

export function matchChair(
  spot: { x: number; z: number },
  chairs: readonly FitChair[],
): FitChair | null {
  let best: FitChair | null = null;
  let bestD = CHAIR_REACH;
  for (const ch of chairs) {
    const sx = ch.x + Math.sin(ch.yaw) * ch.seatZ;
    const sz = ch.z + Math.cos(ch.yaw) * ch.seatZ;
    const d = Math.hypot(sx - spot.x, sz - spot.z);
    if (d < bestD) {
      bestD = d;
      best = ch;
    }
  }
  return best;
}

export function deskSeat(
  spot: { x: number; z: number; yaw: number },
  desk: FitDesk,
  chair: FitChair | null,
  fallbackSeat = 0.45,
): DeskSeat {
  const fx = Math.sin(spot.yaw);
  const fz = Math.cos(spot.yaw);
  let x = spot.x;
  let z = spot.z;
  let seat = fallbackSeat;
  if (chair) {
    x = chair.x + Math.sin(chair.yaw) * chair.seatZ;
    z = chair.z + Math.cos(chair.yaw) * chair.seatZ;
    seat = chair.seat;
  }
  let edge = rayToDesk(desk, x, z, fx, fz);
  if (!Number.isFinite(edge)) edge = rayToDesk(desk, spot.x, spot.z, fx, fz);
  if (!Number.isFinite(edge)) edge = 0.4;
  const room = kneeRoom(desk, seat);
  const min = room ? SEATED.torsoFront + 0.07 : SEATED.thigh + SEATED.knee + 0.03;
  let move = 0;
  if (edge < min) move = edge - min;
  else if (edge > REACH && room) move = Math.min(edge - REACH, chair ? SLIDE : edge - REACH);
  x += fx * move;
  z += fz * move;
  edge -= move;
  const keysIn = edge + KEYS_IN;
  return {
    x,
    z,
    yaw: spot.yaw,
    seat,
    keys: { x: x + fx * keysIn, z: z + fz * keysIn, y: desk.top },
    edge,
    onChair: !!chair,
  };
}
