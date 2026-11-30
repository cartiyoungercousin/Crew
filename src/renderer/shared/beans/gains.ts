import { EARN_REASONS, type LedgerEntry } from '@shared/home/economy';

// how long one floating "+18" lives.
export const POP_MS = 1500;
export const POP_GAP_MS = 420;
export const POP_SPREAD_MS = 90;
export const FIRST_BREW_DELAY_MS = 520;
export const FIRST_BREW_LABEL = 'First brew of the day';
export const MAX_VISIBLE_POPS = 8;
export const PENDING_POP_TTL_MS = 4000;

export const SPRITE_FLIGHT_MS = 820;
export const SPRITE_STAGGER_MS = 80;
export const MAX_SPRITES_PER_PLAN = 12;
// Two clinks are never closer than this (the limiter would drop them anyway); sprites are delayed
// to match.
export const MIN_LANDING_GAP_MS = 120;
/** Beans that would land later than this after the arrival are dropped (a flood, not a trickle) */
export const LANDING_HORIZON_MS = 2600;
export const COMBO_WINDOW_MS = 1400;

export function isCountedGain(entry: LedgerEntry): boolean {
  return entry.currency === 'beans' && entry.amount > 0 && EARN_REASONS.includes(entry.reason);
}

export function spriteCount(amount: number): number {
  if (amount >= 20) return 5;
  if (amount >= 6) return 4;
  return 3;
}

export type PopKind = 'work' | 'first-brew';

export interface PopSpec {
  agentId: string;
  kind: PopKind;
  amount: number;
  delayMs: number;
}

export interface SpriteSpec {
  origin: string | null;
  delayMs: number;
  flightMs: number;
  landMs: number;
  step: number;
  sound: boolean;
  seed: number;
}

export interface GainPlan {
  // Beans earned in this arrival.
  total: number;
  pops: PopSpec[];
  sprites: SpriteSpec[];
}

function hash01(a: number, b: number): number {
  let h = (a * 374_761_393 + b * 668_265_263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}

export class GainPlanner {
  private lastLandingAt = Number.NEGATIVE_INFINITY;
  private lastStep = -1;
  private arrivals = 0;

  plan(entries: readonly LedgerEntry[], now: number): GainPlan | null {
    const counted = entries.filter(isCountedGain);
    if (counted.length === 0) return null;
    this.arrivals += 1;

    const total = counted.reduce((s, e) => s + e.amount, 0);
    const byOrigin = new Map<string | null, number>();
    const work = new Map<string, number>();
    const brews: { agentId: string; amount: number }[] = [];
    for (const e of counted) {
      // An achievement belongs to the user, not to an agent: its beans drop in from above.
      const origin = e.reason === 'achievement' ? null : e.agentId;
      byOrigin.set(origin, (byOrigin.get(origin) ?? 0) + e.amount);
      if (!e.agentId || e.reason === 'achievement') continue;
      if (e.reason === 'daily_first') brews.push({ agentId: e.agentId, amount: e.amount });
      else work.set(e.agentId, (work.get(e.agentId) ?? 0) + e.amount);
    }

    const pops: PopSpec[] = [];
    let spread = 0;
    for (const [agentId, amount] of work) {
      pops.push({ agentId, kind: 'work', amount, delayMs: spread });
      spread += POP_SPREAD_MS;
    }
    for (const b of brews) {
      pops.push({
        agentId: b.agentId,
        kind: 'first-brew',
        amount: b.amount,
        delayMs: FIRST_BREW_DELAY_MS,
      });
    }

    const sprites: SpriteSpec[] = [];
    let index = 0;
    for (const [origin, amount] of byOrigin) {
      for (let k = 0; k < spriteCount(amount) && index < MAX_SPRITES_PER_PLAN; k++, index++) {
        let delayMs = index * SPRITE_STAGGER_MS;
        let landAt = now + delayMs + SPRITE_FLIGHT_MS;
        // Keep landings apart: push this bean later rather than lose its clink.
        const earliest = this.lastLandingAt + MIN_LANDING_GAP_MS;
        if (landAt < earliest) {
          delayMs += earliest - landAt;
          landAt = earliest;
        }
        if (landAt - now > LANDING_HORIZON_MS) break;
        const step = landAt - this.lastLandingAt <= COMBO_WINDOW_MS ? this.lastStep + 1 : 0;
        this.lastLandingAt = landAt;
        this.lastStep = step;
        const sound = step < COMBO_SEMITONES.length || step % 2 === 0;
        sprites.push({
          origin,
          delayMs,
          flightMs: SPRITE_FLIGHT_MS,
          landMs: delayMs + SPRITE_FLIGHT_MS,
          step,
          sound,
          seed: hash01(this.arrivals, index + 1),
        });
      }
    }
    return { total, pops, sprites };
  }
}

export const COMBO_SEMITONES = [0, 2, 4, 7, 9, 12] as const;

// Playback-rate multiplier for a combo step (steps past the top stay on the octave).
export function comboRate(step: number): number {
  const i = Math.min(COMBO_SEMITONES.length - 1, Math.max(0, Math.floor(step)));
  return 2 ** (COMBO_SEMITONES[i]! / 12);
}

export interface VisiblePop {
  // stable for the life of one pop (the DOM element is reused by it).
  key: number;
  agentId: string;
  kind: PopKind;
  amount: number;
  progress: number;
}

interface QueuedPop {
  key: number;
  agentId: string;
  kind: PopKind;
  amount: number;
  startAt: number;
}

export class PopQueue {
  private pops: QueuedPop[] = [];
  private nextKey = 1;

  get size(): number {
    return this.pops.length;
  }

  push(specs: readonly PopSpec[], now: number): void {
    for (const spec of specs) {
      if (spec.amount <= 0) continue;
      const waiting = this.pops.find(
        (p) => p.agentId === spec.agentId && p.kind === spec.kind && p.startAt > now,
      );
      if (waiting) {
        waiting.amount += spec.amount;
        continue;
      }
      let startAt = now + spec.delayMs;
      for (const p of this.pops) {
        if (p.agentId === spec.agentId && p.kind === spec.kind) {
          startAt = Math.max(startAt, p.startAt + POP_GAP_MS);
        }
      }
      this.pops.push({
        key: this.nextKey++,
        agentId: spec.agentId,
        kind: spec.kind,
        amount: spec.amount,
        startAt,
      });
    }
  }

  tick(now: number): VisiblePop[] {
    this.pops = this.pops.filter(
      (p) => now < p.startAt + POP_MS && p.startAt - now < PENDING_POP_TTL_MS,
    );
    // too many waiting: the oldest waiting ones go first.
    const waiting = this.pops.filter((p) => p.startAt > now);
    for (let i = 0; i < waiting.length - MAX_VISIBLE_POPS; i++) {
      this.pops.splice(this.pops.indexOf(waiting[i]!), 1);
    }
    const shown = this.pops
      .filter((p) => p.startAt <= now)
      .slice(-MAX_VISIBLE_POPS)
      .map((p) => ({
        key: p.key,
        agentId: p.agentId,
        kind: p.kind,
        amount: p.amount,
        progress: Math.min(1, (now - p.startAt) / POP_MS),
      }));
    return shown;
  }

  clear(): void {
    this.pops = [];
  }

  // Milliseconds until the next pop starts or the last one ends, or null when idle.
  nextChangeIn(now: number): number | null {
    if (this.pops.length === 0) return null;
    let soonest = Number.POSITIVE_INFINITY;
    for (const p of this.pops) {
      soonest = Math.min(soonest, p.startAt > now ? p.startAt - now : p.startAt + POP_MS - now);
    }
    return Number.isFinite(soonest) ? Math.max(0, soonest) : null;
  }
}

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
const easeOutQuad = (t: number): number => 1 - (1 - t) ** 2;
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const smooth = (t: number): number => t * t * (3 - 2 * t);

export interface PopFrame {
  dy: number;
  scale: number;
  opacity: number;
}

export const POP_RISE_PX = 38;

export function popFrame(progress: number): PopFrame {
  const t = clamp01(progress);
  let scale = 1;
  if (t < 0.22) scale = 0.55 + 0.65 * easeOutQuad(t / 0.22);
  else if (t < 0.38) scale = 1.2 - 0.2 * smooth((t - 0.22) / 0.16);
  const opacity = clamp01(t < 0.1 ? t / 0.1 : t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
  const dy = -POP_RISE_PX * easeOutCubic(clamp01((t - 0.12) / 0.88));
  return { dy, scale, opacity };
}

export function popFrameStill(progress: number): PopFrame {
  const t = clamp01(progress);
  const opacity = clamp01(t < 0.12 ? t / 0.12 : t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25);
  return { dy: 0, scale: 1, opacity };
}

export interface Point {
  x: number;
  y: number;
}

export interface SpriteFrame {
  t: number;
  scale: number;
  opacity: number;
}

export function spriteFrame(progress: number): SpriteFrame {
  const p = clamp01(progress);
  const t = smooth(p);
  return {
    t,
    scale: 1 - 0.3 * p,
    opacity: clamp01(p < 0.06 ? p / 0.06 : p > 0.92 ? (1 - p) / 0.08 : 1),
  };
}

export function arcAt(from: Point, to: Point, t: number, lift: number, bow = 0): Point {
  const cx = (from.x + to.x) / 2 + bow;
  const cy = Math.min(from.y, to.y) - lift;
  const u = 1 - t;
  return {
    x: u * u * from.x + 2 * u * t * cx + t * t * to.x,
    y: u * u * from.y + 2 * u * t * cy + t * t * to.y,
  };
}

// The arc's height and sideways bow for a flight of `distance` px and a sprite seed.
export function arcShape(distance: number, seed: number): { lift: number; bow: number } {
  const base = Math.min(170, Math.max(70, 50 + distance * 0.3));
  return { lift: base * (0.85 + 0.3 * seed), bow: (hash01(Math.floor(seed * 1000), 7) - 0.5) * 60 };
}
