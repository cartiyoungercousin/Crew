// Which desk is the busiest, for Ember to follow.

export interface DeskCandidate {
  /** The desk's slot index in the room's layout */
  desk: number;
  score: number;
  activeAt: number;
}

export function busiestDesk(candidates: readonly DeskCandidate[]): number | null {
  let best: DeskCandidate | null = null;
  for (const c of candidates) {
    if (c.score <= 0) continue;
    if (
      !best ||
      c.score > best.score ||
      (c.score === best.score && c.activeAt > best.activeAt) ||
      (c.score === best.score && c.activeAt === best.activeAt && c.desk < best.desk)
    )
      best = c;
  }
  return best ? best.desk : null;
}

/** The desk nearest a point (the user's beanbag): Ember's home. Null when there are no desks. */
export function nearestDesk(
  desks: readonly { x: number; z: number }[],
  at: { x: number; z: number },
): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  desks.forEach((d, i) => {
    const dist = Math.hypot(d.x - at.x, d.z - at.z);
    if (dist < bestD - 1e-9) {
      bestD = dist;
      best = i;
    }
  });
  return best;
}
