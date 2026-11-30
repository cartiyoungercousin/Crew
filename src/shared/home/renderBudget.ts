import { MAX_RENDERED_AGENTS } from '../agent';

export const FAR_DISTANCE = 25;

export interface RenderCandidate {
  id: string;
  /** needs the user: always drawn when it can be seen */
  alert: boolean;
  distance: number;
}

export function pickRendered(
  candidates: readonly RenderCandidate[],
  max: number = MAX_RENDERED_AGENTS,
): Set<string> {
  if (candidates.length <= max) return new Set(candidates.map((c) => c.id));
  const sorted = [...candidates].sort(
    (a, b) =>
      Number(b.alert) - Number(a.alert) ||
      a.distance - b.distance ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return new Set(sorted.slice(0, Math.max(0, max)).map((c) => c.id));
}

export function isFar(distance: number, sameFloor: boolean): boolean {
  return !sameFloor || distance > FAR_DISTANCE;
}

export function takesStep(frame: number, index: number, far: boolean): boolean {
  return !far || (frame + index) % 2 === 0;
}
