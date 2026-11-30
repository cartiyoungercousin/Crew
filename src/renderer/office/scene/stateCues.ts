// What each agent's desk says about its state, as plain data

import type { VisualState } from '@shared/agent';
import type { OffTrackKind } from '@shared/offTrack';

export type CueScreen =
  | 'none'
  | 'code'
  | 'thinking'
  | 'reading'
  | 'terminal'
  | 'web'
  | 'prompt'
  | 'check'
  | 'error'
  | 'blocked'
  | 'helpers'
  | 'sleep';

export type CueMotion = 'none' | 'scroll' | 'sweep' | 'dots' | 'drift' | 'pulse';

export type LampMode = 'ambient' | 'lit' | 'rest' | 'attention';

export type TailTone = 'code' | 'terminal' | 'error';

export interface DeskCue {
  screen: CueScreen;
  motion: CueMotion;
  lamp: LampMode;
  tone: TailTone;
  /** A small prop on the desk: the agent looks off track */
  prop: 'none' | 'cone';
}

const SCREEN_OF: Record<VisualState, CueScreen> = {
  idle: 'sleep',
  thinking: 'thinking',
  reading: 'reading',
  editing: 'code',
  running: 'terminal',
  web: 'web',
  needs_approval: 'prompt',
  error: 'error',
  blocked: 'blocked',
  done: 'check',
  subagent: 'helpers',
};

const MOTION_OF: Record<CueScreen, CueMotion> = {
  none: 'none',
  code: 'scroll',
  thinking: 'dots',
  reading: 'none',
  terminal: 'sweep',
  web: 'none',
  prompt: 'pulse',
  check: 'none',
  error: 'none',
  blocked: 'none',
  helpers: 'none',
  sleep: 'drift',
};

const LAMP_OF: Record<VisualState, LampMode> = {
  idle: 'rest',
  thinking: 'lit',
  reading: 'lit',
  editing: 'lit',
  running: 'lit',
  web: 'lit',
  needs_approval: 'attention',
  error: 'rest',
  blocked: 'rest',
  done: 'rest',
  subagent: 'lit',
};

export function cueFor(visual: VisualState | null, offTrack: OffTrackKind | null): DeskCue {
  const prop = offTrack ? 'cone' : 'none';
  if (visual === null)
    return { screen: 'none', motion: 'none', lamp: 'ambient', tone: 'terminal', prop };
  const screen = SCREEN_OF[visual];
  return { screen, motion: MOTION_OF[screen], lamp: LAMP_OF[visual], tone: toneOf(screen), prop };
}

/** The colours of the output text */
export function toneOf(screen: CueScreen): TailTone {
  return screen === 'code' ? 'code' : screen === 'error' ? 'error' : 'terminal';
}

export function pulses(cue: DeskCue): boolean {
  return cue.motion === 'pulse' || cue.lamp === 'attention';
}

export function moves(cue: DeskCue): boolean {
  return cue.motion !== 'none' || cue.lamp === 'attention';
}

export const PULSE_PERIOD_S = 3.6;
export const SWEEP_PERIOD_S = 2.6;
// Seconds each of the three thinking dots stays lit.
export const DOT_STEP_S = 0.9;
export const SCROLL_PER_S = 0.045;

export function pulse01(t: number): number {
  return 0.5 - 0.5 * Math.cos((t / PULSE_PERIOD_S) * Math.PI * 2);
}

/** 0..1 sweeping along the progress track, then starting over */
export function sweep01(t: number): number {
  const k = (t / SWEEP_PERIOD_S) % 1;
  return k < 0 ? k + 1 : k;
}

// which of the three dots is lit (0, 1, 2).
export function dotLit(t: number): number {
  return Math.floor(Math.max(0, t) / DOT_STEP_S) % 3;
}

export function triangle(x: number): number {
  return Math.abs((((x % 2) + 2) % 2) - 1) * 2 - 1;
}

export const LAMP_LIT_DAY = 0.8;
/** A resting desk's lamp, at night (by day it is off) */
export const LAMP_REST_NIGHT = 0.3;

export interface LampLevel {
  // 0 = off, 1 = full glow.
  level: number;
  // The warm amber of "needs you" instead of the lamp's own gold.
  amber: boolean;
}

export function lampLevel(mode: LampMode, ambient: number, t: number, still: boolean): LampLevel {
  const a = Math.min(1, Math.max(0, ambient));
  switch (mode) {
    case 'ambient':
      return { level: a, amber: false };
    case 'lit':
      return { level: LAMP_LIT_DAY + (1 - LAMP_LIT_DAY) * a, amber: false };
    case 'rest':
      return { level: LAMP_REST_NIGHT * a, amber: false };
    case 'attention':
      return { level: still ? 0.9 : 0.5 + 0.5 * pulse01(t), amber: true };
  }
}

const CARD_GAIN: Record<CueScreen, number> = {
  none: 1,
  code: 1.2,
  thinking: 1.1,
  reading: 0.95,
  terminal: 1.2,
  web: 1.1,
  prompt: 1.05,
  check: 1.15,
  error: 1.15,
  blocked: 1.0,
  helpers: 1.1,
  sleep: 0.78,
};

/** The glow of a card now: constant, except the prompt card that breathes with the lamp */
export function cardGain(screen: CueScreen, t: number, still: boolean): number {
  if (screen === 'prompt' && !still) return 0.92 + 0.2 * pulse01(t);
  return CARD_GAIN[screen];
}

// The monitor shows its output text (not its card) once it is at least this wide on screen
export const NEAR_ON_PX = 125;
export const NEAR_OFF_PX = 100;

export function isNear(prev: boolean, displayPx: number): boolean {
  return prev ? displayPx >= NEAR_OFF_PX : displayPx >= NEAR_ON_PX;
}

// The width of a monitor's display on screen (px) for a camera that draws one world unit as
// `pxPerUnit` pixels
export function displayPixels(pxPerUnit: number, worldWidth: number): number {
  // (measured on the kit's monitor: its display is about this wide on screen at 1 world unit =
  // pxPerUnit)
  return pxPerUnit * worldWidth;
}

export const PROP_EASE_S = 0.45;

export function propAmount(current: number, on: boolean, dt: number): number {
  const target = on ? 1 : 0;
  const step = Math.max(0, dt) / PROP_EASE_S;
  const next = current + Math.sign(target - current) * Math.min(Math.abs(target - current), step);
  return Math.abs(target - next) < 0.001 ? target : next;
}
