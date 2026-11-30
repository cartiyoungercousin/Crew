// Where something is on screen as normalized device x, for panning sound with a character

export function ndcX(px: number, width: number): number | null {
  if (!(width > 0) || !Number.isFinite(px)) return null;
  if (px < 0 || px > width) return null;
  return (px / width) * 2 - 1;
}
