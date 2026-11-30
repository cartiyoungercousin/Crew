export type FaceSlot =
  | 'wallA'
  | 'wainA'
  | 'wallB'
  | 'wainB'
  | 'floorA'
  | 'floorB'
  | 'accent'
  | 'curtain'
  | 'curtainFold';

const PARTNER: Partial<Record<FaceSlot, FaceSlot>> = { wallA: 'wallB', wainA: 'wainB' };

export function faceSlot<S extends FaceSlot>(
  slot: S | null,
  z: number,
  painted: ReadonlySet<string>,
  present: ReadonlySet<string>,
): S | FaceSlot | null {
  if (!slot || z >= -0.01) return slot;
  const partner = PARTNER[slot];
  if (!partner || !painted.has(partner) || present.has(partner)) return slot;
  return partner;
}
