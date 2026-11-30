import { mentionsSkirt, parseBoneName, type ParsedBone, type Side } from './boneNames';
import type { ModelInfo, NodeInfo, Vec3 } from './gltfModel';

export const REQUIRED_HUMAN_BONES = [
  'hips',
  'spine',
  'head',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
] as const;

export function boneLabel(bone: string): string {
  return bone.replace(/([A-Z])/g, ' $1').toLowerCase();
}

export interface HumanoidMap {
  ok: boolean;
  /** VRM humanoid bone name -> node index (sides already corrected) */
  bones: Record<string, number>;
  missing: string[];
  unmapped: string[];
  method: 'vrm' | 'names' | 'names+shape';
  // Degrees about Y (0, 90, 180, 270) the model must be turned to face +Z, from where its feet
  // point
  turn: 0 | 90 | 180 | 270;
  swappedSides: boolean;
  armAngle: number | null;
  /** From the soles to the head joint, in the file's units */
  height: number;
  skirted: boolean;
  skirtColor: string | null;
  fingerCount: number;
}

type Part =
  | 'hips'
  | 'spine'
  | 'neck'
  | 'head'
  | 'shoulder'
  | 'upperarm'
  | 'lowerarm'
  | 'hand'
  | 'upperleg'
  | 'lowerleg'
  | 'foot'
  | 'toe'
  | 'finger';

const FINGER_WORDS: Record<string, 'Thumb' | 'Index' | 'Middle' | 'Ring' | 'Little'> = {
  thumb: 'Thumb',
  index: 'Index',
  pointer: 'Index',
  middle: 'Middle',
  ring: 'Ring',
  pinky: 'Little',
  pinkie: 'Little',
  little: 'Little',
};

const SPINE_LIKE = /^(spine|abdomen|stomach|torso|chest|upperchest|lowerchest|waist|trunk)/;

const PART_RULES: readonly (readonly [RegExp, Part])[] = [
  [/^(hips?|pelvis|pelvic)$/, 'hips'],
  [/^neck/, 'neck'],
  [/^(head|skull)$/, 'head'],
  [/^(clavicle|collar|collarbone|shoulder|scapula)$/, 'shoulder'],
  [/^(upperarm|uparm|armupper|arm|shldr|humerus|bicep)$/, 'upperarm'],
  [/^(lowerarm|forearm|armlower|elbow|radius)$/, 'lowerarm'],
  [/^(hand|wrist)$/, 'hand'],
  [/^(upperleg|upleg|legupper|thigh|femur)$/, 'upperleg'],
  [/^(lowerleg|calf|shin|leglower|knee|tibia|leg)$/, 'lowerleg'],
  [/^(foot|ankle)$/, 'foot'],
  [/^(toe|toes|toebase|ball|ballfoot)$/, 'toe'],
];

interface Cand {
  node: NodeInfo;
  parsed: ParsedBone;
  part: Part;
  finger?: 'Thumb' | 'Index' | 'Middle' | 'Ring' | 'Little';
}

function classify(node: NodeInfo, parsed: ParsedBone): Cand | null {
  if (parsed.extra) return null;
  const base = parsed.base;
  if (base === '') return null;
  if (SPINE_LIKE.test(base)) return { node, parsed, part: 'spine' };
  const fingerWord = parsed.words.find((w) => FINGER_WORDS[w] !== undefined);
  if (fingerWord) return { node, parsed, part: 'finger', finger: FINGER_WORDS[fingerWord] };
  if (base === 'hip' && parsed.side) return { node, parsed, part: 'upperleg' }; // "LeftHip" is the thigh in some rigs
  for (const [pattern, part] of PART_RULES) {
    if (pattern.test(base)) {
      if (part === 'hips' && parsed.side) return null; // "pelvis_l" is not the root
      return { node, parsed, part };
    }
  }
  return null;
}

const shallowest = (list: readonly Cand[]): Cand | undefined =>
  [...list].sort((a, b) => a.node.depth - b.node.depth || a.node.index - b.node.index)[0];

const sub = (a: Vec3, b: Vec3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function mapVrmHumanoid(model: ModelInfo): HumanoidMap {
  const bones = { ...(model.vrmBones ?? {}) };
  const missing = REQUIRED_HUMAN_BONES.filter((b) => bones[b] === undefined);
  const used = new Set(Object.values(bones));
  const node = (b: string): NodeInfo | undefined => {
    const index = bones[b];
    return index === undefined ? undefined : model.nodes[index];
  };
  const head = node('head');
  const foot = node('leftFoot') ?? node('rightFoot');
  return {
    ok: missing.length === 0,
    bones,
    missing: [...missing],
    unmapped: model.nodes
      .filter((n) => n.isJoint && !used.has(n.index) && n.name !== '')
      .map((n) => n.name)
      .slice(0, 60),
    method: 'vrm',
    turn: 0,
    swappedSides: false,
    armAngle: armAngleOf(node('leftUpperArm'), node('leftHand')),
    height: head && foot ? Math.max(0, head.world[1] - foot.world[1]) : 0,
    skirted: false,
    skirtColor: null,
    fingerCount: Object.keys(bones).filter((b) => /(Thumb|Index|Middle|Ring|Little)/.test(b))
      .length,
  };
}

function armAngleOf(upper: NodeInfo | undefined, hand: NodeInfo | undefined): number | null {
  if (!upper || !hand) return null;
  const [dx, dy, dz] = sub(hand.world, upper.world);
  const horizontal = Math.hypot(dx, dz);
  if (horizontal + Math.abs(dy) < 1e-6) return null;
  return Math.round((Math.atan2(-dy, horizontal) * 180) / Math.PI) + 0;
}

// Map the humanoid of a plain glTF by bone names and the shape of the skeleton.
export function mapHumanoid(model: ModelInfo): HumanoidMap {
  const nodes = model.nodes;
  const inSkeleton = new Set<number>(nodes.filter((n) => n.isJoint).map((n) => n.index));
  for (const n of [...nodes].sort((a, b) => a.depth - b.depth)) {
    if (!n.hasMesh && n.parent >= 0 && inSkeleton.has(n.parent)) inSkeleton.add(n.index);
  }
  const joints = nodes.filter((n) => inSkeleton.has(n.index));
  const cands: Cand[] = [];
  for (const node of joints) {
    const c = classify(node, parseBoneName(node.name));
    if (c) cands.push(c);
  }
  const of = (part: Part, side?: Side | null): Cand[] =>
    cands.filter((c) => c.part === part && (side === undefined || c.parsed.side === side));
  const parentOf = (n: NodeInfo): NodeInfo | undefined =>
    n.parent >= 0 ? nodes[n.parent] : undefined;
  const isExtraNode = (n: NodeInfo): boolean => parseBoneName(n.name).extra;
  const partOfNode = new Map<number, Part>(cands.map((c) => [c.node.index, c.part]));
  const isTrunkNode = (n: NodeInfo): boolean => {
    const p = partOfNode.get(n.index);
    return p === 'hips' || p === 'spine' || p === 'neck' || p === 'head';
  };
  /** The nearest ancestor that is a joint and not a helper */
  const climb = (n: NodeInfo): NodeInfo | undefined => {
    let at = parentOf(n);
    let guard = 0;
    while (at && guard++ < 64) {
      if (inSkeleton.has(at.index) && !isExtraNode(at)) return at;
      at = parentOf(at);
    }
    return undefined;
  };
  const ancestors = (n: NodeInfo): NodeInfo[] => {
    const out: NodeInfo[] = [];
    let at = parentOf(n);
    let guard = 0;
    while (at && guard++ < 256) {
      out.push(at);
      at = parentOf(at);
    }
    return out;
  };

  const maxYMemo = new Map<number, number>();
  const maxY = (n: NodeInfo): number => {
    const cached = maxYMemo.get(n.index);
    if (cached !== undefined) return cached;
    let m = n.world[1];
    for (const c of n.children) {
      const child = nodes[c];
      if (child && inSkeleton.has(child.index)) m = Math.max(m, maxY(child));
    }
    maxYMemo.set(n.index, m);
    return m;
  };
  const headByShape = (root: NodeInfo): NodeInfo | undefined => {
    const top = maxY(root);
    const feet = Math.min(...joints.map((j) => j.world[1]));
    const total = top - feet;
    if (!(total > 1e-6)) return undefined;
    let at = root;
    for (let step = 0; step < 24; step++) {
      const next = at.children
        .map((c) => nodes[c] as NodeInfo)
        .filter((c) => inSkeleton.has(c.index))
        .sort((a, b) => maxY(b) - maxY(a))[0];
      if (!next) return undefined;
      at = next;
      if (
        maxY(at) - at.world[1] <= 0.14 * total &&
        at.world[1] > root.world[1] + 0.5 * (top - root.world[1])
      )
        return at;
    }
    return undefined;
  };

  const bones: Record<string, number> = {};
  const set = (bone: string, node: NodeInfo | undefined): void => {
    if (node) bones[bone] = node.index;
  };
  let usedShape = false;

  // ---- the trunk: hips to head, and what lies between
  let hips = shallowest(of('hips'))?.node;
  if (!hips) {
    // The root of the legs: the nearest joint above both thighs.
    const l = shallowest(of('upperleg', 'left'))?.node;
    const r = shallowest(of('upperleg', 'right'))?.node;
    if (l && r) {
      const above = new Set(ancestors(l).map((n) => n.index));
      hips = ancestors(r).find((n) => above.has(n.index) && inSkeleton.has(n.index));
      if (hips) usedShape = true;
    }
  }
  let head = shallowest(of('head'))?.node;
  if (!head && hips) {
    head = headByShape(hips);
    if (head) usedShape = true;
  }
  set('hips', hips);
  set('head', head);
  if (head && hips) {
    const path = ancestors(head);
    const at = path.findIndex((n) => n.index === hips.index);
    if (at >= 0) {
      const inPath = path
        .slice(0, at)
        .reverse()
        .filter((n) => inSkeleton.has(n.index)); // hips-side first
      const between = inPath.filter((n) => !isExtraNode(n));
      const namedNeck = between.filter((n) => partOfNode.get(n.index) === 'neck');
      let neck: NodeInfo | undefined = namedNeck[0];
      // A neck that is only "neck twist" bones is still the neck.
      neck ??= inPath.find((n) => parseBoneName(n.name).words.includes('neck'));
      if (!neck && between.length >= 3) {
        // nothing is called neck: it is the first bone up in the top quarter between the hips and
        // the head
        const threshold = hips.world[1] + 0.72 * (head.world[1] - hips.world[1]);
        neck = between.slice(1).find((n) => n.world[1] >= threshold);
        if (neck) usedShape = true;
      }
      const spine = between.filter((n) => n !== neck && !namedNeck.includes(n));
      // A named neck bone sits above the spine; anything beside the path is ignored.
      const neckDepth = neck?.depth;
      const below = neckDepth !== undefined ? spine.filter((n) => n.depth < neckDepth) : spine;
      set('neck', neck);
      if (below.length >= 1) set('spine', below[0]);
      if (below.length === 2) set('chest', below[1]);
      if (below.length >= 3) {
        set('chest', below[Math.floor((below.length - 1) / 2)]);
        set('upperChest', below[below.length - 1]);
      }
    }
  }

  const limbs: [Side, 'left' | 'right'][] = [
    ['left', 'left'],
    ['right', 'right'],
  ];
  for (const [side, prefix] of limbs) {
    const hand = shallowest(of('hand', side))?.node;
    let lowerArm = shallowest(of('lowerarm', side))?.node;
    let upperArm = shallowest(of('upperarm', side))?.node;
    if (hand && !lowerArm) {
      const up = climb(hand);
      if (up && !isTrunkNode(up)) {
        lowerArm = up;
        usedShape = true;
      }
    }
    if (lowerArm && !upperArm) {
      const up = climb(lowerArm);
      if (up && !isTrunkNode(up) && partOfNode.get(up.index) !== 'shoulder') {
        upperArm = up;
        usedShape = true;
      }
    }
    // "Arm" alone named both the upper and the lower arm in some rigs
    if (hand && lowerArm && upperArm && lowerArm.index === upperArm.index) {
      const up = climb(lowerArm);
      upperArm = up && !isTrunkNode(up) ? up : undefined;
    }
    const shoulder = shallowest(of('shoulder', side))?.node;
    set(
      `${prefix}Shoulder`,
      shoulder && upperArm && shoulder.index !== upperArm.index ? shoulder : undefined,
    );
    set(`${prefix}UpperArm`, upperArm);
    set(`${prefix}LowerArm`, lowerArm);
    set(`${prefix}Hand`, hand);

    const foot = shallowest(of('foot', side))?.node;
    let lowerLeg = shallowest(of('lowerleg', side))?.node;
    let upperLeg = shallowest(of('upperleg', side))?.node;
    if (foot && !lowerLeg) {
      const up = climb(foot);
      if (up && !isTrunkNode(up)) {
        lowerLeg = up;
        usedShape = true;
      }
    }
    if (lowerLeg && !upperLeg) {
      const up = climb(lowerLeg);
      if (up && !isTrunkNode(up)) {
        upperLeg = up;
        usedShape = true;
      }
    }
    if (foot && lowerLeg && upperLeg && lowerLeg.index === upperLeg.index) {
      const up = climb(lowerLeg);
      upperLeg = up && !isTrunkNode(up) ? up : undefined;
    }
    set(`${prefix}UpperLeg`, upperLeg);
    set(`${prefix}LowerLeg`, lowerLeg);
    set(`${prefix}Foot`, foot);
    if (foot) {
      const toe = shallowest(
        of('toe').filter((c) => ancestors(c.node).some((a) => a.index === foot.index)),
      );
      set(`${prefix}Toes`, toe?.node);
    }
  }

  let fingerCount = 0;
  for (const [, prefix] of limbs) {
    const hand =
      bones[`${prefix}Hand`] !== undefined ? nodes[bones[`${prefix}Hand`] as number] : undefined;
    if (!hand) continue;
    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Little'] as const) {
      const chain = of('finger')
        .filter((c) => c.finger === finger && ancestors(c.node).some((a) => a.index === hand.index))
        .sort((a, b) => a.node.depth - b.node.depth || a.node.index - b.node.index);
      const stages =
        finger === 'Thumb'
          ? ['Metacarpal', 'Proximal', 'Distal']
          : ['Proximal', 'Intermediate', 'Distal'];
      const seenDepth = new Set<number>();
      let stage = 0;
      for (const c of chain) {
        if (seenDepth.has(c.node.depth) || stage >= stages.length) continue;
        seenDepth.add(c.node.depth);
        set(`${prefix}${finger}${stages[stage]}`, c.node);
        stage++;
        fingerCount++;
      }
    }
  }

  // ---- left and right, and which way the model faces: from where the limbs are
  const pos = (bone: string): Vec3 | null => {
    const i = bones[bone];
    return i === undefined ? null : (nodes[i] as NodeInfo).world;
  };
  const mid = (a: Vec3 | null, b: Vec3 | null): Vec3 | null =>
    a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] : (a ?? b);
  const leftCentre = mid(pos('leftUpperLeg'), pos('leftUpperArm'));
  const rightCentre = mid(pos('rightUpperLeg'), pos('rightUpperArm'));
  let forward: [number, number] | null = null;
  const toeL = pos('leftToes');
  const footL = pos('leftFoot');
  const toeR = pos('rightToes');
  const footR = pos('rightFoot');
  if (toeL && footL && toeR && footR) {
    forward = [
      toeL[0] - footL[0] + (toeR[0] - footR[0]),
      toeL[2] - footL[2] + (toeR[2] - footR[2]),
    ];
  } else if (toeL && footL) {
    forward = [toeL[0] - footL[0], toeL[2] - footL[2]];
  } else if (toeR && footR) {
    forward = [toeR[0] - footR[0], toeR[2] - footR[2]];
  }
  let leftward: [number, number] | null = null;
  if (leftCentre && rightCentre)
    leftward = [leftCentre[0] - rightCentre[0], leftCentre[2] - rightCentre[2]];
  // If the left is where the model's front says the right should be, the names are the wrong way
  // round
  let swappedSides = false;
  let facing: [number, number] | null = forward && Math.hypot(...forward) > 1e-6 ? forward : null;
  if (leftward && Math.hypot(...leftward) > 1e-6) {
    const impliedForward: [number, number] = [-leftward[1], leftward[0]];
    if (facing) {
      const dot = facing[0] * impliedForward[0] + facing[1] * impliedForward[1];
      if (dot < 0) swappedSides = true;
    } else {
      facing = impliedForward;
    }
  }
  if (swappedSides) {
    for (const key of Object.keys(bones)) {
      if (key.startsWith('left')) {
        const mirror = `right${key.slice(4)}`;
        const a = bones[key] as number;
        const b = bones[mirror];
        if (b !== undefined) {
          bones[key] = b;
          bones[mirror] = a;
        }
      }
    }
  }
  let turn: 0 | 90 | 180 | 270 = 0;
  if (facing) {
    const angle = (Math.atan2(facing[0], facing[1]) * 180) / Math.PI; // 0 = +Z, positive toward +X
    const snapped = (((Math.round(-angle / 90) * 90) % 360) + 360) % 360;
    turn = snapped as 0 | 90 | 180 | 270;
  }

  const missing = REQUIRED_HUMAN_BONES.filter((b) => bones[b] === undefined);
  const usedIndexes = new Set(Object.values(bones));
  const unmapped = joints
    .filter((n) => !usedIndexes.has(n.index) && n.name !== '')
    .map((n) => n.name)
    .slice(0, 60);

  const headPos = pos('head');
  const soles = [pos('leftFoot'), pos('rightFoot')].filter((p): p is Vec3 => p !== null);
  const skirtMaterial = model.materials.find((m) => mentionsSkirt(m.name));
  const skirted =
    joints.some((n) => mentionsSkirt(n.name)) ||
    model.meshNames.some((n) => mentionsSkirt(n)) ||
    skirtMaterial !== undefined;
  return {
    ok: missing.length === 0,
    bones,
    missing: [...missing],
    unmapped,
    method: usedShape ? 'names+shape' : 'names',
    turn,
    swappedSides,
    armAngle: armAngleOf(
      bones.leftUpperArm !== undefined ? nodes[bones.leftUpperArm] : undefined,
      bones.leftHand !== undefined ? nodes[bones.leftHand] : undefined,
    ),
    height:
      headPos && soles.length > 0
        ? Math.max(0, headPos[1] - Math.min(...soles.map((s) => s[1])))
        : 0,
    skirted,
    skirtColor: skirtMaterial?.color ? srgbHex(skirtMaterial.color) : null,
    fingerCount,
  };
}

export function srgbHex(c: Vec3): string {
  const channel = (v: number): string => {
    const lin = Math.min(1, Math.max(0, v));
    const s = lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, s)) * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(c[0])}${channel(c[1])}${channel(c[2])}`;
}
