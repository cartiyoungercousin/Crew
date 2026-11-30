// where a bot's prank can land on the user's fence (Crew House bot street, "bots can prank you
// back")

export const FENCE_FROM = 2;
export const FENCE_TO = 38;
export const GATE_CLEAR = 2.8;

/** The fence spots (lot-local x), left to right, for a gate at `gateX` */
export function prankSlots(gateX: number, count = 8): number[] {
  const cands: number[] = [];
  for (let x = FENCE_FROM; x <= FENCE_TO + 1e-6; x += 2)
    if (Math.abs(x - gateX) >= GATE_CLEAR) cands.push(x);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const k = Math.round((i * (cands.length - 1)) / Math.max(1, count - 1));
    out.push(cands[k] as number);
  }
  return out;
}

export function prankSlotX(slot: number, gateX: number): number {
  const s = prankSlots(gateX);
  return s[((slot % s.length) + s.length) % s.length] as number;
}
