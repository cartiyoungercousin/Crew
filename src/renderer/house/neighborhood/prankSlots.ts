// where a bot's prank can land on the user's fence (Crew House bot street, "bots can prank you
// back")

export const FENCE_FROM = 2;
export const FENCE_TO = 38;
export const GATE_CLEAR = 2.8;

/** The clear space either side of a drive's opening (half a stencil) */
export const DRIVE_CLEAR = 1;

export interface FenceOpening {
  oa: number;
  ob: number;
}

export function prankSlots(
  gateX: number,
  count = 8,
  drives: readonly FenceOpening[] = [],
): number[] {
  const cands: number[] = [];
  for (let x = FENCE_FROM; x <= FENCE_TO + 1e-6; x += 2)
    if (
      Math.abs(x - gateX) >= GATE_CLEAR &&
      !drives.some((d) => x > d.oa - DRIVE_CLEAR && x < d.ob + DRIVE_CLEAR)
    )
      cands.push(x);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const k = Math.round((i * (cands.length - 1)) / Math.max(1, count - 1));
    out.push(cands[k] as number);
  }
  return out;
}

export function prankSlotX(
  slot: number,
  gateX: number,
  drives: readonly FenceOpening[] = [],
): number {
  const s = prankSlots(gateX, 8, drives);
  return s[((slot % s.length) + s.length) % s.length] as number;
}
