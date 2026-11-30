import { describe, expect, it } from 'vitest';
import { fixed, flattenSteps, newStep, normalizeSteps, type Step } from './workflow';
import {
  CARD_H,
  CARD_W,
  DEFAULT_ROW_WIDTH,
  GAP_X,
  fitTransform,
  layoutBoard,
  nearestSlot,
  nodeAt,
  nodeOf,
  stringPath,
  type BoardLayout,
  type BoardNode,
} from './workflowBoardLayout';
import { locate } from './workflowEditorModel';
import { WORKFLOW_TEMPLATES, installTemplate } from './workflowGallery';

const agent = (name: string): Step => ({
  id: '',
  name,
  kind: 'agent',
  agent: fixed('a1'),
  instruction: '',
});
const check = (name: string): Step => ({ ...(newStep('check') as Step), id: '', name });
const gate = (name: string): Step => ({ ...(newStep('gate') as Step), id: '', name });
const loop = (name: string, body: Step[], max = 3): Step => ({
  ...(newStep('loop') as Extract<Step, { kind: 'loop' }>),
  id: '',
  name,
  max,
  body,
});
const cond = (name: string, then: Step[], otherwise: Step[]): Step => ({
  ...(newStep('condition') as Extract<Step, { kind: 'condition' }>),
  id: '',
  name,
  then,
  else: otherwise,
});
const fan = (name: string): Step => ({
  ...(newStep('fanout') as Extract<Step, { kind: 'fanout' }>),
  id: '',
  name,
  lanes: [fixed('a1'), fixed('a2'), fixed('a3')],
});

const norm = (steps: Step[]): Step[] => normalizeSteps(steps);

const overlaps = (a: BoardNode, b: BoardNode): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function assertNoOverlap(layout: BoardLayout): void {
  const cards = layout.nodes.filter((n) => n.kind !== 'loop' && n.kind !== 'join');
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      expect(overlaps(cards[i]!, cards[j]!), `${cards[i]!.id} and ${cards[j]!.id} overlap`).toBe(
        false,
      );
    }
  }
}

describe('board layout from the structured graph', () => {
  it('puts the trigger first and each step to its right on one line, joined by strings', () => {
    const steps = norm([agent('plan'), check('test'), gate('review')]);
    const layout = layoutBoard(steps);
    expect(layout.nodes.map((n) => n.kind)).toEqual(['trigger', 'agent', 'check', 'gate']);
    const xs = layout.nodes.map((n) => n.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(new Set(layout.nodes.map((n) => n.y)).size).toBe(1);
    expect(layout.edges.map((e) => e.kind)).toEqual(['next', 'next', 'next']);
    expect(layout.edges.map((e) => `${e.fromId}>${e.toId}`)).toEqual([
      `trigger>${steps[0]!.id}`,
      `${steps[0]!.id}>${steps[1]!.id}`,
      `${steps[1]!.id}>${steps[2]!.id}`,
    ]);
    expect(layout.rows).toBe(1);
    expect(layout.nodes[1]!.x - (layout.nodes[0]!.x + CARD_W)).toBe(GAP_X);
    assertNoOverlap(layout);
  });

  it('is a pure function: the same steps give the same layout, and a step keeps its flat position', () => {
    const steps = norm([
      agent('a'),
      cond('c', [agent('b')], [check('d')]),
      loop('l', [agent('e'), check('f')]),
    ]);
    expect(layoutBoard(steps)).toEqual(layoutBoard(structuredClone(steps)));
    const layout = layoutBoard(steps);
    for (const f of flattenSteps(steps)) {
      expect(nodeOf(layout, f.step.id)?.position, f.step.name).toBe(f.position);
    }
  });

  it('a Condition is a diamond with the then row above, the else row below and both coming back to a pin', () => {
    const steps = norm([
      check('test'),
      cond('branch', [agent('fix')], [gate('ok')]),
      agent('after'),
    ]);
    const layout = layoutBoard(steps);
    const diamond = layout.nodes.find((n) => n.kind === 'condition')!;
    const thenCard = nodeOf(
      layout,
      (steps[1] as Extract<Step, { kind: 'condition' }>).then[0]!.id,
    )!;
    const elseCard = nodeOf(
      layout,
      (steps[1] as Extract<Step, { kind: 'condition' }>).else[0]!.id,
    )!;
    const join = layout.nodes.find((n) => n.kind === 'join')!;
    expect(thenCard.y + thenCard.h).toBeLessThan(elseCard.y);
    expect(diamond.y + diamond.h / 2).toBeGreaterThan(thenCard.y + thenCard.h / 2);
    expect(diamond.y + diamond.h / 2).toBeLessThan(elseCard.y + elseCard.h / 2);
    expect(thenCard.x).toBeGreaterThan(diamond.x + diamond.w);
    expect(join.x).toBeGreaterThan(thenCard.x + thenCard.w);
    const kinds = layout.edges.map((e) => e.kind);
    expect(kinds.filter((k) => k === 'yes')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'no')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'join')).toHaveLength(2);
    expect(layout.edges.find((e) => e.kind === 'yes')).toMatchObject({
      fromId: diamond.id,
      toId: thenCard.id,
      label: 'if it holds',
    });
    expect(layout.edges.find((e) => e.kind === 'no')).toMatchObject({
      fromId: diamond.id,
      toId: elseCard.id,
    });
    // The line carries on from the pin to the next step.
    expect(
      layout.edges.some(
        (e) => e.kind === 'next' && e.fromId === join.id && e.toId === steps[2]!.id,
      ),
    ).toBe(true);
    assertNoOverlap(layout);
  });

  it('an empty branch is a dashed slot that is also a drop target', () => {
    const steps = norm([check('test'), cond('branch', [], [])]);
    const layout = layoutBoard(steps);
    const slots = layout.nodes.filter((n) => n.kind === 'slot');
    expect(slots).toHaveLength(2);
    expect(slots.map((s) => s.branch).sort()).toEqual(['else', 'then']);
    const cid = steps[1]!.id;
    expect(slots.every((s) => s.parentId === cid)).toBe(true);
    const drops = layout.slots.filter((s) => s.address.parentId === cid);
    expect(drops.map((d) => d.address.branch).sort()).toEqual(['else', 'then']);
    assertNoOverlap(layout);
  });

  it('a Loop is a frame around its body, with a string that curls back and the max for its tag', () => {
    const steps = norm([loop('fix_loop', [agent('fix'), check('recheck')], 4), gate('review')]);
    const layout = layoutBoard(steps);
    const frame = layout.nodes.find((n) => n.kind === 'loop')!;
    expect(frame.max).toBe(4);
    const body = (steps[0] as Extract<Step, { kind: 'loop' }>).body.map((s) =>
      nodeOf(layout, s.id)!,
    );
    for (const card of body) {
      expect(card.x).toBeGreaterThanOrEqual(frame.x);
      expect(card.x + card.w).toBeLessThanOrEqual(frame.x + frame.w);
      expect(card.y).toBeGreaterThanOrEqual(frame.y);
      expect(card.y + card.h).toBeLessThanOrEqual(frame.y + frame.h);
    }
    const back = layout.edges.find((e) => e.kind === 'loop')!;
    expect(back).toMatchObject({ fromId: body[1]!.id, toId: body[0]!.id, owner: frame.id });
    // the curl dips below the cards.
    expect(back.mid.y).toBeGreaterThan(body[0]!.y + body[0]!.h);
    // The next step starts to the right of the frame.
    const review = nodeOf(layout, steps[1]!.id)!;
    expect(review.x).toBeGreaterThanOrEqual(frame.x + frame.w);
    assertNoOverlap(layout);
  });

  it('a one-card loop still curls (a short loop under the card)', () => {
    const steps = norm([loop('l', [check('c')])]);
    const layout = layoutBoard(steps);
    const back = layout.edges.find((e) => e.kind === 'loop')!;
    expect(back.from.x).toBe(back.to.x);
    expect(back.d).toContain('C');
    expect(back.mid.y).toBeGreaterThan(back.from.y);
  });

  it('a Fan-out is one card with a stack of photocopies', () => {
    const steps = norm([fan('bake'), gate('pick')]);
    const layout = layoutBoard(steps);
    expect(nodeOf(layout, steps[0]!.id)).toMatchObject({ kind: 'fanout', stack: 3 });
    expect(layout.nodes.filter((n) => n.kind === 'fanout')).toHaveLength(1);
  });

  it('an empty workflow is the trigger and one dashed slot', () => {
    const layout = layoutBoard([]);
    expect(layout.nodes.map((n) => n.kind)).toEqual(['trigger', 'slot']);
    expect(layout.slots).toHaveLength(1);
    expect(layout.slots[0]!.address).toEqual({ parentId: null, branch: null, index: 0 });
    expect(layoutBoard([], { withTrigger: false }).nodes.map((n) => n.kind)).toEqual(['slot']);
  });

  it('wraps a long top-level line into rows, with a swinging string between the rows', () => {
    const steps = norm(Array.from({ length: 12 }, (_, i) => agent(`s${i}`)));
    const wide = layoutBoard(steps, { maxRowWidth: 100_000 });
    expect(wide.rows).toBe(1);
    const layout = layoutBoard(steps, { maxRowWidth: 1000 });
    expect(layout.rows).toBeGreaterThan(1);
    expect(layout.edges.filter((e) => e.kind === 'wrap').length).toBe(layout.rows - 1);
    // The string back to the start of the next row runs in the empty gap between the rows, not
    // across the cards.
    for (const wrap of layout.edges.filter((e) => e.kind === 'wrap')) {
      const above = layout.nodes.filter((n) => n.y + n.h <= wrap.gapY!);
      const below = layout.nodes.filter((n) => n.y >= wrap.gapY!);
      expect(above.length + below.length, wrap.id).toBe(layout.nodes.length);
      expect(wrap.d).toContain(` L `);
      expect(wrap.from.y).toBeLessThan(wrap.gapY!);
      expect(wrap.to.y).toBeGreaterThan(wrap.gapY!);
    }
    const rowRight = Math.max(...layout.nodes.map((n) => n.x + n.w));
    expect(rowRight).toBeLessThanOrEqual(1000);
    assertNoOverlap(layout);
    // The default width fits a short pipeline on one row
    expect(layoutBoard(norm([agent('a'), agent('b'), agent('c')])).rows).toBe(1);
    expect(DEFAULT_ROW_WIDTH).toBeGreaterThan(CARD_W * 4);
  });

  it('every step card knows where it sits, the same address the outline and the editor use', () => {
    const steps = norm([
      agent('a'),
      cond('c', [agent('b'), check('c1')], [gate('d')]),
      loop('l', [agent('e'), cond('inner', [check('f')], [])]),
    ]);
    const layout = layoutBoard(steps);
    for (const f of flattenSteps(steps)) {
      const node = nodeOf(layout, f.step.id)!;
      expect(node.address, f.step.name).toEqual(locate(steps, f.step.id)!.address);
    }
    assertNoOverlap(layout);
  });

  it('lays out every gallery template without overlaps and with a node per step', () => {
    for (const template of WORKFLOW_TEMPLATES) {
      const assignments = Object.fromEntries(template.roles.map((r) => [r.id, ['a1']]));
      const installed = installTemplate(template, assignments);
      if (!installed.ok) throw new Error(installed.error);
      const layout = layoutBoard(installed.input.steps);
      const flat = flattenSteps(installed.input.steps);
      for (const f of flat)
        expect(nodeOf(layout, f.step.id), `${template.name}: ${f.step.name}`).toBeDefined();
      assertNoOverlap(layout);
      expect(layout.bounds.w).toBeGreaterThan(0);
      for (const n of layout.nodes) {
        expect(n.x).toBeGreaterThanOrEqual(layout.bounds.x);
        expect(n.y).toBeGreaterThanOrEqual(layout.bounds.y);
        expect(n.x + n.w).toBeLessThanOrEqual(layout.bounds.x + layout.bounds.w);
        expect(n.y + n.h).toBeLessThanOrEqual(layout.bounds.y + layout.bounds.h);
      }
    }
  });
});

describe('drop slots, hit tests and fitting', () => {
  it('has a drop slot before, between and after the top-level steps, with the insert index', () => {
    const steps = norm([agent('a'), agent('b')]);
    const layout = layoutBoard(steps);
    const top = layout.slots.filter((s) => s.address.parentId === null);
    expect(top.map((s) => s.address.index).sort()).toEqual([0, 1, 2]);
    const between = top.find((s) => s.address.index === 1)!;
    const a = nodeOf(layout, steps[0]!.id)!;
    const b = nodeOf(layout, steps[1]!.id)!;
    expect(between.x).toBeGreaterThan(a.x + a.w - 1);
    expect(between.x).toBeLessThan(b.x + 1);
    expect(nearestSlot(layout, { x: between.x + 5, y: between.y })?.address.index).toBe(1);
    expect(nearestSlot(layout, { x: -5000, y: -5000 })).toBeNull();
  });

  it('has drop slots inside a condition branch and a loop body', () => {
    const steps = norm([cond('c', [agent('a')], []), loop('l', [check('x')])]);
    const layout = layoutBoard(steps);
    const cid = steps[0]!.id;
    const lid = steps[1]!.id;
    expect(
      layout.slots
        .filter((s) => s.address.parentId === cid && s.address.branch === 'then')
        .map((s) => s.address.index)
        .sort(),
    ).toEqual([0, 1]);
    expect(
      layout.slots.filter((s) => s.address.parentId === cid && s.address.branch === 'else'),
    ).toHaveLength(1);
    expect(
      layout.slots
        .filter((s) => s.address.parentId === lid && s.address.branch === 'body')
        .map((s) => s.address.index)
        .sort(),
    ).toEqual([0, 1]);
    expect(new Set(layout.slots.map((s) => s.id)).size).toBe(layout.slots.length);
  });

  it('the slots just outside a loop frame are not on top of the slots just inside it (live QA)', () => {
    // A loop whose body is one card
    for (const steps of [
      norm([loop('l', [check('x')])]),
      norm([agent('a'), loop('l', [check('x')]), agent('b')]),
      norm([cond('c', [loop('l', [check('x')])], [])]),
    ]) {
      const layout = layoutBoard(steps);
      const frame = layout.nodes.find((n) => n.kind === 'loop')!;
      const loopStep = flattenSteps(steps).find((f) => f.step.kind === 'loop')!.step;
      const inside = layout.slots.filter(
        (s) => s.address.parentId === loopStep.id && s.address.branch === 'body',
      );
      const outside = layout.slots.filter(
        (s) =>
          s.address.parentId === (frame.parentId ?? null) &&
          s.address.branch === frame.branch &&
          (s.address.index === frame.address!.index ||
            s.address.index === frame.address!.index + 1),
      );
      expect(inside).toHaveLength(2);
      expect(outside).toHaveLength(2);
      for (const a of inside)
        for (const b of outside) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(24);
      // the outer slots sit outside the frame, the inner ones inside it
      const leftOut = outside.find((s) => s.address.index === frame.address!.index)!;
      const rightOut = outside.find((s) => s.address.index === frame.address!.index + 1)!;
      expect(leftOut.x).toBeLessThan(frame.x);
      expect(rightOut.x).toBeGreaterThan(frame.x + frame.w);
    }
  });

  it('finds the card under a point, a card inside a loop before its frame', () => {
    const steps = norm([loop('l', [check('c')])]);
    const layout = layoutBoard(steps);
    const card = nodeOf(layout, (steps[0] as Extract<Step, { kind: 'loop' }>).body[0]!.id)!;
    const frame = nodeOf(layout, steps[0]!.id)!;
    expect(nodeAt(layout, { x: card.x + 5, y: card.y + 5 })?.id).toBe(card.id);
    expect(nodeAt(layout, { x: frame.x + 4, y: frame.y + 4 })?.id).toBe(frame.id);
    expect(nodeAt(layout, { x: -999, y: -999 })).toBeNull();
  });

  it('fits the board into a view without growing past 1 and keeps it centred', () => {
    const layout = layoutBoard(norm(Array.from({ length: 8 }, (_, i) => agent(`s${i}`))));
    const small = fitTransform(layout, { w: 800, h: 500 });
    expect(small.scale).toBeLessThan(1);
    expect(layout.bounds.w * small.scale).toBeLessThanOrEqual(800 + 0.001);
    const big = fitTransform(layout, { w: 8000, h: 5000 });
    expect(big.scale).toBe(1);
    const left = big.x + layout.bounds.x * big.scale;
    const right = 8000 - (left + layout.bounds.w * big.scale);
    expect(Math.abs(left - right)).toBeLessThan(0.001);
    expect(CARD_H).toBeLessThan(CARD_W);
  });

  it('draws a string with a droop and finds its middle', () => {
    const { d, mid } = stringPath({ x: 0, y: 0 }, { x: 100, y: 0 }, 'next');
    expect(d.startsWith('M 0 0 C')).toBe(true);
    expect(d.endsWith('100 0')).toBe(true);
    expect(mid.x).toBeCloseTo(50, 0);
    expect(mid.y).toBeGreaterThan(0);
    expect(stringPath({ x: 0, y: 0 }, { x: 100, y: 0 }, 'next')).toEqual(
      stringPath({ x: 0, y: 0 }, { x: 100, y: 0 }, 'next'),
    );
  });
});
