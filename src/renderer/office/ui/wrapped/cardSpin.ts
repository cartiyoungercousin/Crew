// How the Wrapped card moves when it is handled (MetalCard.tsx), as plain numbers

import { REST_LIGHT, type CardLight } from './cardMetal';

/** The card's angles, and how fast they change (degrees a second) */
export interface CardPose {
  rx: number;
  ry: number;
  vx: number;
  vy: number;
}

// How long a throw carries on, as the seconds of its speed that still count.
const THROW = 0.32;
// A throw never spins the card more than this many half turns.
const MAX_HALF_TURNS = 6;

export function restAngle(ry: number, vy: number): number {
  const carried = Math.max(-MAX_HALF_TURNS * 180, Math.min(MAX_HALF_TURNS * 180, vy * THROW));
  const flat = Math.round((ry + carried) / 180) * 180;
  return flat === 0 ? 0 : flat; // never -0
}

const STIFFNESS = 70;
const DAMPING = 12.5;

export function settle(pose: CardPose, target: { rx: number; ry: number }, dt: number): boolean {
  // small fixed steps, so a slow frame cannot make the spring jump
  const n = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    pose.vx += ((target.rx - pose.rx) * STIFFNESS - pose.vx * DAMPING) * h;
    pose.vy += ((target.ry - pose.ry) * STIFFNESS - pose.vy * DAMPING) * h;
    pose.rx += pose.vx * h;
    pose.ry += pose.vy * h;
  }
  const near =
    Math.abs(target.rx - pose.rx) < 0.04 &&
    Math.abs(target.ry - pose.ry) < 0.04 &&
    Math.abs(pose.vx) < 0.6 &&
    Math.abs(pose.vy) < 0.6;
  if (!near) return true;
  pose.rx = target.rx;
  pose.ry = target.ry;
  pose.vx = 0;
  pose.vy = 0;
  return false;
}

export function tiltFor(u: number, v: number): { rx: number; ry: number } {
  const c = (t: number): number => Math.max(-1, Math.min(1, t * 2 - 1));
  return { rx: -c(v) * 7, ry: c(u) * 10 };
}

const rad = (deg: number): number => (deg * Math.PI) / 180;
const clamp1 = (v: number): number => Math.max(-1, Math.min(1, v));

export function lightAt(rx: number, ry: number): CardLight {
  // the back is a front that has been turned by 180: its own angle is what is left over
  const own = ry - Math.round(ry / 180) * 180;
  return {
    x: clamp1(REST_LIGHT.x + Math.sin(rad(own)) * 2.1),
    y: clamp1(REST_LIGHT.y + Math.sin(rad(rx)) * 1.7),
  };
}

export function edgeLight(ry: number): number {
  return 0.35 + 0.65 * Math.abs(Math.sin(rad(ry)));
}
