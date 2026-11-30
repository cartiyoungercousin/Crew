// The Performer decides WHICH variant plays for the state a character is in

import {
  URGENT_ANIM_STATES,
  type AnimChoice,
  type AnimState,
  type SignatureMove,
} from '@shared/character';

export interface ClipInfo {
  duration: number;
  oneShot: boolean;
  seatedOnly: boolean;
  standingOnly?: boolean;
}

export interface PerformerPlan {
  animations: Readonly<Record<AnimState, readonly AnimChoice[]>>;
  signatures: readonly SignatureMove[];
}

export interface PerformerDeps {
  // What a ref is, or null when it cannot play (unknown procedural id, clip not loaded).
  info(ref: string): ClipInfo | null;
  random?: () => number;
}

export interface Pick {
  ref: string;
  /** Cross-fade seconds for this switch */
  fade: number;
  // the ref changed on this step.
  changed: boolean;
}

export const MIN_ALTERNATIVE_SHARE = 0.1;

export const SIGNATURE_CHANCE = 1 / 8;
// A one-shot with at most this long left is allowed to finish before a non-urgent state change.
export const MAX_FINISH_WAIT = 1.0;
export const FADE_NORMAL = 0.3;
export const FADE_URGENT = 0.2;
export const FADE_WITHIN_STATE = 0.35;

const LOCOMOTION: readonly AnimState[] = ['walk', 'run'];
const OPENS_WITH_PRIMARY: readonly AnimState[] = [
  'type',
  'read',
  'think',
  'runCommand',
  'web',
  'needsApproval',
  'subagentSend',
];

export const IDLE_ROUTINES: Readonly<Record<string, readonly { next: string; chance: number }[]>> =
  {
    'proc:idle.stretch': [
      { next: 'proc:idle.sip', chance: 0.35 },
      { next: 'proc:idle.lookAround', chance: 0.3 },
    ],
    'proc:idle.sip': [
      { next: 'proc:idle.lookAround', chance: 0.4 },
      { next: 'proc:idle.chin', chance: 0.2 },
    ],
    'proc:idle.yawn': [{ next: 'proc:idle.stretch', chance: 0.4 }],
    'proc:idle.handsBehindHead': [{ next: 'proc:idle.lookAround', chance: 0.4 }],
    'proc:idle.phone': [{ next: 'proc:idle.sip', chance: 0.25 }],
  };

export function pickWeighted<T extends { ref: string; weight: number }>(
  choices: readonly T[],
  random: () => number,
  exclude?: string,
): T | null {
  let pool = choices.filter((c) => c.weight > 0);
  if (pool.length === 0) return null;
  if (exclude !== undefined && pool.length > 1) {
    const rest = pool.filter((c) => c.ref !== exclude);
    const share =
      rest.reduce((sum, c) => sum + c.weight, 0) / pool.reduce((sum, c) => sum + c.weight, 0);
    if (rest.length > 0 && share >= MIN_ALTERNATIVE_SHARE) pool = rest;
  }
  const total = pool.reduce((sum, c) => sum + c.weight, 0);
  let r = random() * total;
  for (const c of pool) {
    r -= c.weight;
    if (r < 0) return c;
  }
  return pool[pool.length - 1] ?? null;
}

export class Performer {
  private state: AnimState | null = null;
  private ref: string | null = null;
  private age = 0;
  private dwell = 0;
  private enteredAt = 0;
  private picksInState = 0;
  private signatureId: string | null = null;
  private readonly last = new Map<AnimState, string>();
  /** A lean on the idle pool (ref -> weight multiplier, the first ref opens) */
  private prefer: ReadonlyMap<string, number> | null = null;
  private readonly random: () => number;

  constructor(
    private plan: PerformerPlan,
    private readonly deps: PerformerDeps,
  ) {
    this.random = deps.random ?? Math.random;
  }

  setPrefer(weights: Readonly<Record<string, number>> | null): void {
    this.prefer = weights ? new Map(Object.entries(weights)) : null;
  }

  private leaned(pool: readonly AnimChoice[]): AnimChoice[] | null {
    const prefer = this.prefer;
    if (!prefer) return null;
    const out = pool
      .filter((c) => prefer.has(c.ref))
      .map((c) => ({ ...c, weight: c.weight * (prefer.get(c.ref) ?? 1) }));
    return out.length > 0 ? out : null;
  }

  // Swap the character's plan (a different character was assigned).
  setPlan(plan: PerformerPlan): void {
    this.plan = plan;
    this.state = null;
    this.ref = null;
    this.last.clear();
    this.signatureId = null;
  }

  get currentRef(): string | null {
    return this.ref;
  }

  get currentState(): AnimState | null {
    return this.state;
  }

  get activeSignature(): string | null {
    return this.signatureId;
  }

  get elapsed(): number {
    return this.age;
  }

  step(dt: number, wanted: AnimState, seated: boolean): Pick {
    this.age += dt;
    this.enteredAt += dt;
    if (this.ref === null || this.state === null) {
      return this.enter(wanted, seated, FADE_NORMAL, true);
    }
    if (wanted !== this.state) {
      const info = this.deps.info(this.ref);
      const left = info?.oneShot ? this.dwell - this.age : 0;
      const urgent = URGENT_ANIM_STATES.includes(wanted);
      if (!urgent && left > 0 && left <= MAX_FINISH_WAIT) {
        return { ref: this.ref, fade: 0, changed: false }; // let the stretch finish
      }
      return this.enter(wanted, seated, urgent ? FADE_URGENT : FADE_NORMAL, true);
    }
    if (!LOCOMOTION.includes(wanted) && this.age >= this.dwell) {
      return this.enter(wanted, seated, FADE_WITHIN_STATE, false);
    }
    return { ref: this.ref, fade: 0, changed: false };
  }

  playSignature(id: string, seated: boolean): Pick | null {
    const sig = this.plan.signatures.find((s) => s.id === id);
    if (!sig || !this.deps.info(sig.ref)) return null;
    const state = sig.states[0] ?? 'idle';
    void seated;
    this.begin(state, sig.ref, FADE_NORMAL, sig.id);
    return { ref: sig.ref, fade: FADE_NORMAL, changed: true };
  }

  private enter(state: AnimState, seated: boolean, fade: number, newState: boolean): Pick {
    if (newState) {
      this.state = state;
      this.picksInState = 0;
      this.enteredAt = 0;
    }
    const { ref, signature } = this.choose(state, seated, newState);
    this.begin(state, ref, fade, signature);
    return { ref, fade, changed: true };
  }

  private begin(state: AnimState, ref: string, _fade: number, signature: string | null): void {
    void _fade;
    this.state = state;
    this.ref = ref;
    this.age = 0;
    this.signatureId = signature;
    this.picksInState++;
    this.last.set(state, ref);
    const info = this.deps.info(ref);
    const base = info?.duration ?? 4;
    // Jitter so two characters in the same state never loop in step.
    this.dwell = LOCOMOTION.includes(state) ? Infinity : base * (0.85 + this.random() * 0.3);
  }

  private choose(
    state: AnimState,
    seated: boolean,
    newState: boolean,
  ): { ref: string; signature: string | null } {
    const playable = (ref: string): ClipInfo | null => {
      const info = this.deps.info(ref);
      if (!info) return null;
      if (info.seatedOnly && !seated) return null;
      if (info.standingOnly && seated) return null;
      return info;
    };
    const open = this.plan.animations[state].filter((c) => playable(c.ref) !== null);
    const leaned = state === 'idle' ? this.leaned(open) : null;
    const pool = leaned ?? open;
    const lastRef = this.last.get(state);

    // A signature move now and then (never for walking or running trips)
    if (!LOCOMOTION.includes(state)) {
      const sigs = this.plan.signatures
        .filter((s) => s.states.includes(state) && playable(s.ref) !== null)
        .map((s) => ({ ref: s.ref, weight: s.weight, id: s.id }));
      if (sigs.length > 0 && this.random() < SIGNATURE_CHANCE) {
        const sig = pickWeighted(sigs, this.random, lastRef);
        if (sig) return { ref: sig.ref, signature: sig.id };
      }
    }

    if (pool.length === 0) return { ref: this.fallbackRef(state, seated), signature: null };

    // working states open with their primary variant so they read at once.
    if (newState && OPENS_WITH_PRIMARY.includes(state)) {
      return { ref: pool[0]!.ref, signature: null };
    }
    // A leaned idle (a finished agent) opens with the first of its refs this character has
    if (newState && leaned && this.prefer) {
      for (const ref of this.prefer.keys())
        if (pool.some((c) => c.ref === ref)) return { ref, signature: null };
    }

    // After a finished idle variant, a routine may continue (stretch -> sip -> look around)
    if (state === 'idle' && lastRef && !newState) {
      for (const link of IDLE_ROUTINES[lastRef] ?? []) {
        if (this.random() < link.chance && pool.some((c) => c.ref === link.next)) {
          return { ref: link.next, signature: null };
        }
      }
    }

    // A finished one-shot inside a longer state settles into a looping variant if the pool has one.
    if (!newState && state !== 'idle') {
      const lastInfo = lastRef ? this.deps.info(lastRef) : null;
      if (lastInfo?.oneShot) {
        const loops = pool.filter((c) => !this.deps.info(c.ref)?.oneShot);
        const pick = pickWeighted(loops, this.random, lastRef);
        if (pick) return { ref: pick.ref, signature: null };
      }
    }

    const pick = pickWeighted(pool, this.random, lastRef);
    return { ref: pick?.ref ?? pool[0]!.ref, signature: null };
  }

  /** The built-in standing / resting pose: used only if a character's pools are all unplayable */
  private fallbackRef(state: AnimState, seated: boolean): string {
    void state;
    const ref = seated ? 'proc:idle.rest' : 'proc:idle.stand';
    return this.deps.info(ref) ? ref : 'proc:idle.rest';
  }
}
