import { describe, expect, it } from 'vitest';
import { EventScript } from './runFixture';
import { buildRunFlow, flowNodes, type RunFlow } from './runGraph';
import { METRICS, layoutRun, roundedPath, type Orientation, type RunLayout } from './runLayout';
import { RunBuilder, type RunTurn } from './runRecord';
import type { AgentEvent } from './events';

function record(script: EventScript): RunTurn {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, { agentName: 'Scout', roomId: null, terminal: false });
  for (const event of script.events.slice(1)) builder.push(event);
  return builder.turn;
}

function rich(): RunFlow {
  const s = new EventScript().start('Everything at once');
  s.tool('Read', 'read', 'README.md');
  const { toolUseId } = s.ask('Edit', 'edit', 'src/app.ts', 'allow_once');
  s.tool('Edit', 'edit', 'src/app.ts', { id: toolUseId });
  const a = s.begin('Grep', 'read', 'TODO');
  const b = s.begin('Read', 'read', 'b.ts');
  s.wait(120).finish(a);
  s.wait(120).finish(b);
  const outer = s.helper('Research', 'outer');
  s.tool('Read', 'read', 'docs/a.md', { parent: outer });
  s.begin('Agent', 'subagent', 'Dig deeper', outer, 'inner');
  s.push('subagent_start', { subagentId: 'inner', description: 'Dig deeper' });
  s.tool('WebFetch', 'web', 'https://example.com/x', { parent: 'inner' });
  s.tool('Read', 'read', 'docs/b.md', { parent: 'inner' });
  s.endHelper('inner');
  s.tool('Read', 'read', 'docs/c.md', { parent: outer });
  s.endHelper(outer);
  // a second helper running at the same time as the first would, side by side
  const h2 = s.helper('Check licences', 'h2');
  const h3 = s.helper('Check tests', 'h3');
  s.tool('Read', 'read', 'LICENSE', { parent: h2 });
  s.tool('Bash', 'command', 'npm test', { parent: h3 });
  s.endHelper(h2);
  s.endHelper(h3);
  s.tool('Bash', 'command', 'npm test', { ok: false, error: 'Exit code 1' });
  s.say('Done, mostly.');
  s.end();
  return buildRunFlow(record(s));
}

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('roundedPath', () => {
  it('draws a straight line as is and rounds a corner with a curve', () => {
    expect(
      roundedPath([
        [0, 0],
        [0, 20],
      ]),
    ).toBe('M 0 0 L 0 20');
    const bent = roundedPath(
      [
        [0, 0],
        [0, 20],
        [30, 20],
      ],
      6,
    );
    expect(bent).toContain('Q 0 20');
    expect(bent.startsWith('M 0 0')).toBe(true);
    expect(bent.endsWith('L 30 20')).toBe(true);
    expect(roundedPath([])).toBe('');
  });
});

describe.each<Orientation>(['down', 'right'])('layoutRun (%s)', (orientation) => {
  const flow = rich();
  const layout: RunLayout = layoutRun(flow, orientation);
  const M = METRICS[orientation];

  it('places every node of the flow exactly once, at the node size', () => {
    const expected = flowNodes(flow)
      .map((n) => n.id)
      .sort();
    expect(layout.nodes.map((p) => p.node.id).sort()).toEqual(expected);
    for (const p of layout.nodes) {
      expect(p.w).toBe(orientation === 'down' ? M.nodeCross : M.nodeMain);
      expect(p.h).toBe(orientation === 'down' ? M.nodeMain : M.nodeCross);
    }
  });

  it('never lets two nodes overlap', () => {
    for (let i = 0; i < layout.nodes.length; i++) {
      for (let j = i + 1; j < layout.nodes.length; j++) {
        expect(
          overlaps(layout.nodes[i]!, layout.nodes[j]!),
          `${layout.nodes[i]!.node.id} / ${layout.nodes[j]!.node.id}`,
        ).toBe(false);
      }
    }
  });

  it('keeps everything inside the picture, with the margin around it', () => {
    for (const p of layout.nodes) {
      expect(p.x).toBeGreaterThanOrEqual(M.margin);
      expect(p.y).toBeGreaterThanOrEqual(M.margin);
      expect(p.x + p.w).toBeLessThanOrEqual(layout.width - M.margin);
      expect(p.y + p.h).toBeLessThanOrEqual(layout.height - M.margin);
    }
    for (const b of layout.bands) {
      expect(b.x + b.w).toBeLessThanOrEqual(layout.width);
      expect(b.y + b.h).toBeLessThanOrEqual(layout.height);
    }
  });

  it('runs time along the main axis: the prompt first, the end last, each spine step after the one before', () => {
    const main = (id: string) => {
      const p = layout.byId.get(id)!;
      return orientation === 'down' ? p.y : p.x;
    };
    expect(main('prompt')).toBeLessThan(main('end'));
    const spine = flow.cells.flatMap((cell) => cell.map((e) => e.chain[0]!.id));
    for (let i = 1; i < spine.length; i++)
      expect(main(spine[i]!)).toBeGreaterThanOrEqual(main(spine[i - 1]!));
    for (const id of spine) expect(main(id)).toBeGreaterThan(main('prompt'));
    for (const id of spine) expect(main(id)).toBeLessThan(main('end'));
  });

  it('draws a background behind each helper lane that holds that lane and nothing of the spine', () => {
    expect(layout.bands.map((b) => b.helperNodeId).sort()).toEqual(['h2', 'h3', 'inner', 'outer']);
    const spineIds = new Set(
      flow.cells.flatMap((cell) => cell.flatMap((e) => e.chain.map((n) => n.id))),
    );
    for (const band of layout.bands) {
      const inside = layout.nodes.filter((p) => overlaps(p, band));
      expect(inside.length).toBeGreaterThan(0);
      for (const p of inside) {
        expect(p.node.depth).toBeGreaterThanOrEqual(band.depth);
        expect(spineIds.has(p.node.id) && p.node.depth === 0).toBe(false);
      }
    }
    expect(layout.bands.find((b) => b.helperNodeId === 'inner')!.depth).toBe(2);
    expect(layout.bands.find((b) => b.helperNodeId === 'outer')!.depth).toBe(1);
  });

  it('puts a helper lane beside and after its helper node, and the next spine step after the whole lane', () => {
    const helper = layout.byId.get('outer')!;
    const inLane = layout.byId.get(
      flow.steps.size ? [...flow.steps.values()].find((s) => s.label === 'Read a.md')!.id : '',
    )!;
    if (orientation === 'down') {
      expect(inLane.x).toBeGreaterThan(helper.x + helper.w);
      expect(inLane.y).toBeGreaterThan(helper.y);
    } else {
      expect(inLane.y).toBeGreaterThan(helper.y + helper.h);
      expect(inLane.x).toBeGreaterThan(helper.x);
    }
    const next = layout.byId.get('h2')!; // the cell after the first helper (a stack of two helpers)
    const band = layout.bands.find((b) => b.helperNodeId === 'outer')!;
    if (orientation === 'down') expect(next.y).toBeGreaterThanOrEqual(band.y + band.h);
    else expect(next.x).toBeGreaterThanOrEqual(band.x + band.w);
  });

  it('stacks calls made at once side by side across the main axis', () => {
    const g = [...flow.steps.values()].find((s) => s.label === 'Search TODO')!;
    const r = [...flow.steps.values()].find((s) => s.label === 'Read b.ts')!;
    const pg = layout.byId.get(g.id)!;
    const pr = layout.byId.get(r.id)!;
    if (orientation === 'down') expect(pg.y).toBe(pr.y);
    else expect(pg.x).toBe(pr.x);
    expect(overlaps(pg, pr)).toBe(false);
  });

  it('joins the steps with edges: every node but the prompt is reached', () => {
    const reached = new Set(layout.edges.map((e) => e.to));
    for (const p of layout.nodes) {
      if (p.node.id === 'prompt') continue;
      expect(reached.has(p.node.id), p.node.id).toBe(true);
    }
    const left = new Set(layout.edges.map((e) => e.from));
    for (const p of layout.nodes) {
      if (p.node.id === 'end') continue;
      expect(left.has(p.node.id), p.node.id).toBe(true);
    }
    for (const edge of layout.edges) {
      expect(edge.d.startsWith('M ')).toBe(true);
      expect(edge.x1).toBeGreaterThanOrEqual(edge.x0);
      expect(edge.y1).toBeGreaterThanOrEqual(edge.y0);
      expect(layout.byId.has(edge.from) && layout.byId.has(edge.to)).toBe(true);
    }
    expect(new Set(layout.edges.map((e) => e.id)).size).toBe(layout.edges.length);
  });

  it('draws the approval right before its tool', () => {
    const ask = layout.byId.get('ask:tool-2')!;
    const tool = layout.byId.get('tool-2')!;
    expect(layout.edges.some((e) => e.from === ask.node.id && e.to === tool.node.id)).toBe(true);
    if (orientation === 'down') expect(tool.y).toBeGreaterThan(ask.y);
    else expect(tool.x).toBeGreaterThan(ask.x);
  });
});

describe('layoutRun: sizes', () => {
  it('lays out an empty turn as a prompt joined to its end', () => {
    const flow = buildRunFlow(
      record(new EventScript().start('Just a question').say('An answer').end()),
    );
    const layout = layoutRun(flow);
    expect(layout.nodes).toHaveLength(3);
    expect(layout.bands).toEqual([]);
    expect(layout.width).toBeGreaterThan(0);
    const bare = layoutRun(buildRunFlow(record(new EventScript().start('Nothing happened').end())));
    expect(bare.nodes.map((n) => n.node.id)).toEqual(['prompt', 'end']);
    expect(bare.edges).toHaveLength(1);
  });

  it('lays out a turn of a thousand steps in well under a second, each in its own place', () => {
    const s = new EventScript().start('Huge');
    for (let i = 0; i < 1000; i++) {
      const kinds = [
        ['Read', 'read', `f${i}.ts`],
        ['Edit', 'edit', `g${i}.ts`],
        ['Bash', 'command', `echo ${i}`],
      ] as const;
      const [tool, kind, target] = kinds[i % 3]!;
      s.tool(tool, kind, target, { ms: 10 });
    }
    s.end();
    const flow = buildRunFlow(record(s));
    const t0 = performance.now();
    const layout = layoutRun(flow, 'down');
    const took = performance.now() - t0;
    expect(layout.nodes).toHaveLength(1002);
    expect(took).toBeLessThan(1000);
    const seen = new Set(layout.nodes.map((n) => `${n.x},${n.y}`));
    expect(seen.size).toBe(1002);
  });
});
