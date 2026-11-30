import type { PortraitOverride } from '@shared/character';

export type Vec3 = readonly [number, number, number];

export interface PortraitSubject {
  kind: 'person' | 'animal';
  anchor: Vec3;
  /** World height of the highest point of the head (hair, ears) above the floor */
  top: number;
  height: number;
}

export interface PortraitCamera {
  position: Vec3;
  target: Vec3;
  /** vertical field of view in degrees */
  fov: number;
  headHeight: number;
  distance: number;
}

export const PORTRAIT_FOV = 24;

export const DEFAULT_DISTANCE = { person: 4.3, animal: 3.3 } as const;

const ELEVATION = { person: 0.04, animal: 0.1 } as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const finite = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);

export function headHeightOf(subject: PortraitSubject): number {
  const h = Math.max(0.05, finite(subject.height, 1));
  const above = finite(subject.top - subject.anchor[1], 0);
  return subject.kind === 'person'
    ? clamp(above, 0.1 * h, 0.26 * h)
    : clamp(above * 2, 0.25 * h, 0.7 * h);
}

export function portraitFraming(
  subject: PortraitSubject,
  override: PortraitOverride | null | undefined = null,
): PortraitCamera {
  const headHeight = headHeightOf(subject);
  const fov = override?.fov ?? PORTRAIT_FOV;
  const distance = (override?.distance ?? DEFAULT_DISTANCE[subject.kind]) * headHeight;
  // The face centre: halfway up a person's head from its bone; halfway between an animal's nose and
  // its head top.
  const centreY =
    subject.anchor[1] +
    (subject.kind === 'person' ? headHeight * 0.5 : headHeight * 0.25) +
    (override?.up ?? 0);
  const target: Vec3 = [subject.anchor[0], centreY, subject.anchor[2]];
  const yaw = ((override?.yaw ?? 0) * Math.PI) / 180;
  const position: Vec3 = [
    target[0] + Math.sin(yaw) * distance,
    target[1] + ELEVATION[subject.kind] * distance,
    target[2] + Math.cos(yaw) * distance,
  ];
  return { position, target, fov, headHeight, distance };
}

// World height covered by the portrait at the target distance (for tests and the contact sheet).
export function visibleHeight(camera: PortraitCamera): number {
  return 2 * camera.distance * Math.tan((camera.fov * Math.PI) / 360);
}

export async function retryOnce<T>(
  attempt: () => Promise<T | null>,
  delayMs: number,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onFail: (error: unknown) => void = () => undefined,
): Promise<T | null> {
  for (let i = 0; i < 2; i++) {
    try {
      const result = await attempt();
      if (result !== null) return result;
    } catch (error) {
      onFail(error);
    }
    if (i === 0) await wait(delayMs);
  }
  return null;
}
