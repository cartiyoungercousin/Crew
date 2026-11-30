// "Press the keys…" listens on the whole window

let stopCurrent: (() => void) | null = null;

export function claimKeyCapture(stop: () => void): () => void {
  if (stopCurrent !== null && stopCurrent !== stop) stopCurrent();
  stopCurrent = stop;
  return () => {
    if (stopCurrent === stop) stopCurrent = null;
  };
}
