// When the user last did something (a click or a key)

let last = Number.NEGATIVE_INFINITY;

export function noteGesture(nowMs: number = performance.now()): void {
  last = nowMs;
}

export function msSinceGesture(nowMs: number = performance.now()): number {
  return nowMs - last;
}

// Tests only: forget the last gesture.
export function resetGesture(): void {
  last = Number.NEGATIVE_INFINITY;
}
