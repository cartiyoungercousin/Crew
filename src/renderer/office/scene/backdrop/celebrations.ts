export interface MergedLike {
  id: string;
  mergedSha: string | null;
}

export function newlyMerged(
  seen: Set<string>,
  reviews: readonly MergedLike[],
  primed: boolean,
): { count: number; primed: boolean } {
  let count = 0;
  for (const r of reviews) {
    if (!r.mergedSha || seen.has(r.id)) continue;
    seen.add(r.id);
    if (primed) count++;
  }
  return { count, primed: primed || reviews.length > 0 };
}
