import type { Vec2 } from '@shared/home/geometry';

export interface NameplateAgent {
  id: string;
  name: string;
  color: string;
}

// A work seat of the house as the director lists it.
export interface WorkSeatRef {
  itemUid: string;
  slot: number;
  // Lot-local position and facing (radians, 0 faces +z).
  at: Vec2;
  yaw: number;
  level: number;
  floorY: number;
  deskHeight: number;
}

export interface NameplateSpec {
  agentId: string;
  name: string;
  color: string;
  seat: WorkSeatRef;
}

export class WorkUsage {
  private counts = new Map<string, Map<string, number>>();

  record(agentId: string, itemUid: string, weight = 1): void {
    const m = this.counts.get(agentId) ?? new Map<string, number>();
    m.set(itemUid, (m.get(itemUid) ?? 0) + weight);
    this.counts.set(agentId, m);
  }

  // The spot the agent used most among `valid`, or null (ties go to the smaller uid so the choice
  // never flickers).
  top(agentId: string, valid: ReadonlySet<string>): string | null {
    const m = this.counts.get(agentId);
    if (!m) return null;
    let best: string | null = null;
    let bestN = 0;
    for (const [uid, n] of m) {
      if (!valid.has(uid)) continue;
      if (n > bestN || (n === bestN && best !== null && uid < best)) {
        best = uid;
        bestN = n;
      }
    }
    return best;
  }

  prune(agents: ReadonlySet<string>, spots: ReadonlySet<string>): void {
    for (const [agentId, m] of [...this.counts]) {
      if (!agents.has(agentId)) {
        this.counts.delete(agentId);
        continue;
      }
      for (const uid of [...m.keys()]) if (!spots.has(uid)) m.delete(uid);
      if (m.size === 0) this.counts.delete(agentId);
    }
  }

  toJSON(): Record<string, Record<string, number>> {
    return Object.fromEntries([...this.counts].map(([a, m]) => [a, Object.fromEntries(m)]));
  }

  static from(raw: unknown): WorkUsage {
    const usage = new WorkUsage();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return usage;
    for (const [agentId, spots] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof spots !== 'object' || spots === null || Array.isArray(spots)) continue;
      for (const [uid, n] of Object.entries(spots as Record<string, unknown>)) {
        if (typeof n === 'number' && Number.isFinite(n) && n > 0) usage.record(agentId, uid, n);
      }
    }
    return usage;
  }
}

// Who gets a plate, and on which seat.
export function chooseNameplates(
  agents: readonly NameplateAgent[],
  pins: Readonly<Record<string, string>>,
  usage: WorkUsage,
  seats: readonly WorkSeatRef[],
): NameplateSpec[] {
  const byItem = new Map<string, WorkSeatRef[]>();
  for (const s of seats) {
    const list = byItem.get(s.itemUid) ?? [];
    list.push(s);
    byItem.set(s.itemUid, list);
  }
  for (const list of byItem.values()) list.sort((a, b) => a.slot - b.slot);
  const valid = new Set(byItem.keys());
  const taken = new Set<string>();
  const out: NameplateSpec[] = [];
  const wanted = agents.map((a) => {
    const pinned = pins[a.id];
    const uid = pinned && valid.has(pinned) ? pinned : usage.top(a.id, valid);
    return { agent: a, uid, pinned: !!pinned && valid.has(pinned) };
  });
  // pinned agents choose first, then everyone by id: stable between runs
  wanted.sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || a.agent.id.localeCompare(b.agent.id),
  );
  for (const { agent, uid } of wanted) {
    if (!uid) continue;
    const seat = (byItem.get(uid) ?? []).find((s) => !taken.has(`${s.itemUid}:${s.slot}`));
    if (!seat) continue;
    taken.add(`${seat.itemUid}:${seat.slot}`);
    out.push({ agentId: agent.id, name: agent.name, color: agent.color, seat });
  }
  return out;
}

export function plateTransform(seat: WorkSeatRef): {
  x: number;
  y: number;
  z: number;
  yawDeg: number;
} {
  const reach = 0.5;
  return {
    x: seat.at.x + Math.sin(seat.yaw) * reach,
    y: seat.floorY + seat.deskHeight,
    z: seat.at.z + Math.cos(seat.yaw) * reach,
    yawDeg: ((((seat.yaw * 180) / Math.PI + 180) % 360) + 360) % 360,
  };
}
