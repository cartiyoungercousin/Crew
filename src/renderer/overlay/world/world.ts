// The 2D world the desk buddies live in

import { clamp } from './math';

export function standingHeightPx(workAreaHeight: number): number {
  return clamp(Math.round(workAreaHeight / 17), 56, 76);
}

export const HELPER_SCALE = 0.6;

export const FLOOR_PAD = 2;
// Depth lanes: minis are spread over a thin band so two walking past each other do not z-fight.
export const DEPTH_BAND = 9;

export type Surface = 'floor' | 'air' | 'held';

export class World {
  // Standing height of a normal mini (px).
  readonly unit: number;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.unit = standingHeightPx(height);
  }

  /** y of a standing mini's feet on the floor (depth 0 = the front lane) */
  get floorY(): number {
    return this.height - FLOOR_PAD;
  }

  minX(margin = this.unit * 0.35): number {
    return margin;
  }
  maxX(margin = this.unit * 0.35): number {
    return this.width - margin;
  }

  clampX(x: number, margin = this.unit * 0.35): number {
    return clamp(x, this.minX(margin), this.maxX(margin));
  }

  // A corner peek spot: the floor next to a wall.
  corner(side: 'L' | 'R', inset = this.unit * 0.55): number {
    return side === 'L' ? inset : this.width - inset;
  }

  /** The screen-centre x (needs-you minis come forward to the slot nearest this) */
  get centerX(): number {
    return this.width / 2;
  }

  floorYFor(depth: number): number {
    return this.floorY - clamp(depth, 0, 1) * DEPTH_BAND;
  }

  contains(x: number, y: number, margin = 0): boolean {
    return x >= -margin && y >= -margin && x <= this.width + margin && y <= this.height + margin;
  }
}
