// What a saved or copied Wrapped picture is drawn from

export async function inputsAfterFace<T>(
  ready: () => boolean,
  current: () => T,
  waits: { pause: () => Promise<void>; redraw: () => Promise<void> },
  tries = 30,
): Promise<T> {
  for (let i = 0; i < tries && !ready(); i++) await waits.pause();
  await waits.redraw();
  return current();
}
