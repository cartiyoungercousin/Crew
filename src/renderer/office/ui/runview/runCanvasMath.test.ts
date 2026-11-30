import { describe, expect, it } from 'vitest';
import { EventScript } from '@shared/runFixture';
import { buildRunFlow } from '@shared/runGraph';
import { layoutRun } from '@shared/runLayout';
import { RunBuilder } from '@shared/runRecord';
import type { AgentEvent } from '@shared/events';
import {
  MAX_SCALE,
  MIN_SCALE,
  READABLE_SCALE,
  centerView,
  clampView,
  fitView,
  neighbor,
  panBy,
  revealView,
  visibleParts,
  worldRect,
  zoomAt,
  type View,
} from './runCanvasMath';

function layoutOf(steps: number, orientation: 'down' | 'right' = 'down') {
  const s = new EventScript().start('Canvas');
  for (let i = 0; i < steps; i++) {
    const kinds = [
      ['Read', 'read', `f${i}.ts`],
      ['Edit', 'edit', `g${i}.ts`],
      ['Bash', 'command', `echo ${i}`],
    ] as const;
    const [tool, kind, target] = kinds[i % 3]!;
    s.tool(tool, kind, target);
  }
  s.end();
  const first = s.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const b = new RunBuilder(first, { agentName: 'A', roomId: null, terminal: false });
  for (const e of s.events.slice(1)) b.push(e);
  return layoutRun(buildRunFlow(b.turn), orientation);
}

const viewport = { w: 900, h: 600 };

describe('fitView', () => {
  it('starts a long run at its beginning at full size, centred across', () => {
    const layout = layoutOf(60);
    const view = fitView(layout, viewport);
    expect(view.scale).toBe(1);
    expect(view.y).toBe(0);
    expect(view.x).toBe(Math.round((viewport.w - layout.width) / 2));
  });

  it('never starts below a readable size, even for a wide picture', () => {
    const wide = { width: 4000, height: 4000, orientation: 'down' as const };
    expect(fitView(wide, viewport).scale).toBe(READABLE_SCALE);
  });

  it('fits the whole picture when asked, centred (down to the smallest zoom)', () => {
    const layout = layoutOf(12);
    const view = fitView(layout, viewport, 'all');
    expect(view.scale).toBeLessThan(1);
    expect(layout.width * view.scale).toBeLessThanOrEqual(viewport.w + 1);
    expect(layout.height * view.scale).toBeLessThanOrEqual(viewport.h + 1);
  });

  it('centres a short run going along, vertically too, and copes with an empty window', () => {
    const layout = layoutOf(2, 'right');
    const view = fitView(layout, viewport);
    expect(view.y).toBe(Math.round((viewport.h - layout.height * view.scale) / 2));
    expect(fitView(layout, { w: 0, h: 0 })).toEqual({ scale: 1, x: 0, y: 0 });
  });
});

describe('zoom and pan', () => {
  const view: View = { scale: 1, x: 40, y: 20 };

  it('zooms around a point: the world point under the pointer stays under it', () => {
    const next = zoomAt(view, 1.5, 300, 200);
    const worldBefore = [(300 - view.x) / view.scale, (200 - view.y) / view.scale];
    const worldAfter = [(300 - next.x) / next.scale, (200 - next.y) / next.scale];
    expect(worldAfter[0]).toBeCloseTo(worldBefore[0]!, 6);
    expect(worldAfter[1]).toBeCloseTo(worldBefore[1]!, 6);
    expect(next.scale).toBe(1.5);
  });

  it('never zooms past the limits', () => {
    expect(zoomAt(view, 100, 0, 0).scale).toBe(MAX_SCALE);
    expect(zoomAt(view, 0.001, 0, 0).scale).toBe(MIN_SCALE);
  });

  it('pans by a distance', () => {
    expect(panBy(view, -10, 30)).toEqual({ scale: 1, x: 30, y: 50 });
  });

  it('cannot push the picture out of the window altogether', () => {
    const content = { w: 400, h: 3000 };
    const far = clampView({ scale: 1, x: 5000, y: -90_000 }, content, viewport);
    expect(far.x).toBe(viewport.w - 120);
    expect(far.y).toBe(120 - content.h);
    expect(clampView(view, content, viewport)).toEqual(view);
  });
});

describe('what is on screen', () => {
  it('turns the window into a rectangle of the picture, with a margin', () => {
    const r = worldRect({ scale: 0.5, x: 100, y: -50 }, viewport, 40);
    expect(r).toEqual({
      x: (-100 - 40) / 0.5,
      y: (50 - 40) / 0.5,
      w: (900 + 80) / 0.5,
      h: (600 + 80) / 0.5,
    });
  });

  it('draws only the nodes, edges and bands that touch it: a long run keeps a small set', () => {
    const layout = layoutOf(600);
    expect(layout.nodes.length).toBeGreaterThan(300);
    const parts = visibleParts(layout, worldRect({ scale: 1, x: 0, y: 0 }, viewport, 200));
    expect(parts.nodes.length).toBeGreaterThan(5);
    expect(parts.nodes.length).toBeLessThan(40);
    expect(parts.edges.length).toBeLessThan(40);
    const deep = visibleParts(layout, worldRect({ scale: 1, x: 0, y: -20_000 }, viewport, 200));
    expect(deep.nodes.length).toBeLessThan(40);
    expect(deep.nodes[0]!.y).toBeGreaterThan(15_000);
  });
});

describe('bringing a node into view', () => {
  const target = { x: 100, y: 1000, w: 250, h: 48 };

  it('does nothing when it is already shown', () => {
    const v: View = { scale: 1, x: 0, y: -900 };
    expect(revealView(v, viewport, target)).toBe(v);
  });

  it('moves the least needed, with some room around it', () => {
    const below = revealView({ scale: 1, x: 0, y: 0 }, viewport, target);
    expect(target.y * below.scale + below.y + target.h).toBe(viewport.h - 40);
    const above = revealView({ scale: 1, x: 0, y: -2000 }, viewport, target);
    expect(target.y + above.y).toBe(40);
    const right = revealView({ scale: 1, x: 0, y: -900 }, viewport, {
      x: 1500,
      y: 1000,
      w: 100,
      h: 48,
    });
    expect(right.x).toBe(viewport.w - 40 - 1600);
  });

  it('centres a node', () => {
    const v = centerView({ scale: 1, x: 0, y: 0 }, viewport, target);
    expect(target.x + target.w / 2 + v.x).toBe(viewport.w / 2);
    expect(target.y + target.h / 2 + v.y).toBe(viewport.h / 2);
  });
});

describe('neighbor: arrow keys between nodes', () => {
  const layout = layoutOf(6);
  const byId = (id: string) => layout.byId.get(id)!;

  it('goes down the spine and back up', () => {
    const first = byId('prompt');
    const next = neighbor(layout.nodes, first, 'down')!;
    expect(next.node.id).toBe('tool-1');
    expect(neighbor(layout.nodes, next, 'up')!.node.id).toBe('prompt');
    expect(neighbor(layout.nodes, first, 'up')).toBeNull();
    expect(neighbor(layout.nodes, byId('end'), 'down')).toBeNull();
  });

  it('goes along the main axis for a left-to-right picture', () => {
    const wide = layoutOf(4, 'right');
    const first = wide.byId.get('prompt')!;
    expect(neighbor(wide.nodes, first, 'right')!.node.id).toBe('tool-1');
    expect(neighbor(wide.nodes, first, 'down')).toBeNull();
  });

  it('prefers the node most in line, and finds a helper lane to the side', () => {
    const s = new EventScript().start('Lanes');
    s.tool('Read', 'read', 'a.ts');
    const h = s.helper('Helper work', 'h1');
    s.tool('Read', 'read', 'inside.ts', { parent: h });
    s.endHelper(h);
    s.tool('Edit', 'edit', 'b.ts');
    s.end();
    const first = s.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
    const b = new RunBuilder(first, { agentName: 'A', roomId: null, terminal: false });
    for (const e of s.events.slice(1)) b.push(e);
    const lanes = layoutOf(0);
    void lanes;
    const l = layoutRun(buildRunFlow(b.turn), 'down');
    const helper = l.byId.get('h1')!;
    const inside = neighbor(l.nodes, helper, 'right')!;
    expect(inside.node.title).toBe('Read inside.ts');
    expect(neighbor(l.nodes, inside, 'left')!.node.id).toBe('h1');
    expect(neighbor(l.nodes, helper, 'down')!.node.title).not.toBe('Read inside.ts');
  });
});
