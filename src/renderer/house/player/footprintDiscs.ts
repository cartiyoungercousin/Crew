// A floor piece's footprint (world metres) as the discs the collision world understands

export interface FootprintRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Disc {
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
}

// how tall a floor piece is for the player's purposes: you cannot step onto it, and you cannot walk
// under it
const PIECE_HEIGHT = 1.2;
const MIN_SIDE = 0.12;

export function footprintDiscs(rect: FootprintRect, floorY: number): Disc[] {
  const w = rect.maxX - rect.minX;
  const d = rect.maxZ - rect.minZ;
  if (!(w >= MIN_SIDE && d >= MIN_SIDE)) return [];
  const along = w >= d ? 'x' : 'z';
  const long = Math.max(w, d);
  const short = Math.min(w, d);
  const r = short / 2;
  const cx = (rect.minX + rect.maxX) / 2;
  const cz = (rect.minZ + rect.maxZ) / 2;
  const y0 = floorY;
  const y1 = floorY + PIECE_HEIGHT;
  if (long <= short * 1.4) return [{ x: cx, z: cz, r: long / 2, y0, y1 }];
  // discs a radius apart from end to end: the gaps between them are far narrower than the player
  const count = Math.max(2, Math.ceil((long - short) / r) + 1);
  const start = (along === 'x' ? rect.minX : rect.minZ) + r;
  const step = (long - short) / (count - 1);
  return Array.from({ length: count }, (_, i) => {
    const t = start + i * step;
    return along === 'x' ? { x: t, z: cz, r, y0, y1 } : { x: cx, z: t, r, y0, y1 };
  });
}
