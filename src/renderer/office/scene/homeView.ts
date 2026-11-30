// The default ("home") camera framing.

import { Vector3 } from 'three';
import { DESK_SIZE, DESK_TEMPLATE_CENTER, type OfficeLayout } from './deskLayout';

/** Isometric camera direction (from the target toward the camera); shared with OfficeScene */
export const CAMERA_DIRECTION = new Vector3(1, 0.92, 1).normalize();
const FORWARD = CAMERA_DIRECTION.clone().negate();
const RIGHT = new Vector3().crossVectors(FORWARD, new Vector3(0, 1, 0)).normalize();
const UP = new Vector3().crossVectors(RIGHT, FORWARD).normalize();

export const HOME_MARGIN = 0.35;
// How far (0..1) the home view leans from the desks toward the globe.
export const HOME_LEAN = 0.12;
// Height the framed region reaches (heads and the labels above them are inside it).
const REGION_HEIGHT = 2.3;
export const HOME_ZOOM_MIN = 0.62;
export const HOME_ZOOM_MAX = 1.43;
export const HOME_FIT = 1.1;

export interface HomeFrame {
  target: Vector3;
  halfW: number;
  halfH: number;
}

function seatRect(seat: { x: number; z: number }) {
  return {
    minX: seat.x - SEAT_REACH,
    maxX: seat.x + SEAT_REACH,
    minZ: seat.z - SEAT_REACH,
    maxZ: seat.z + SEAT_REACH,
  };
}
const SEAT_REACH = 0.45;

/** The part of the floor the home view is built around */
export function homeRegion(
  layout: OfficeLayout,
  extra: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null,
): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  const rects =
    layout.slots.length > 0
      ? [
          ...layout.slots.flatMap((s) => [s.footprint, seatRect(s.seat)]),
          // the lounge (a full room): whoever sits there is part of the picture
          ...layout.lounge.map((l) => seatRect(l.seat)),
        ]
      : [
          {
            minX: DESK_TEMPLATE_CENTER.x - DESK_SIZE.w / 2,
            maxX: DESK_TEMPLATE_CENTER.x + DESK_SIZE.w / 2,
            minZ: DESK_TEMPLATE_CENTER.z - DESK_SIZE.d / 2,
            maxZ: DESK_TEMPLATE_CENTER.z + DESK_SIZE.d / 2,
          },
        ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  // what the user dressed (Room panel): the view takes in the decor too, so a room that grew shows
  // its new floor
  if (extra) rects.push(extra);
  for (const r of rects) {
    minX = Math.min(minX, r.minX);
    maxX = Math.max(maxX, r.maxX);
    minZ = Math.min(minZ, r.minZ);
    maxZ = Math.max(maxZ, r.maxZ);
  }
  return {
    minX: minX - HOME_MARGIN,
    maxX: maxX + HOME_MARGIN,
    minZ: Math.max(0, minZ - HOME_MARGIN),
    maxZ: Math.min(layout.depth, maxZ + HOME_MARGIN),
  };
}

/** Where the home view looks and how big the region seems from the camera */
export function homeFrameFor(
  layout: OfficeLayout,
  extra: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null,
  /** World points the view must also take in (the side doors and their signs) */
  points: readonly { x: number; y: number; z: number }[] = [],
): HomeFrame {
  const r = homeRegion(layout, extra);
  const center = new Vector3((r.minX + r.maxX) / 2, REGION_HEIGHT / 2.8, (r.minZ + r.maxZ) / 2);
  const globe = layout.waypoints.globe;
  center.x += (globe.x - center.x) * HOME_LEAN;
  center.z += (globe.z - center.z) * HOME_LEAN;
  let halfW = 0;
  let halfH = 0;
  const p = new Vector3();
  for (const x of [r.minX, r.maxX])
    for (const z of [r.minZ, r.maxZ])
      for (const y of [0, REGION_HEIGHT]) {
        p.set(x, y, z).sub(center);
        halfW = Math.max(halfW, Math.abs(p.dot(RIGHT)));
        halfH = Math.max(halfH, Math.abs(p.dot(UP)));
      }
  for (const q of points) {
    p.set(q.x, q.y, q.z).sub(center);
    halfW = Math.max(halfW, Math.abs(p.dot(RIGHT)));
    halfH = Math.max(halfH, Math.abs(p.dot(UP)));
  }
  return { target: center, halfW, halfH };
}

// A framing of the whole floor (and the wall height above it): the "look what you got" shot after a
// level up
export function floorFrameFor(layout: Pick<OfficeLayout, 'width' | 'depth'>): HomeFrame {
  const center = new Vector3(layout.width / 2, REGION_HEIGHT / 2.8, layout.depth / 2);
  let halfW = 0;
  let halfH = 0;
  const p = new Vector3();
  for (const x of [0, layout.width])
    for (const z of [0, layout.depth])
      for (const y of [0, REGION_HEIGHT]) {
        p.set(x, y, z).sub(center);
        halfW = Math.max(halfW, Math.abs(p.dot(RIGHT)));
        halfH = Math.max(halfH, Math.abs(p.dot(UP)));
      }
  return { target: center, halfW, halfH };
}

export function homeZoom(frame: HomeFrame, viewW: number, viewH: number, min = HOME_ZOOM_MIN): number {
  const fit = Math.min(
    viewW / 2 / Math.max(1e-3, frame.halfW * HOME_FIT),
    viewH / 2 / Math.max(1e-3, frame.halfH * HOME_FIT),
  );
  return Math.min(HOME_ZOOM_MAX, Math.max(min, fit));
}
