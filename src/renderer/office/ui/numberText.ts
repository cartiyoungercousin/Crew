// What a number box makes of the text in it.

/** The whole number the text says, when it is one the setting takes */
export function typedNumber(text: string, min: number, max: number): number | null {
  if (text.trim() === '') return null;
  const n = Math.round(Number(text));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export function settledNumber(text: string, min: number, max: number): number | null {
  if (text.trim() === '') return null;
  const n = Math.round(Number(text));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}
