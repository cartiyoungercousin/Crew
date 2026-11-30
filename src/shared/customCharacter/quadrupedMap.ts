import { wordsOf } from './boneNames';
import type { ModelInfo, NodeInfo } from './gltfModel';

export const LEG_IDS = ['FL', 'FR', 'BL', 'BR'] as const;
export type LegId = (typeof LEG_IDS)[number];

// The animal rig's bone names (character/animal/AnimalRig.ts). A species leaves some out.
export const ANIMAL_BONE_NAMES: readonly string[] = [
  'root',
  'body',
  'back',
  'hips',
  'torso',
  'shoulders',
  'neck',
  'head',
  'tail1',
  'tail2',
  'tail3',
  'tail4',
  ...LEG_IDS.flatMap((l) => ['girdle', 'upper', 'lower', 'paw'].map((p) => `leg${l}_${p}`)),
];

export type ClipRole = 'idle' | 'walk' | 'run' | 'jump' | 'death' | 'sit';

export interface QuadrupedMap {
  ok: boolean;
  why: string;
  bones: Record<string, number>;
  faceYaw: number;
  clips: Partial<Record<ClipRole, string>>;
  unmapped: string[];
  height: number;
  bodyLength: number;
  // The bones were already called what Crew calls them (its own animals): nothing was inferred.
  exact: boolean;
}

const CONTROL_WORDS = new Set([
  'ik',
  'pole',
  'target',
  'ctrl',
  'control',
  'controller',
  'mch',
  'tweak',
  'helper',
  'fk',
]);
const END_WORDS = new Set(['end', 'tip', 'nub', 'site', 'top']);

const CLIP_WORDS: Record<ClipRole, readonly string[]> = {
  idle: ['idle', 'stand', 'standing', 'breathe', 'breathing', 'rest', 'wait'],
  walk: ['walk', 'walking'],
  run: ['run', 'running', 'gallop', 'trot', 'canter', 'sprint'],
  jump: ['jump', 'hop', 'leap'],
  death: ['death', 'die', 'dead', 'dying'],
  sit: ['sit', 'sitting'],
};

// which clip of the file plays for each role: the simplest name that says it (so "Idle" beats
// "Idle_To_Sit").
export function pickClips(
  clips: readonly { name: string; duration: number }[],
): Partial<Record<ClipRole, string>> {
  const out: Partial<Record<ClipRole, string>> = {};
  for (const role of Object.keys(CLIP_WORDS) as ClipRole[]) {
    const matches = clips
      .filter((c) => c.duration >= 0.25)
      .map((c) => ({ c, words: wordsOf(c.name.replace(/^armature[|_.]/i, '')) }))
      .filter(({ words }) => words.some((w) => CLIP_WORDS[role].includes(w)))
      // a clip that mentions another role too ("walk to sit", "run jump") is a transition
      .map((m) => ({
        ...m,
        mixed: (Object.keys(CLIP_WORDS) as ClipRole[]).filter(
          (other) => other !== role && m.words.some((w) => CLIP_WORDS[other].includes(w)),
        ).length,
      }))
      .sort(
        (a, b) =>
          a.mixed - b.mixed || a.words.length - b.words.length || a.c.name.length - b.c.name.length,
      );
    if (matches[0]) out[role] = matches[0].c.name;
  }
  return out;
}

const norm = (v: readonly [number, number]): [number, number] => {
  const l = Math.hypot(v[0], v[1]);
  return l < 1e-9 ? [0, 0] : [v[0] / l, v[1] / l];
};

function mapExact(model: ModelInfo): QuadrupedMap | null {
  const byName = new Map<string, number>();
  for (const n of model.nodes) if (n.isJoint) byName.set(n.name, n.index);
  const needed = ['head', ...LEG_IDS.flatMap((l) => [`leg${l}_upper`, `leg${l}_lower`])];
  if (!needed.every((n) => byName.has(n))) return null;
  const bones: Record<string, number> = {};
  for (const name of ANIMAL_BONE_NAMES) {
    const index = byName.get(name);
    if (index !== undefined) bones[name] = index;
  }
  const crew = model.crew;
  const anchors = (crew?.anchors ?? {}) as { headTop?: unknown; bodyLength?: unknown };
  const used = new Set(Object.values(bones));
  const yaw = typeof crew?.faceYaw === 'number' && Number.isFinite(crew.faceYaw) ? crew.faceYaw : 0;
  return {
    ok: true,
    why: '',
    bones,
    faceYaw: yaw > 180 ? yaw - 360 : yaw,
    clips: pickClips(model.clips),
    unmapped: model.nodes
      .filter((n) => n.isJoint && !used.has(n.index) && n.name !== '')
      .map((n) => n.name)
      .slice(0, 60),
    height: typeof anchors.headTop === 'number' ? anchors.headTop : 0,
    bodyLength: typeof anchors.bodyLength === 'number' ? anchors.bodyLength : 0,
    exact: true,
  };
}

// Map the animal in a plain glTF.
export function mapQuadruped(model: ModelInfo): QuadrupedMap {
  const exact = mapExact(model);
  if (exact) return exact;
  const nodes = model.nodes;
  const fail = (why: string): QuadrupedMap => ({
    ok: false,
    why,
    bones: {},
    faceYaw: 0,
    clips: pickClips(model.clips),
    unmapped: [],
    height: 0,
    bodyLength: 0,
    exact: false,
  });

  // The skeleton, without the animators' control bones (ikFR, pole targets...) and whatever hangs
  // below them
  const skeleton = new Set<number>(nodes.filter((n) => n.isJoint).map((n) => n.index));
  const sorted = [...nodes].sort((a, b) => a.depth - b.depth);
  for (const n of sorted) {
    if (!n.hasMesh && n.parent >= 0 && skeleton.has(n.parent)) skeleton.add(n.index);
  }
  const words = new Map<number, string[]>(nodes.map((n) => [n.index, wordsOf(n.name)]));
  const hasWord = (n: NodeInfo, set: ReadonlySet<string>): boolean =>
    (words.get(n.index) ?? []).some((w) => set.has(w));
  const isControl = new Set<number>();
  for (const n of sorted) {
    if (!skeleton.has(n.index)) continue;
    if (hasWord(n, CONTROL_WORDS) || (n.parent >= 0 && isControl.has(n.parent)))
      isControl.add(n.index);
  }
  const bone = (n: NodeInfo): boolean => skeleton.has(n.index) && !isControl.has(n.index);
  const J = nodes.filter(bone);
  if (J.length < 8) return fail('the skeleton is too small');
  const childrenOf = (n: NodeInfo): NodeInfo[] =>
    n.children.map((c) => nodes[c] as NodeInfo).filter(bone);
  const parentOf = (n: NodeInfo): NodeInfo | undefined =>
    n.parent >= 0 ? nodes[n.parent] : undefined;
  const ancestorsOf = (n: NodeInfo): NodeInfo[] => {
    const out: NodeInfo[] = [];
    let at = parentOf(n);
    let guard = 0;
    while (at && guard++ < 256) {
      if (bone(at)) out.push(at);
      at = parentOf(at);
    }
    return out;
  };
  const descendantsOf = (n: NodeInfo): Set<number> => {
    const out = new Set<number>();
    const stack = [n];
    while (stack.length > 0) {
      const at = stack.pop() as NodeInfo;
      if (out.has(at.index)) continue;
      out.add(at.index);
      for (const c of childrenOf(at)) stack.push(c);
    }
    return out;
  };

  // ---- head and tail
  const nameHas = (n: NodeInfo, ...ws: string[]): boolean =>
    (words.get(n.index) ?? []).some((w) => ws.includes(w));
  const heads = J.filter((n) => nameHas(n, 'head', 'skull') && !hasWord(n, END_WORDS)).sort(
    (a, b) => a.depth - b.depth || a.index - b.index,
  );
  let head = heads[0];
  if (!head) {
    // No bone is called head: the highest end of the skeleton (a head tip) stands in for it
    const ends = J.filter((n) => childrenOf(n).length === 0).sort(
      (a, b) => b.world[1] - a.world[1],
    );
    const top = ends[0];
    if (!top) return fail('no bone called head');
    // (A bone with no mesh of its own to move is no use as a head: take the bone it hangs from.)
    const above = parentOf(top);
    head = above && bone(above) && above.depth >= 2 ? above : top;
  }
  const headSet = descendantsOf(head);
  const tails = J.filter((n) => nameHas(n, 'tail') && !headSet.has(n.index)).sort(
    (a, b) => a.depth - b.depth,
  );
  const tailRoot = tails[0];
  const tailSet = tailRoot ? descendantsOf(tailRoot) : new Set<number>();

  // ---- the feet: leaves low to the ground, not the head or the tail
  const body = J.filter((n) => !headSet.has(n.index) && !tailSet.has(n.index));
  const leaves = body.filter((n) => childrenOf(n).length === 0);
  if (leaves.length < 4) return fail('fewer than four leg ends');
  const minY = Math.min(...leaves.map((n) => n.world[1]));
  const headY = head.world[1];
  const span = headY - minY;
  if (!(span > 1e-6)) return fail('the head is not above the feet');
  const lowLeaves = leaves.filter((n) => n.world[1] <= minY + span * 0.3);
  if (lowLeaves.length < 4) return fail('fewer than four leg ends near the ground');

  // ---- which way is forward: from the tail (or the middle of the feet) to the head
  const feetCentre: [number, number] = [
    lowLeaves.reduce((s, n) => s + n.world[0], 0) / lowLeaves.length,
    lowLeaves.reduce((s, n) => s + n.world[2], 0) / lowLeaves.length,
  ];
  const origin: [number, number] = tailRoot ? [tailRoot.world[0], tailRoot.world[2]] : feetCentre;
  const forwardRaw: [number, number] = [head.world[0] - origin[0], head.world[2] - origin[1]];
  if (Math.hypot(...forwardRaw) < span * 0.04) return fail('cannot tell which way the head points');
  const forward = norm(forwardRaw);
  const left: [number, number] = [forward[1], -forward[0]]; // up x forward, in (x, z)
  // Along the body, the feet decide front and back; across it, left and right
  const along = (n: NodeInfo): number =>
    (n.world[0] - feetCentre[0]) * forward[0] + (n.world[2] - feetCentre[1]) * forward[1];
  const across = (n: NodeInfo): number =>
    (n.world[0] - feetCentre[0]) * left[0] + (n.world[2] - feetCentre[1]) * left[1];
  const alongMid = (Math.min(...lowLeaves.map(along)) + Math.max(...lowLeaves.map(along))) / 2;
  const groups: Record<LegId, NodeInfo[]> = { FL: [], FR: [], BL: [], BR: [] };
  for (const n of lowLeaves) {
    const front = along(n) >= alongMid;
    const isLeft = across(n) >= 0;
    groups[`${front ? 'F' : 'B'}${isLeft ? 'L' : 'R'}` as LegId].push(n);
  }
  for (const id of LEG_IDS) if (groups[id].length === 0) return fail(`no ${id} leg`);

  // ---- each leg: the chain from the foot up to where it stops being its own (shared with another
  // leg)
  const anc = new Map<number, Set<number>>();
  for (const n of lowLeaves)
    anc.set(n.index, new Set([n.index, ...ancestorsOf(n).map((a) => a.index)]));
  const chains = {} as Record<LegId, NodeInfo[]>;
  for (const id of LEG_IDS) {
    // The foot of the group
    const foot = [...groups[id]].sort(
      (a, b) => b.depth - a.depth || a.world[1] - b.world[1],
    )[0] as NodeInfo;
    const others = new Set<number>();
    for (const other of LEG_IDS) {
      if (other === id) continue;
      for (const leaf of groups[other]) for (const a of anc.get(leaf.index) ?? []) others.add(a);
    }
    const mine = (anc.get(foot.index) ?? new Set<number>()) as Set<number>;
    // Also drop what the group's own other leaves add (a second toe): only the foot's own ancestry
    // counts.
    const chain = [...mine].filter((i) => !others.has(i)).map((i) => nodes[i] as NodeInfo);
    chain.sort((a, b) => a.depth - b.depth);
    // Toes: trailing bones much shorter than the rest
    const seg = (a: NodeInfo, b: NodeInfo): number =>
      Math.hypot(a.world[0] - b.world[0], a.world[1] - b.world[1], a.world[2] - b.world[2]);
    while (chain.length >= 4) {
      const last = chain[chain.length - 1] as NodeInfo;
      const before = chain[chain.length - 2] as NodeInfo;
      const lengths = chain.slice(1).map((n, i) => seg(n, chain[i] as NodeInfo));
      const typical = [...lengths].sort((a, b) => a - b)[Math.floor(lengths.length / 2)] ?? 0;
      if (seg(last, before) < typical * 0.45) chain.pop();
      else break;
    }
    if (chain.length < 2) return fail(`the ${id} leg is a single bone`);
    chains[id] = chain;
  }

  const bones: Record<string, number> = {};
  const used = new Set<number>();
  const put = (name: string, n: NodeInfo | undefined): void => {
    if (!n || used.has(n.index)) return;
    bones[name] = n.index;
    used.add(n.index);
  };
  const dist = (a: NodeInfo, b: NodeInfo): number =>
    Math.hypot(a.world[0] - b.world[0], a.world[1] - b.world[1], a.world[2] - b.world[2]);
  for (const id of LEG_IDS) {
    const c = chains[id];
    if (c.length >= 4) {
      put(`leg${id}_girdle`, c[0]);
      put(`leg${id}_upper`, c[1]);
      put(`leg${id}_lower`, c[2]);
      put(`leg${id}_paw`, c[3]);
    } else if (c.length === 3) {
      // [girdle, upper, lower] when the first bone is a short collar bone, else [upper, lower, paw]
      const first = dist(c[0] as NodeInfo, c[1] as NodeInfo);
      const second = dist(c[1] as NodeInfo, c[2] as NodeInfo);
      if (first < second * 0.45) {
        put(`leg${id}_girdle`, c[0]);
        put(`leg${id}_upper`, c[1]);
        put(`leg${id}_lower`, c[2]);
      } else {
        put(`leg${id}_upper`, c[0]);
        put(`leg${id}_lower`, c[1]);
        put(`leg${id}_paw`, c[2]);
      }
    } else {
      put(`leg${id}_upper`, c[0]);
      put(`leg${id}_lower`, c[1]);
    }
  }

  // ---- the trunk: where the back legs join (hips), where the front legs join (torso), the neck
  // and the tail
  const lca = (a: NodeInfo, b: NodeInfo): NodeInfo | undefined => {
    const above = new Set(ancestorsOf(a).map((n) => n.index));
    return ancestorsOf(b).find((n) => above.has(n.index));
  };
  const footOf = (id: LegId): NodeInfo => chains[id][chains[id].length - 1] as NodeInfo;
  const hips = lca(footOf('BL'), footOf('BR'));
  const torso = lca(footOf('FL'), footOf('FR'));
  const core = hips && torso ? lca(hips, torso) : undefined;
  put('hips', hips);
  if (torso && torso !== hips) put('torso', torso);
  if (core && core !== hips && core !== torso) put('body', core);
  const frontBase = torso ?? core ?? hips;
  if (frontBase) {
    const path = ancestorsOf(head).filter((n) => !used.has(n.index));
    const neck = path.find((n) => parentOf(n)?.index === frontBase.index) ?? path[path.length - 1];
    if (neck && neck.index !== head.index) put('neck', neck);
  }
  put('head', head);
  let tail: NodeInfo | undefined = tailRoot;
  for (let i = 1; i <= 4 && tail; i++) {
    put(`tail${i}`, tail);
    tail = childrenOf(tail).find((c) => tailSet.has(c.index));
  }

  // ---- facing and size The head points roughly along the body
  const frontFeet = [footOf('FL'), footOf('FR')];
  const backFeet = [footOf('BL'), footOf('BR')];
  const centre = (list: NodeInfo[]): [number, number] => [
    list.reduce((sum, n) => sum + n.world[0], 0) / list.length,
    list.reduce((sum, n) => sum + n.world[2], 0) / list.length,
  ];
  const fc = centre(frontFeet);
  const bc = centre(backFeet);
  let facing = forward;
  const refined = norm([fc[0] - bc[0], fc[1] - bc[1]]);
  if (refined[0] * forward[0] + refined[1] * forward[1] > Math.cos((40 * Math.PI) / 180))
    facing = refined;
  const theta = (Math.atan2(facing[0], facing[1]) * 180) / Math.PI;
  let faceYaw = -theta;
  const nearest = Math.round(faceYaw / 90) * 90;
  if (Math.abs(faceYaw - nearest) < 4) faceYaw = nearest; // axis-aligned models are exactly axis-aligned
  faceYaw = Math.round((((faceYaw % 360) + 360) % 360) * 10) / 10;
  if (faceYaw > 180) faceYaw -= 360;
  const frontAlong = (along(footOf('FL')) + along(footOf('FR'))) / 2;
  const backAlong = (along(footOf('BL')) + along(footOf('BR'))) / 2;
  const unmapped = J.filter((n) => !used.has(n.index) && n.name !== '')
    .map((n) => n.name)
    .slice(0, 60);
  return {
    ok: true,
    why: '',
    bones,
    faceYaw,
    clips: pickClips(model.clips),
    unmapped,
    height: span,
    bodyLength: Math.abs(frontAlong - backAlong),
    exact: false,
  };
}
