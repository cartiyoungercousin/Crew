export interface Preview {
  text: string;
  deadline: number | null;
}

// Start a preview, or null when there is nothing worth sending (empty / whitespace).
export function startPreview(text: string, seconds: number, now: number): Preview | null {
  const clean = text.trim();
  if (clean === '') return null;
  return { text: clean, deadline: now + Math.max(1, seconds) * 1000 };
}

/** Whole seconds left (rounded up) for the visible countdown; null while stopped */
export function secondsLeft(preview: Preview, now: number): number | null {
  if (preview.deadline === null) return null;
  return Math.max(0, Math.ceil((preview.deadline - now) / 1000));
}

// True exactly when the countdown has run out and there is real text to send.
export function isDue(preview: Preview, now: number): boolean {
  return preview.deadline !== null && now >= preview.deadline && preview.text.trim() !== '';
}
