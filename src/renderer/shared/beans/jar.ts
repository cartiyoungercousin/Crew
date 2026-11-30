// The coffee jar on the office counter: how full it looks for a wallet balance

export const JAR_FULL_BEANS = 30_000;
const SOFT = 20;
/** Bean instances in the jar model (the jar shows the first `jarBeanCount` of them, bottom up) */
export const JAR_BEAN_SLOTS = 112;

export function jarFill(balance: number): number {
  const b = Math.max(0, Number.isFinite(balance) ? balance : 0);
  if (b === 0) return 0;
  return Math.min(1, Math.log1p(b / SOFT) / Math.log1p(JAR_FULL_BEANS / SOFT));
}

export function jarBeanCount(fill: number, slots = JAR_BEAN_SLOTS): number {
  if (!(fill > 0)) return 0;
  return Math.min(slots, Math.max(4, Math.round(fill * slots)));
}

export const GLOW_DECAY_MS = 900;
export const GLOW_PER_BEAN = 0.4;

// The glow now, from the glow at `since` ms ago (linear fade).
export function glowAfter(glow: number, elapsedMs: number): number {
  return Math.max(0, glow - elapsedMs / GLOW_DECAY_MS);
}
