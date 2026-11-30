import type { FlowCell, FlowEntry, FlowNode, RunFlow } from './runGraph';

export type Orientation = 'down' | 'right';

export interface LayoutMetrics {
  nodeMain: number;
  nodeCross: number;
  gapMain: number;
  gapCross: number;
  /** Padding inside a helper's lane background */
  pad: number;
  margin: number;
}

/** node sizes in pixels: wide and short going down, narrow and tall going along */
export const METRICS: Readonly<Record<Orientation, LayoutMetrics>> = {
  down: { nodeMain: 48, nodeCross: 252, gapMain: 26, gapCross: 22, pad: 10, margin: 28 },
  right: { nodeMain: 228, nodeCross: 58, gapMain: 40, gapCross: 18, pad: 10, margin: 28 },
};

export interface PlacedNode {
  node: FlowNode;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedEdge {
  id: string;
  from: string;
  to: string;
  d: string;
  /** The edge's bounding box, for culling */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The soft background behind a helper's lane */
export interface PlacedBand {
  id: string;
  // The helper's node (the lane branches off it).
  helperNodeId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
}

export interface RunLayout {
  orientation: Orientation;
  metrics: LayoutMetrics;
  nodes: PlacedNode[];
  byId: Map<string, PlacedNode>;
  edges: PlacedEdge[];
  bands: PlacedBand[];
  width: number;
  height: number;
}

interface Ext {
  main: number;
  cross: number;
}

interface Port {
  id: string;
  m: number;
  c: number;
}

type Pt = [number, number];

export function roundedPath(points: readonly Pt[], r = 7): string {
  if (points.length === 0) return '';
  const first = points[0]!;
  let d = `M ${first[0]} ${first[1]}`;
  for (let i = 1; i < points.length; i++) {
    const cur = points[i]!;
    const prev = points[i - 1]!;
    const next = points[i + 1];
    if (!next) {
      d += ` L ${cur[0]} ${cur[1]}`;
      continue;
    }
    const inLen = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    const outLen = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
    const k = Math.min(r, inLen / 2, outLen / 2);
    if (k < 0.5) {
      d += ` L ${cur[0]} ${cur[1]}`;
      continue;
    }
    const ax = cur[0] - ((cur[0] - prev[0]) / inLen) * k;
    const ay = cur[1] - ((cur[1] - prev[1]) / inLen) * k;
    const bx = cur[0] + ((next[0] - cur[0]) / outLen) * k;
    const by = cur[1] + ((next[1] - cur[1]) / outLen) * k;
    d += ` L ${ax} ${ay} Q ${cur[0]} ${cur[1]} ${bx} ${by}`;
  }
  return d;
}

// Place every node of a flow.
export function layoutRun(flow: RunFlow, orientation: Orientation = 'down'): RunLayout {
  const M = METRICS[orientation];
  const NM = M.nodeMain;
  const NC = M.nodeCross;
  const GM = M.gapMain;
  const GC = M.gapCross;
  const PAD = M.pad;

  const entryExt = new Map<FlowEntry, Ext>();
  const cellExt = new Map<FlowCell, Ext>();

  const chainMain = (entry: FlowEntry): number =>
    entry.chain.length * NM + (entry.chain.length - 1) * GM;
  /** Where along the entry the last chain node starts */
  const lastNodeAt = (entry: FlowEntry): number => (entry.chain.length - 1) * (NM + GM);

  const measureLane = (cells: readonly FlowCell[]): Ext => {
    let main = 0;
    let cross = 0;
    cells.forEach((cell, i) => {
      const e = measureCell(cell);
      main += e.main + (i > 0 ? GM : 0);
      cross = Math.max(cross, e.cross);
    });
    return { main, cross };
  };
  const measureEntry = (entry: FlowEntry): Ext => {
    const known = entryExt.get(entry);
    if (known) return known;
    let ext: Ext = { main: chainMain(entry), cross: NC };
    if (entry.lane && entry.lane.length > 0) {
      const lane = measureLane(entry.lane);
      // The lane starts one row below the helper's own node and one column over.
      ext = {
        main: Math.max(ext.main, lastNodeAt(entry) + NM + GM + lane.main + PAD),
        cross: NC + GC + lane.cross + 2 * PAD,
      };
    }
    entryExt.set(entry, ext);
    return ext;
  };
  const measureCell = (cell: FlowCell): Ext => {
    const known = cellExt.get(cell);
    if (known) return known;
    let main = 0;
    let cross = 0;
    cell.forEach((entry, i) => {
      const e = measureEntry(entry);
      main = Math.max(main, e.main);
      cross += e.cross + (i > 0 ? GC : 0);
    });
    const ext = { main, cross };
    cellExt.set(cell, ext);
    return ext;
  };

  // ---- placing (in main/cross space; converted to x/y when stored)
  const margin = M.margin;
  const toXY = (m: number, c: number): Pt =>
    orientation === 'down' ? [c + margin, m + margin] : [m + margin, c + margin];
  const nodes: PlacedNode[] = [];
  const byId = new Map<string, PlacedNode>();
  const edges: PlacedEdge[] = [];
  const bands: PlacedBand[] = [];
  const edgeIds = new Set<string>();

  const place = (node: FlowNode, m: number, c: number): void => {
    const [x, y] = toXY(m, c);
    const w = orientation === 'down' ? NC : NM;
    const h = orientation === 'down' ? NM : NC;
    const placed: PlacedNode = { node, x, y, w, h };
    nodes.push(placed);
    byId.set(node.id, placed);
  };

  const portIn = (node: FlowNode, m: number, c: number): Port => ({
    id: node.id,
    m,
    c: c + NC / 2,
  });
  const portOut = (node: FlowNode, m: number, c: number): Port => ({
    id: node.id,
    m: m + NM,
    c: c + NC / 2,
  });

  const addEdge = (from: Port, to: Port): void => {
    const id = `${from.id}>${to.id}`;
    if (edgeIds.has(id)) return;
    edgeIds.add(id);
    const mid = to.m - GM / 2;
    const pts: Pt[] =
      from.c === to.c
        ? [
            [from.m, from.c],
            [to.m, to.c],
          ]
        : [
            [from.m, from.c],
            [mid, from.c],
            [mid, to.c],
            [to.m, to.c],
          ];
    const xy = pts.map(([m, c]) => toXY(m, c));
    const xs = xy.map((p) => p[0]);
    const ys = xy.map((p) => p[1]);
    edges.push({
      id,
      from: from.id,
      to: to.id,
      d: roundedPath(xy),
      x0: Math.min(...xs),
      y0: Math.min(...ys),
      x1: Math.max(...xs),
      y1: Math.max(...ys),
    });
  };

  const connect = (exits: readonly Port[], entries: readonly Port[]): void => {
    const pairs = exits.length * entries.length;
    if (pairs > 48) {
      const first = entries[0];
      if (first) for (const out of exits) addEdge(out, first);
      return;
    }
    for (const out of exits) for (const into of entries) addEdge(out, into);
  };

  interface Placed {
    entries: Port[];
    exits: Port[];
  }

  const placeLane = (cells: readonly FlowCell[], m0: number, c0: number, depth: number): Placed => {
    let m = m0;
    let first: Placed | null = null;
    let prevExits: Port[] = [];
    let lastExits: Port[] = [];
    for (const cell of cells) {
      const placed = placeCell(cell, m, c0, depth);
      if (first === null) first = placed;
      else connect(prevExits, placed.entries);
      prevExits = placed.exits;
      lastExits = placed.exits;
      m += measureCell(cell).main + GM;
    }
    return { entries: first?.entries ?? [], exits: lastExits };
  };

  const placeCell = (cell: FlowCell, m0: number, c0: number, depth: number): Placed => {
    let c = c0;
    const entries: Port[] = [];
    const exits: Port[] = [];
    for (const entry of cell) {
      const p = placeEntry(entry, m0, c, depth);
      entries.push(...p.entries);
      exits.push(...p.exits);
      c += measureEntry(entry).cross + GC;
    }
    return { entries, exits };
  };

  const placeEntry = (entry: FlowEntry, m0: number, c0: number, depth: number): Placed => {
    let m = m0;
    let prev: Port | null = null;
    let firstIn: Port | null = null;
    let lastNode: FlowNode | null = null;
    let lastM = m0;
    for (const node of entry.chain) {
      place(node, m, c0);
      const into = portIn(node, m, c0);
      if (prev) addEdge(prev, into);
      if (!firstIn) firstIn = into;
      prev = portOut(node, m, c0);
      lastNode = node;
      lastM = m;
      m += NM + GM;
    }
    let exits: Port[] = prev ? [prev] : [];
    if (entry.lane && entry.lane.length > 0 && lastNode) {
      const laneM = lastM + NM + GM;
      const laneC = c0 + NC + GC + PAD;
      const lane = placeLane(entry.lane, laneM, laneC, depth + 1);
      connect([portOut(lastNode, lastM, c0)], lane.entries);
      exits = lane.exits.length > 0 ? lane.exits : exits;
      const ext = measureLane(entry.lane);
      const [bx, by] = toXY(laneM - PAD, laneC - PAD);
      const bw = orientation === 'down' ? ext.cross + 2 * PAD : ext.main + 2 * PAD;
      const bh = orientation === 'down' ? ext.main + 2 * PAD : ext.cross + 2 * PAD;
      bands.push({
        id: `band:${lastNode.id}`,
        helperNodeId: lastNode.id,
        x: bx,
        y: by,
        w: bw,
        h: bh,
        depth: depth + 1,
      });
    }
    return { entries: firstIn ? [firstIn] : [], exits };
  };

  // ---- the whole picture: prompt, the spine, the end
  const spineC = 0;
  let m = 0;
  place(flow.prompt, m, spineC);
  const promptOut = portOut(flow.prompt, m, spineC);
  m += NM + GM;

  let exits: Port[] = [promptOut];
  if (flow.cells.length > 0) {
    const lane = placeLane(flow.cells, m, spineC, 0);
    connect(exits, lane.entries);
    exits = lane.exits;
    m += measureLane(flow.cells).main + GM;
  }
  place(flow.end, m, spineC);
  connect(exits, [portIn(flow.end, m, spineC)]);

  // ---- the size of it all
  const right = Math.max(
    ...nodes.map((n) => n.x + n.w),
    ...bands.map((b) => b.x + b.w),
    ...edges.map((e) => e.x1),
  );
  const bottom = Math.max(
    ...nodes.map((n) => n.y + n.h),
    ...bands.map((b) => b.y + b.h),
    ...edges.map((e) => e.y1),
  );
  return {
    orientation,
    metrics: M,
    nodes,
    byId,
    edges,
    bands,
    width: right + margin,
    height: bottom + margin,
  };
}
