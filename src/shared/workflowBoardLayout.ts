// board layout (Workflows v2, A4)

import { flattenSteps, type Step } from './workflow';
import type { BranchName, StepAddress } from './workflowEditorModel';

export const CARD_W = 184;
export const CARD_H = 108;
export const DIAMOND_W = 148;
export const DIAMOND_H = 124;
export const SLOT_W = 120;
export const SLOT_H = 72;
export const JOIN_SIZE = 14;
export const GAP_X = 64;
export const GAP_Y = 40;
export const ROW_GAP = 72;
export const LOOP_PAD = 28;
export const LOOP_HEADER = 40;
export const LOOP_CURL = 52;
export const BOARD_PAD = 56;
/** A top-level row wraps before it gets wider than this (board units) */
export const DEFAULT_ROW_WIDTH = 1500;

export type BoardNodeKind = Step['kind'] | 'trigger' | 'slot' | 'join';

export interface Pt {
  x: number;
  y: number;
}

export interface BoardNode {
  id: string;
  stepId: string | null;
  kind: BoardNodeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  position: number | null;
  parentId: string | null;
  branch: BranchName | null;
  address: StepAddress | null;
  // A fan-out: how many photocopies are stacked.
  stack?: number;
  max?: number;
}

export type BoardEdgeKind = 'next' | 'yes' | 'no' | 'join' | 'loop' | 'wrap';

export interface BoardEdge {
  id: string;
  kind: BoardEdgeKind;
  fromId: string;
  toId: string;
  from: Pt;
  to: Pt;
  /** SVG path data for the string */
  d: string;
  /** The middle of the string (labels and the "max" tag sit here) */
  mid: Pt;
  label?: string;
  gapY?: number;
  owner?: string;
  branch?: 'then' | 'else';
}

/** A place a dragged card can be dropped: the list it belongs to and its index in it */
export interface DropSlot {
  id: string;
  address: StepAddress;
  x: number;
  y: number;
}

export interface BoardLayout {
  nodes: BoardNode[];
  edges: BoardEdge[];
  slots: DropSlot[];
  // The area everything is inside, with padding.
  bounds: { x: number; y: number; w: number; h: number };
  rows: number;
}

export interface LayoutOptions {
  maxRowWidth?: number;
  withTrigger?: boolean;
}

const cubicAt = (a: Pt, b: Pt, c: Pt, d: Pt, t: number): Pt => {
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
  };
};

const round = (n: number): number => Math.round(n * 10) / 10;

// The SVG path of a string and its middle.
export function stringPath(
  from: Pt,
  to: Pt,
  kind: BoardEdgeKind,
  gapY?: number,
): { d: string; mid: Pt } {
  const p = (pt: Pt) => `${round(pt.x)} ${round(pt.y)}`;
  if (kind === 'wrap') {
    const my = gapY ?? (from.y + to.y) / 2;
    const sx = to.x - 26;
    return {
      d: [
        `M ${p(from)}`,
        `C ${round(from.x + 46)} ${round(from.y)}, ${round(from.x + 46)} ${round(my)}, ${round(from.x)} ${round(my)}`,
        `L ${round(sx)} ${round(my)}`,
        `C ${round(sx - 30)} ${round(my)}, ${round(sx - 30)} ${round(to.y)}, ${round(sx)} ${round(to.y)}`,
        `L ${p(to)}`,
      ].join(' '),
      mid: { x: round((from.x + sx) / 2), y: round(my) },
    };
  }
  let c1: Pt;
  let c2: Pt;
  if (kind === 'loop') {
    const depth = Math.max(from.y, to.y) + LOOP_CURL;
    const spread = from.x === to.x ? 28 : 0;
    c1 = { x: from.x + spread, y: depth };
    c2 = { x: to.x - spread, y: depth };
  } else {
    const dx = to.x - from.x;
    const sag = Math.min(16, Math.abs(dx) * 0.08);
    c1 = { x: from.x + dx * 0.45, y: from.y + sag };
    c2 = { x: from.x + dx * 0.55, y: to.y + sag };
  }
  const mid = cubicAt(from, c1, c2, to, 0.5);
  return {
    d: `M ${p(from)} C ${p(c1)}, ${p(c2)}, ${p(to)}`,
    mid: { x: round(mid.x), y: round(mid.y) },
  };
}

interface RawEdge {
  id: string;
  kind: BoardEdgeKind;
  fromId: string;
  toId: string;
  from: Pt;
  to: Pt;
  label?: string;
  gapY?: number;
  owner?: string;
  branch?: 'then' | 'else';
}

interface Laid {
  nodes: BoardNode[];
  edges: RawEdge[];
  slots: DropSlot[];
  w: number;
  h: number;
  /** Where a string comes in and goes out (relative), and the nodes they belong to */
  entry: Pt;
  entryId: string;
  exit: Pt;
  exitId: string;
}

function shift(laid: Laid, dx: number, dy: number): Laid {
  return {
    nodes: laid.nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })),
    edges: laid.edges.map((e) => ({
      ...e,
      from: { x: e.from.x + dx, y: e.from.y + dy },
      to: { x: e.to.x + dx, y: e.to.y + dy },
    })),
    slots: laid.slots.map((s) => ({ ...s, x: s.x + dx, y: s.y + dy })),
    w: laid.w,
    h: laid.h,
    entry: { x: laid.entry.x + dx, y: laid.entry.y + dy },
    entryId: laid.entryId,
    exit: { x: laid.exit.x + dx, y: laid.exit.y + dy },
    exitId: laid.exitId,
  };
}

interface Context {
  positionOf: Map<string, number>;
}

const addressOf = (
  parentId: string | null,
  branch: BranchName | null,
  index: number,
): StepAddress => ({ parentId, branch, index });

function cardLaid(
  step: Step,
  depth: number,
  ctx: Context,
  address: StepAddress,
  w = CARD_W,
  h = CARD_H,
): Laid {
  const node: BoardNode = {
    id: step.id,
    stepId: step.id,
    kind: step.kind,
    x: 0,
    y: 0,
    w,
    h,
    depth,
    position: ctx.positionOf.get(step.id) ?? null,
    parentId: address.parentId,
    branch: address.branch,
    address,
    ...(step.kind === 'fanout' ? { stack: step.lanes.length } : {}),
  };
  return {
    nodes: [node],
    edges: [],
    slots: [],
    w,
    h,
    entry: { x: 0, y: h / 2 },
    entryId: step.id,
    exit: { x: w, y: h / 2 },
    exitId: step.id,
  };
}

function slotLaid(parentId: string | null, branch: BranchName | null, depth: number): Laid {
  const id = `slot:${parentId ?? 'root'}:${branch ?? 'top'}`;
  const address = addressOf(parentId, branch, 0);
  return {
    nodes: [
      {
        id,
        stepId: null,
        kind: 'slot',
        x: 0,
        y: 0,
        w: SLOT_W,
        h: SLOT_H,
        depth,
        position: null,
        parentId,
        branch,
        address,
      },
    ],
    edges: [],
    slots: [{ id: `drop:${id}`, address, x: SLOT_W / 2, y: SLOT_H / 2 }],
    w: SLOT_W,
    h: SLOT_H,
    entry: { x: 0, y: SLOT_H / 2 },
    entryId: id,
    exit: { x: SLOT_W, y: SLOT_H / 2 },
    exitId: id,
  };
}

function sequenceLaid(
  steps: readonly Step[],
  depth: number,
  parentId: string | null,
  branch: BranchName | null,
  ctx: Context,
): Laid {
  if (steps.length === 0) return slotLaid(parentId, branch, depth);
  const items = steps.map((step, index) =>
    itemLaid(step, depth, addressOf(parentId, branch, index), ctx),
  );
  return composeLine(items, parentId, branch);
}

function composeLine(items: Laid[], parentId: string | null, branch: BranchName | null): Laid {
  const lineY = Math.max(...items.map((i) => i.entry.y));
  const placed: Laid[] = [];
  // Each piece's left edge
  const lefts: number[] = [];
  let x = 0;
  for (const item of items) {
    lefts.push(x);
    placed.push(shift(item, x, lineY - item.entry.y));
    x += item.w + GAP_X;
  }
  const width = x - GAP_X;
  const height = Math.max(...placed.map((p, i) => lineY - items[i]!.entry.y + p.h));
  const nodes = placed.flatMap((p) => p.nodes);
  const edges: RawEdge[] = placed.flatMap((p) => p.edges);
  const slots: DropSlot[] = placed.flatMap((p) => p.slots);
  for (let i = 1; i < placed.length; i++) {
    const a = placed[i - 1]!;
    const b = placed[i]!;
    edges.push({
      id: `${a.exitId}>${b.entryId}`,
      kind: 'next',
      fromId: a.exitId,
      toId: b.entryId,
      from: a.exit,
      to: b.entry,
    });
    slots.push({
      id: `drop:${parentId ?? 'root'}:${branch ?? 'top'}:${i}`,
      address: addressOf(parentId, branch, i),
      x: lefts[i]! - GAP_X / 2,
      y: (a.exit.y + b.entry.y) / 2,
    });
  }
  const first = placed[0]!;
  const last = placed[placed.length - 1]!;
  slots.push(
    {
      id: `drop:${parentId ?? 'root'}:${branch ?? 'top'}:0`,
      address: addressOf(parentId, branch, 0),
      x: lefts[0]! - GAP_X / 2,
      y: first.entry.y,
    },
    {
      id: `drop:${parentId ?? 'root'}:${branch ?? 'top'}:${items.length}`,
      address: addressOf(parentId, branch, items.length),
      x: lefts[lefts.length - 1]! + items[items.length - 1]!.w + GAP_X / 2,
      y: last.exit.y,
    },
  );
  return {
    nodes,
    edges,
    slots,
    w: width,
    h: height,
    entry: first.entry,
    entryId: first.entryId,
    exit: last.exit,
    exitId: last.exitId,
  };
}

function itemLaid(step: Step, depth: number, address: StepAddress, ctx: Context): Laid {
  if (step.kind === 'condition') return conditionLaid(step, depth, address, ctx);
  if (step.kind === 'loop') return loopLaid(step, depth, address, ctx);
  return cardLaid(step, depth, ctx, address);
}

function conditionLaid(
  step: Extract<Step, { kind: 'condition' }>,
  depth: number,
  address: StepAddress,
  ctx: Context,
): Laid {
  const thenLaid = sequenceLaid(step.then, depth + 1, step.id, 'then', ctx);
  const elseLaid = sequenceLaid(step.else, depth + 1, step.id, 'else', ctx);
  const thenLine = thenLaid.entry.y;
  const elseTop = thenLaid.h + GAP_Y;
  const elseLine = elseTop + elseLaid.entry.y;
  const centre = (thenLine + elseLine) / 2;
  const diamondTop = centre - DIAMOND_H / 2;
  const down = Math.max(0, -diamondTop);
  const branchX = DIAMOND_W + GAP_X;
  const joinX = branchX + Math.max(thenLaid.w, elseLaid.w) + GAP_X / 2;
  const c = centre + down;

  const diamond: BoardNode = {
    id: step.id,
    stepId: step.id,
    kind: 'condition',
    x: 0,
    y: c - DIAMOND_H / 2,
    w: DIAMOND_W,
    h: DIAMOND_H,
    depth,
    position: ctx.positionOf.get(step.id) ?? null,
    parentId: address.parentId,
    branch: address.branch,
    address,
  };
  const joinId = `join:${step.id}`;
  const join: BoardNode = {
    id: joinId,
    stepId: null,
    kind: 'join',
    x: joinX - JOIN_SIZE / 2,
    y: c - JOIN_SIZE / 2,
    w: JOIN_SIZE,
    h: JOIN_SIZE,
    depth,
    position: null,
    parentId: address.parentId,
    branch: address.branch,
    address: null,
  };
  const t = shift(thenLaid, branchX, down);
  const e = shift(elseLaid, branchX, elseTop + down);
  const joinPt = { x: joinX, y: c };
  const edges: RawEdge[] = [
    ...t.edges,
    ...e.edges,
    {
      id: `${step.id}>${t.entryId}:yes`,
      kind: 'yes',
      fromId: step.id,
      toId: t.entryId,
      from: { x: DIAMOND_W, y: c },
      to: t.entry,
      label: 'if it holds',
      owner: step.id,
    },
    {
      id: `${step.id}>${e.entryId}:no`,
      kind: 'no',
      fromId: step.id,
      toId: e.entryId,
      from: { x: DIAMOND_W, y: c },
      to: e.entry,
      label: 'otherwise',
      owner: step.id,
    },
    {
      id: `${t.exitId}>${joinId}`,
      kind: 'join',
      fromId: t.exitId,
      toId: joinId,
      from: t.exit,
      to: joinPt,
      owner: step.id,
      branch: 'then',
    },
    {
      id: `${e.exitId}>${joinId}`,
      kind: 'join',
      fromId: e.exitId,
      toId: joinId,
      from: e.exit,
      to: joinPt,
      owner: step.id,
      branch: 'else',
    },
  ];
  return {
    nodes: [diamond, ...t.nodes, ...e.nodes, join],
    edges,
    slots: [...t.slots, ...e.slots],
    w: joinX + JOIN_SIZE / 2,
    h: Math.max(elseTop + down + elseLaid.h, c + DIAMOND_H / 2),
    entry: { x: 0, y: c },
    entryId: step.id,
    exit: joinPt,
    exitId: joinId,
  };
}

function loopLaid(
  step: Extract<Step, { kind: 'loop' }>,
  depth: number,
  address: StepAddress,
  ctx: Context,
): Laid {
  const body = sequenceLaid(step.body, depth + 1, step.id, 'body', ctx);
  const inner = shift(body, LOOP_PAD, LOOP_HEADER);
  const w = body.w + LOOP_PAD * 2;
  const h = LOOP_HEADER + body.h + LOOP_CURL + 14;
  const frame: BoardNode = {
    id: step.id,
    stepId: step.id,
    kind: 'loop',
    x: 0,
    y: 0,
    w,
    h,
    depth,
    position: ctx.positionOf.get(step.id) ?? null,
    parentId: address.parentId,
    branch: address.branch,
    address,
    max: step.max,
  };
  const edges: RawEdge[] = [...inner.edges];
  const firstNode = inner.nodes.find((n) => n.id === inner.entryId);
  const lastNode = inner.nodes.find((n) => n.id === inner.exitId);
  if (firstNode && lastNode) {
    // the string curls from the bottom of the last card back to the bottom of the first
    const bottom = (n: BoardNode): Pt => ({ x: n.x + n.w / 2, y: n.y + n.h });
    edges.push({
      id: `${lastNode.id}>${firstNode.id}:loop`,
      kind: 'loop',
      fromId: lastNode.id,
      toId: firstNode.id,
      from: bottom(lastNode),
      to: bottom(firstNode),
      owner: step.id,
    });
  }
  return {
    nodes: [frame, ...inner.nodes],
    edges,
    slots: inner.slots,
    w,
    h,
    entry: inner.entry,
    entryId: inner.entryId,
    exit: inner.exit,
    exitId: inner.exitId,
  };
}

function triggerLaid(): Laid {
  return {
    nodes: [
      {
        id: 'trigger',
        stepId: null,
        kind: 'trigger',
        x: 0,
        y: 0,
        w: CARD_W,
        h: CARD_H,
        depth: 0,
        position: null,
        parentId: null,
        branch: null,
        address: null,
      },
    ],
    edges: [],
    slots: [],
    w: CARD_W,
    h: CARD_H,
    entry: { x: 0, y: CARD_H / 2 },
    entryId: 'trigger',
    exit: { x: CARD_W, y: CARD_H / 2 },
    exitId: 'trigger',
  };
}

export function layoutBoard(steps: readonly Step[], options: LayoutOptions = {}): BoardLayout {
  const maxRow = options.maxRowWidth ?? DEFAULT_ROW_WIDTH;
  const ctx: Context = {
    positionOf: new Map(flattenSteps(steps).map((f) => [f.step.id, f.position])),
  };
  const items: Laid[] = [];
  if (options.withTrigger !== false) items.push(triggerLaid());
  steps.forEach((step, index) => items.push(itemLaid(step, 0, addressOf(null, null, index), ctx)));
  if (steps.length === 0) items.push(slotLaid(null, null, 0));

  // Break the line into rows.
  const rows: Laid[][] = [];
  let row: Laid[] = [];
  let used = 0;
  for (const item of items) {
    const next = used === 0 ? item.w : used + GAP_X + item.w;
    if (used > 0 && next > maxRow) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(item);
    used = used === 0 ? item.w : used + GAP_X + item.w;
  }
  if (row.length > 0) rows.push(row);

  const nodes: BoardNode[] = [];
  const rawEdges: RawEdge[] = [];
  const slots: DropSlot[] = [];
  const placedItems: Laid[] = [];
  const rowOfItem: number[] = [];
  const leftOfItem: number[] = [];
  const gapAfterRow: number[] = [];
  let y = 0;
  let maxW = 0;
  rows.forEach((r, rowIndex) => {
    const lineY = Math.max(...r.map((i) => i.entry.y));
    let x = 0;
    let rowH = 0;
    for (const item of r) {
      const placed = shift(item, x, y + lineY - item.entry.y);
      placedItems.push(placed);
      rowOfItem.push(rowIndex);
      leftOfItem.push(x);
      nodes.push(...placed.nodes);
      rawEdges.push(...placed.edges);
      slots.push(...placed.slots);
      rowH = Math.max(rowH, lineY - item.entry.y + item.h);
      x += item.w + GAP_X;
    }
    maxW = Math.max(maxW, x - GAP_X);
    gapAfterRow[rowIndex] = y + rowH + ROW_GAP / 2;
    y += rowH + ROW_GAP;
  });
  const totalH = y - ROW_GAP;

  const hasTrigger = options.withTrigger !== false;
  const isSlotOnly = steps.length === 0;
  for (let i = 1; i < placedItems.length; i++) {
    const a = placedItems[i - 1]!;
    const b = placedItems[i]!;
    const wrapped = b.entry.x < a.exit.x;
    rawEdges.push({
      id: `${a.exitId}>${b.entryId}`,
      kind: wrapped ? 'wrap' : 'next',
      fromId: a.exitId,
      toId: b.entryId,
      from: a.exit,
      to: b.entry,
      ...(wrapped ? { gapY: gapAfterRow[rowOfItem[i - 1] ?? 0] } : {}),
    });
    // Top-level drop slots between two steps (the slot between the trigger and the first step is
    // index 0).
    const stepIndex = i - (hasTrigger ? 1 : 0);
    if (!isSlotOnly || stepIndex > 0) {
      slots.push({
        id: `drop:root:top:${stepIndex}`,
        address: addressOf(null, null, Math.max(0, stepIndex)),
        x: leftOfItem[i]! - GAP_X / 2,
        y: wrapped ? b.entry.y : (a.exit.y + b.entry.y) / 2,
      });
    }
  }
  const last = placedItems[placedItems.length - 1];
  if (last && !isSlotOnly) {
    slots.push({
      id: `drop:root:top:${steps.length}`,
      address: addressOf(null, null, steps.length),
      x: leftOfItem[leftOfItem.length - 1]! + last.w + GAP_X / 2,
      y: last.exit.y,
    });
  }

  // The `composeLine` slots at index 0/last inside nested lists are kept
  const seen = new Set<string>();
  const uniqueSlots = slots.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));

  const edges: BoardEdge[] = rawEdges.map((e) => {
    const { d, mid } = stringPath(e.from, e.to, e.kind, e.gapY);
    return { ...e, d, mid };
  });
  const bounds = {
    x: -BOARD_PAD,
    y: -BOARD_PAD,
    w: maxW + BOARD_PAD * 2,
    h: Math.max(totalH, CARD_H) + BOARD_PAD * 2 + LOOP_CURL / 2,
  };
  return { nodes, edges, slots: uniqueSlots, bounds, rows: rows.length };
}

export const nodeOf = (layout: BoardLayout, id: string): BoardNode | undefined =>
  layout.nodes.find((n) => n.id === id);

export function fitTransform(
  layout: Pick<BoardLayout, 'bounds'>,
  view: { w: number; h: number },
  maxScale = 1,
): { scale: number; x: number; y: number } {
  const { bounds } = layout;
  const scale = Math.max(0.2, Math.min(maxScale, view.w / bounds.w, view.h / bounds.h));
  return {
    scale,
    x: (view.w - bounds.w * scale) / 2 - bounds.x * scale,
    y: (view.h - bounds.h * scale) / 2 - bounds.y * scale,
  };
}

export function nearestSlot(layout: BoardLayout, at: Pt, radius = 70): DropSlot | null {
  let best: DropSlot | null = null;
  let bestDistance = radius;
  for (const slot of layout.slots) {
    const d = Math.hypot(slot.x - at.x, slot.y - at.y);
    if (d <= bestDistance) {
      best = slot;
      bestDistance = d;
    }
  }
  return best;
}

export function nodeAt(layout: BoardLayout, at: Pt): BoardNode | null {
  let best: BoardNode | null = null;
  for (const n of layout.nodes) {
    if (n.kind === 'join') continue;
    if (at.x >= n.x && at.x <= n.x + n.w && at.y >= n.y && at.y <= n.y + n.h) {
      if (!best || n.w * n.h < best.w * best.h) best = n;
    }
  }
  return best;
}
