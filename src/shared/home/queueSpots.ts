export type QueueKind = 'watch' | 'lean' | 'sofa' | 'yard';

export interface QueueSpot {
  key: string;
  kind: QueueKind;
  level: number;
  x: number;
  z: number;
  yaw: number;
  // The station a watcher or a leaner waits for.
  stationUid?: string;
  /** The house spot index of a sofa seat (the director marks it held so nobody else sits there) */
  spotIndex?: number;
}

export const MIN_GAP = 0.85;

// How much each kind is liked
const KIND_RANK: Record<QueueKind, number> = { watch: 0, lean: 1, sofa: 2, yard: 3 };

export interface QueueRequest {
  spots: readonly QueueSpot[];
  // Keys of the spots somebody holds already.
  held: ReadonlySet<string>;
  // Where everybody stands or waits right now (the agent asking is not in the list)
  occupied: readonly { x: number; z: number; level: number }[];
  fullStations: ReadonlySet<string>;
  // Where the agent is.
  from: { x: number; z: number; level: number };
  allowYard: boolean;
}

export function spotFree(spot: QueueSpot, req: QueueRequest): boolean {
  if (req.held.has(spot.key)) return false;
  if (
    (spot.kind === 'watch' || spot.kind === 'lean') &&
    !req.fullStations.has(spot.stationUid ?? '')
  )
    return false;
  if (spot.kind === 'yard' && !req.allowYard) return false;
  for (const o of req.occupied) {
    if (o.level !== spot.level) continue;
    if (Math.hypot(o.x - spot.x, o.z - spot.z) < MIN_GAP) return false;
  }
  return true;
}

export function pickQueueSpot(req: QueueRequest): QueueSpot | null {
  let best: QueueSpot | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const s of req.spots) {
    if (!spotFree(s, req)) continue;
    const distance =
      Math.hypot(s.x - req.from.x, s.z - req.from.z) + Math.abs(s.level - req.from.level) * 12;
    const score = KIND_RANK[s.kind] * 1000 + distance;
    if (score < bestScore || (score === bestScore && best !== null && s.key < best.key)) {
      best = s;
      bestScore = score;
    }
  }
  return best;
}

export interface LeanItem {
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
}

export function leanPoints(item: LeanItem, count = 6): { x: number; z: number; yaw: number }[] {
  const radius = Math.hypot(item.w, item.d) / 2 + 0.95;
  const out: { x: number; z: number; yaw: number }[] = [];
  for (let k = 0; k < count; k++) {
    // alternate left and right of the front, then toward the back: the spots nearest the action
    // come first
    const step = Math.ceil(k / 2) * ((Math.PI * 2) / count);
    const a = item.yaw + (k % 2 === 0 ? step : -step);
    const x = item.x + Math.sin(a) * radius;
    const z = item.z + Math.cos(a) * radius;
    out.push({ x, z, yaw: Math.atan2(item.x - x, item.z - z) });
  }
  return out;
}

export function gridPoints(
  rect: { minX: number; maxX: number; minZ: number; maxZ: number },
  spacing: number,
  margin: number,
): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let z = rect.minZ + margin; z <= rect.maxZ - margin + 1e-9; z += spacing) {
    for (let x = rect.minX + margin; x <= rect.maxX - margin + 1e-9; x += spacing) {
      out.push({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
    }
  }
  return out;
}
