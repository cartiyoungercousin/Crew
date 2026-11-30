// The no-twins rule.

export interface VariantAgent {
  id: string;
  characterId: string | null | undefined;
  room?: string | null;
}

export interface ResolveVariantsInput {
  agents: readonly VariantAgent[];
  reserved?: readonly string[];
  // How many looks each character has (its own plus its variants).
  variantCounts: ReadonlyMap<string, number>;
}

export function hashId(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function resolveVariants(input: ResolveVariantsInput): Map<string, number> {
  const out = new Map<string, number>();
  const used = new Map<string, Map<string, number[]>>();
  const slotsFor = (room: string, characterId: string): number[] => {
    let byCharacter = used.get(room);
    if (!byCharacter) used.set(room, (byCharacter = new Map()));
    let slots = byCharacter.get(characterId);
    if (!slots) {
      const looks = Math.max(1, Math.floor(input.variantCounts.get(characterId) ?? 1));
      slots = new Array<number>(looks).fill(0);
      byCharacter.set(characterId, slots);
      // the user's own avatar stands in every room, wearing the canonical look
      if ((input.reserved ?? []).includes(characterId)) slots[0] = 1;
    }
    return slots;
  };

  for (const agent of input.agents) {
    if (!agent.characterId) continue;
    const slots = slotsFor(agent.room ?? '', agent.characterId);
    let pick: number;
    if (slots[0] === 0) {
      pick = 0; // nobody wears the canonical look yet
    } else if (slots.length === 1) {
      pick = 0; // no variants to offer: a twin is unavoidable
    } else {
      // Start at a hash of the agent, among variants 1..n-1
      const alternates = slots.length - 1;
      const start = hashId(agent.id) % alternates;
      pick = -1;
      for (let k = 0; k < alternates && pick < 0; k++) {
        const v = 1 + ((start + k) % alternates);
        if (slots[v] === 0) pick = v;
      }
      if (pick < 0) {
        const least = Math.min(...slots);
        const candidates: number[] = [];
        for (let v = 0; v < slots.length; v++) if (slots[v] === least) candidates.push(v);
        pick = candidates[hashId(agent.id) % candidates.length] ?? 0;
      }
    }
    slots[pick] = (slots[pick] ?? 0) + 1;
    out.set(agent.id, pick);
  }
  return out;
}

/** True when two agents in one room share a look (a twin): for tests and diagnostics */
export function findTwins(
  agents: readonly VariantAgent[],
  variants: ReadonlyMap<string, number>,
): [string, string][] {
  const seen = new Map<string, string>();
  const twins: [string, string][] = [];
  for (const agent of agents) {
    if (!agent.characterId) continue;
    const key = `${agent.room ?? ''}|${agent.characterId}|${variants.get(agent.id) ?? 0}`;
    const earlier = seen.get(key);
    if (earlier) twins.push([earlier, agent.id]);
    else seen.set(key, agent.id);
  }
  return twins;
}
