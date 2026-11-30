// The reservation ledger: who is using which part of the window, and until when.

import { polysOverlap, type Poly } from './zoneGeometry';

export interface Zones {
  ground: readonly Poly[];
  air: readonly Poly[];
  solid?: readonly Poly[];
  // The room's drawn footprint with a margin (floor, walls, the plinth's ledge), held for good
  room?: readonly Poly[];
}

export const NO_ZONES: Zones = { ground: [], air: [] };

export function zonesOverlap(a: Zones, b: Zones): boolean {
  return (
    polysOverlap(a.ground, b.ground) ||
    polysOverlap(a.air, b.air) ||
    polysOverlap(a.solid ?? [], b.room ?? []) ||
    polysOverlap(a.room ?? [], b.solid ?? [])
  );
}

export function zonesEmpty(z: Zones): boolean {
  return z.ground.length === 0 && z.air.length === 0 && !z.room?.length;
}

export interface Reservation {
  // A counter, unique per ledger.
  id: number;
  owner: string;
  zones: Zones;
  // Active seconds: it holds the zones from t0 up to (not including) t1.
  t0: number;
  t1: number;
}

export class Ledger {
  private readonly live: Reservation[] = [];
  private nextId = 0;

  held(): readonly Reservation[] {
    return this.live;
  }

  conflicts(zones: Zones, t0: number, t1: number): Reservation[] {
    if (zonesEmpty(zones)) return [];
    return this.live.filter((r) => r.t0 < t1 && t0 < r.t1 && zonesOverlap(r.zones, zones));
  }

  // Would this request succeed?
  free(zones: Zones, t0: number, t1: number): boolean {
    if (zonesEmpty(zones)) return true;
    for (const r of this.live) {
      if (r.t0 < t1 && t0 < r.t1 && zonesOverlap(r.zones, zones)) return false;
    }
    return true;
  }

  // Take the zones for the window, or null when someone else has any part of them then.
  reserve(owner: string, zones: Zones, t0: number, t1: number): Reservation | null {
    if (!(t1 > t0)) return null;
    if (!this.free(zones, t0, t1)) return null;
    const r: Reservation = { id: ++this.nextId, owner, zones, t0, t1 };
    this.live.push(r);
    return r;
  }

  release(id: number): boolean {
    const i = this.live.findIndex((r) => r.id === id);
    if (i < 0) return false;
    this.live.splice(i, 1);
    return true;
  }

  endAt(id: number, t1: number): void {
    const r = this.live.find((x) => x.id === id);
    if (r) r.t1 = Math.max(r.t0, Math.min(r.t1, t1));
  }

  prune(now: number): number {
    let n = 0;
    for (let i = this.live.length - 1; i >= 0; i--) {
      if (this.live[i]!.t1 <= now) {
        this.live.splice(i, 1);
        n++;
      }
    }
    return n;
  }

  clear(): void {
    this.live.length = 0;
  }

  violations(): [Reservation, Reservation][] {
    const bad: [Reservation, Reservation][] = [];
    for (let i = 0; i < this.live.length; i++) {
      for (let j = i + 1; j < this.live.length; j++) {
        const a = this.live[i]!;
        const b = this.live[j]!;
        if (a.t0 < b.t1 && b.t0 < a.t1 && zonesOverlap(a.zones, b.zones)) bad.push([a, b]);
      }
    }
    return bad;
  }
}
