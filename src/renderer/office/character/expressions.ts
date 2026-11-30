import type { AnimState, ExpressionRole } from '@shared/character';

export type ExpressionTarget = Partial<Record<ExpressionRole, number>>;

/** The face for each animation state. Anything not listed is a calm, slightly pleased face. */
const FACES: Partial<Record<AnimState, ExpressionTarget>> = {
  idle: { relaxed: 0.32 },
  sit: { relaxed: 0.32 },
  standUp: { relaxed: 0.3 },
  walk: { relaxed: 0.22 },
  run: { surprised: 0.12, happy: 0.2 },
  type: { relaxed: 0.12 },
  read: { neutral: 1 },
  think: { neutral: 1, angry: 0.06 },
  runCommand: { angry: 0.14 },
  web: { relaxed: 0.25, surprised: 0.1 },
  needsApproval: { surprised: 0.9 },
  celebrate: { happy: 1 },
  slump: { sad: 1 },
  shrug: { sad: 0.45, relaxed: 0.15 },
  subagentSend: { relaxed: 0.4 },
  pickUp: { relaxed: 0.25 },
  carry: { relaxed: 0.25 },
  handOver: { happy: 0.55 },
  receive: { happy: 0.55 },
  wave: { happy: 0.75 },
  entrance: { happy: 0.5 },
  exit: { relaxed: 0.3 },
};

const FALLBACK_FACE: ExpressionTarget = { relaxed: 0.25 };

export function faceFor(state: AnimState): ExpressionTarget {
  return FACES[state] ?? FALLBACK_FACE;
}

export const ROLES: readonly ExpressionRole[] = [
  'neutral',
  'happy',
  'surprised',
  'sad',
  'angry',
  'relaxed',
];

export class ExpressionBlender {
  private readonly current: Record<ExpressionRole, number> = {
    neutral: 0,
    happy: 0,
    surprised: 0,
    sad: 0,
    angry: 0,
    relaxed: 0,
  };
  private target: ExpressionTarget = {};

  constructor(private readonly rate = 9) {}

  setTarget(target: ExpressionTarget): void {
    this.target = target;
  }

  snap(): void {
    for (const role of ROLES) this.current[role] = this.target[role] ?? 0;
  }

  update(dt: number): void {
    for (const role of ROLES) {
      const goal = this.target[role] ?? 0;
      const now = this.current[role];
      const rate = goal >= now ? this.rate : this.rate * 0.7;
      const k = 1 - Math.exp(-rate * dt);
      const next = now + (goal - now) * k;
      this.current[role] = Math.abs(goal - next) < 0.002 ? goal : next;
    }
  }

  get(role: ExpressionRole): number {
    return this.current[role];
  }

  blinkRoom(): number {
    return Math.max(0, 1 - Math.min(1, this.current.happy * 1.2 + this.current.sad * 0.5));
  }
}
