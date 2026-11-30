// what the avatar does between reactions

export type IdleKind = 'read' | 'flip' | 'sip' | 'stretch' | 'glance' | 'doze';

export interface IdleChoice {
  kind: IdleKind;
  seconds: number;
}

export interface IdleContext {
  hour: number;
  anyBusy: boolean;
  // The previous choice (no immediate repeat of a one-off).
  previous: IdleKind | null;
  random: () => number;
}

export function isNight(hour: number): boolean {
  return hour >= 22 || hour < 6;
}

const BASE: Record<IdleKind, { weight: number; seconds: [number, number] }> = {
  read: { weight: 8, seconds: [6, 11] },
  flip: { weight: 3, seconds: [2.4, 2.4] },
  sip: { weight: 2.2, seconds: [4.2, 4.2] },
  stretch: { weight: 1, seconds: [3.6, 3.6] },
  glance: { weight: 1.6, seconds: [3.4, 3.4] },
  doze: { weight: 0, seconds: [10, 18] },
};

export function nextIdle(ctx: IdleContext): IdleChoice {
  const night = isNight(ctx.hour);
  const weights = (Object.keys(BASE) as IdleKind[]).map((kind) => {
    let w = BASE[kind].weight;
    if (kind === 'doze') w = night ? 14 : 0;
    if (kind === 'glance' && !ctx.anyBusy) w = 0;
    if (night && kind !== 'doze' && kind !== 'read') w *= 0.35;
    if (kind === ctx.previous && kind !== 'read' && kind !== 'doze') w = 0;
    return { kind, w };
  });
  const total = weights.reduce((sum, x) => sum + x.w, 0);
  let r = ctx.random() * total;
  let pick: IdleKind = 'read';
  for (const x of weights) {
    r -= x.w;
    if (r < 0) {
      pick = x.kind;
      break;
    }
  }
  const [lo, hi] = BASE[pick].seconds;
  return { kind: pick, seconds: lo + (hi - lo) * ctx.random() };
}

export function ownerKeepsOfficeAwake(state: {
  busy: boolean;
  lounging: boolean;
  bubbleShown: boolean;
  bubbleKind: string;
  carryAmount: number;
}): boolean {
  const speaking = state.bubbleShown && state.bubbleKind !== 'doze';
  return state.busy || !state.lounging || speaking || state.carryAmount > 0.004;
}
