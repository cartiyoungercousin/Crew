export interface Timers {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

export const realTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface Coalescer {
  poke(): void;
  // Hold callbacks back (a tile out of view) or let them through again; a held change fires on
  // resume.
  setPaused(paused: boolean): void;
  cancel(): void;
}

export function createCoalescer(
  fire: () => void,
  intervalMs: number,
  timers: Timers = realTimers,
): Coalescer {
  let last = -Infinity;
  let handle: unknown = null;
  let dirty = false;
  let paused = false;

  const run = (): void => {
    handle = null;
    if (paused || !dirty) return;
    dirty = false;
    last = timers.now();
    fire();
  };

  const schedule = (): void => {
    if (handle !== null) return;
    const wait = Math.max(0, last + intervalMs - timers.now());
    if (wait === 0) run();
    else handle = timers.setTimeout(run, wait);
  };

  return {
    poke() {
      dirty = true;
      if (!paused) schedule();
    },
    setPaused(next) {
      paused = next;
      if (!paused && dirty) schedule();
    },
    cancel() {
      if (handle !== null) timers.clearTimeout(handle);
      handle = null;
      dirty = false;
    },
  };
}
