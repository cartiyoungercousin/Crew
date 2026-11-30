// The audible ring: a few chirps spaced out, then silence (the call itself stays up until it is
// handled)

import { RING_CHIRPS, RING_CHIRP_GAP_MS } from '@shared/calls';

export function chirpTimes(
  chirps: number = RING_CHIRPS,
  gapMs: number = RING_CHIRP_GAP_MS,
): number[] {
  return Array.from({ length: Math.max(0, chirps) }, (_, i) => i * gapMs);
}
