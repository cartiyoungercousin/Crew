export interface BurstFamily {
  heads: readonly string[];
  tails: readonly string[];
  windowMs: number;
  // The same agent's head again within this long is a duplicate (default: the whole window).
  sameAgentMs?: number;
}

export const BURST_FAMILIES: Readonly<Record<string, BurstFamily>> = {
  done: { heads: ['doneChime'], tails: ['stingerDone'], windowMs: 1600 },
  error: { heads: ['errorThud'], tails: ['stingerError'], windowMs: 2000 },
  // two tool requests of one agent 100 ms apart are one ding-dong
  approval: {
    heads: ['approvalKnock'],
    tails: ['stingerApproval'],
    windowMs: 1600,
    sameAgentMs: 400,
  },
  answer: { heads: ['approvalAllow', 'approvalDeny'], tails: [], windowMs: 500 },
  subagent: { heads: ['subagentPop'], tails: [], windowMs: 500 },
  command: { heads: ['commandClunk'], tails: [], windowMs: 350 },
  // a character that pauses on its way to the desk used to creak the chair at every stop
  chair: { heads: ['chairCreak'], tails: [], windowMs: 4000 },
};

/** The second cue of a family inside its window plays at this gain (about -6 dB) */
export const BURST_SOFT_GAIN = 0.5;
export const TAIL_MATCH_MS = 150;

const FAMILY_OF = new Map<string, { family: string; tail: boolean }>();
for (const [family, def] of Object.entries(BURST_FAMILIES)) {
  for (const e of def.heads) FAMILY_OF.set(e, { family, tail: false });
  for (const e of def.tails) FAMILY_OF.set(e, { family, tail: true });
}

export function burstFamilyOf(event: string): string | undefined {
  return FAMILY_OF.get(event)?.family;
}

interface Played {
  at: number;
  agentId: string;
  gain: number;
}

export class BurstGate {
  private readonly played = new Map<string, Played[]>();

  admit(event: string, agentId: string | undefined, nowMs: number): number {
    const info = FAMILY_OF.get(event);
    if (!info) return 1;
    const def = BURST_FAMILIES[info.family]!;
    const who = agentId ?? '';
    const list = (this.played.get(info.family) ?? []).filter((p) => nowMs - p.at < def.windowMs);
    this.played.set(info.family, list);

    if (info.tail) {
      // the stinger goes with its chime
      const head = [...list]
        .reverse()
        .find((p) => p.agentId === who && nowMs - p.at <= TAIL_MATCH_MS);
      if (head) return head.gain === 1 ? 1 : 0;
      return list.length === 0 ? 1 : 0;
    }

    const sameMs = def.sameAgentMs ?? def.windowMs;
    if (list.some((p) => p.agentId === who && nowMs - p.at < sameMs)) {
      // the same agent again: one cue is enough (remembered as dropped, so this one's stinger is
      // dropped with it)
      list.push({ at: nowMs, agentId: who, gain: 0 });
      return 0;
    }
    // only the cues that were heard count (a steady stream of dropped ones never keeps the family
    // silent for good)
    const heard = list.filter((p) => p.gain > 0).length;
    const gain = heard === 0 ? 1 : heard === 1 ? BURST_SOFT_GAIN : 0;
    list.push({ at: nowMs, agentId: who, gain });
    return gain;
  }

  reset(): void {
    this.played.clear();
  }
}
