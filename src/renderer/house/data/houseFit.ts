export const HOUSE_FIT: Readonly<Record<string, readonly [number, number, number]>> = {
  // the work desk: 0.60 -> 0.74 high (0.62 clear under the top: room for the knees)
  desk: [1, 1.233, 1],
  // the corner desk: 0.67 -> 0.74
  deskCorner: [1, 1.105, 1],
  // the bench desk was the kit desk scaled up whole (1.15 high): back to a desk's height
  benchDesk: [1, 0.643, 1],
  // the dining tables (work seats round them, the 0.45 chairs pulled in): a dining table's 0.74
  table: [1, 1.345, 1],
  tableCross: [1, 1.072, 1],
  tableCloth: [1, 1.12, 1],
  // the swivel chair: seat 0.27 -> 0.42, back 0.70 -> 1.12, a little wider to match
  chairDesk: [1.3, 1.6, 1.3],
};

// The vertical stretch of an item in the house (1 for the rest).
export function fitY(id: string): number {
  return HOUSE_FIT[id]?.[1] ?? 1;
}
