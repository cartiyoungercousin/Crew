// How a door leaf moves (Crew House C6)

export const OPEN_RADIUS = 1.7;
export const CLOSE_RADIUS = 2.5;
export const OPEN_ANGLE = (95 * Math.PI) / 180;
export const SWING_RATE = 4.5;

export function doorWanted(wasOpen: boolean, nearest: number | null): boolean {
  if (nearest === null) return false;
  return wasOpen ? nearest < CLOSE_RADIUS : nearest < OPEN_RADIUS;
}

export function stepDoor(angle: number, target: number, dt: number, reduced: boolean): number {
  if (reduced) return target;
  const d = target - angle;
  const step = SWING_RATE * dt;
  if (Math.abs(d) <= step) return target;
  return angle + Math.sign(d) * step;
}

export function swingSign(
  door: { x: number; z: number; yaw: number },
  who: { x: number; z: number },
): 1 | -1 {
  const side = (who.x - door.x) * Math.sin(door.yaw) + (who.z - door.z) * Math.cos(door.yaw);
  return side >= 0 ? 1 : -1;
}
