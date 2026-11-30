// Crew House gives its GPU memory back after a while hidden

export const RELEASE_AFTER_MS = 2 * 60 * 1000;

export function releaseWhenSafe(
  holdsWork: () => boolean,
  release: () => void,
  wait: number = RELEASE_AFTER_MS,
): () => void {
  let id: ReturnType<typeof setTimeout> | null = null;
  const check = (): void => {
    id = null;
    if (holdsWork()) id = setTimeout(check, wait);
    else release();
  };
  id = setTimeout(check, wait);
  return () => {
    if (id !== null) clearTimeout(id);
    id = null;
  };
}
