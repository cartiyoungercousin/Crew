// Measurements of a rig's legs, used to sit it on the chair at the right height.

import type { CharacterRig } from './CharacterRig';

export interface RigMetrics {
  /** Hips height at rest, world units */
  hipsY: number;
  sitDrop: number;
  /** Height of the seat surface: just under the thighs */
  seatY: number;
}

const SEATED_FLEX = 1.5;
// Thigh thickness near the hip, as a fraction of standing height (the seat sits just under it).
const THIGH_RADIUS = 0.042;

export function measureRig(rig: CharacterRig): RigMetrics {
  if (rig.metrics) return rig.metrics; // a rig that is not a humanoid (animals) says it itself
  const hips = rig.getBone('hips');
  const knee = rig.getBone('leftLowerLeg');
  const k = rig.scale;
  const hipsY = (hips?.position.y ?? rig.height * 0.5) * k;
  const thigh = Math.abs(knee?.position.y ?? -rig.height * 0.2) * k;
  const sitDrop = thigh * (1 - Math.cos(SEATED_FLEX));
  return { hipsY, sitDrop, seatY: hipsY - sitDrop - rig.height * THIGH_RADIUS };
}
