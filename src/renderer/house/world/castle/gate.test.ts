import { describe, expect, it } from 'vitest';
import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { loadBlueprints } from '@shared/home/blueprints';
import { rectsOverlap } from '@shared/home/geometry';
import { GATE_SECONDS, GateState } from './CastleSet';
import { GATE_FACE, castlePlan } from './castlePlan';
import {
  bridgeLength,
  chainRing,
  deckGeometry,
  pivotMatrix,
  railFold,
  railGeometry,
  railMatrix,
  surroundGeometry,
} from './gate';

const plan = castlePlan(loadBlueprints().castle)!;
const b = plan.bridge;
const f = b.surround;
const face = 9.5 - GATE_FACE; // the gate wall's stone face
const UP = Math.PI / 2;

const points = (g: BufferGeometry, m: Matrix4): Vector3[] => {
  const a = g.getAttribute('position');
  return Array.from({ length: a.count }, (_, i) =>
    new Vector3().fromBufferAttribute(a, i).applyMatrix4(m),
  );
};
const deck = deckGeometry(b);
const rail = railGeometry(b);
const bridgeAt = (angle: number): Vector3[] => {
  const pivot = pivotMatrix(b, angle);
  return [
    ...points(deck, pivot),
    ...([-1, 1] as const).flatMap((s) =>
      points(rail, pivot.clone().multiply(railMatrix(b, s, angle))),
    ),
  ];
};

describe('the drawbridge', () => {
  it('never goes through the gate wall or past its own width, at any angle', () => {
    for (let i = 0; i <= 90; i++) {
      const pts = bridgeAt((UP * i) / 90);
      expect(Math.max(...pts.map((p) => p.z)), `${i} degrees`).toBeLessThan(face - 0.005);
      expect(Math.min(...pts.map((p) => p.x)), `${i} degrees`).toBeGreaterThan(b.x0 - f.gap);
      expect(Math.max(...pts.map((p) => p.x)), `${i} degrees`).toBeLessThan(b.x1 + f.gap);
    }
  });

  it('up, it stands inside the surround: under the head, its underside no further out than the stone', () => {
    const pts = bridgeAt(UP);
    expect(Math.max(...pts.map((p) => p.y))).toBeLessThan(f.yHead);
    expect(f.yHead - Math.max(...points(deck, pivotMatrix(b, UP)).map((p) => p.y))).toBeLessThan(
      0.1,
    );
    expect(Math.min(...pts.map((p) => p.z))).toBeGreaterThan(f.zFront);
    expect(Math.min(...pts.map((p) => p.z)) - f.zFront).toBeLessThan(0.08);
    // it covers the arch
    expect(b.y + bridgeLength(b)).toBeGreaterThan(plan.portcullis.y1);
    expect(railFold(UP)).toBeCloseTo(UP, 6);
  });

  it('down, it is level with its hinge and its rails stand', () => {
    const pts = points(deck, pivotMatrix(b, 0));
    expect(Math.max(...pts.map((p) => p.y))).toBeLessThan(b.y + 0.03);
    expect(Math.max(...bridgeAt(0).map((p) => p.y))).toBeCloseTo(b.y + 0.9, 1);
    expect(railFold(0)).toBe(0);
  });

  it('the surround leaves the way in open and reaches the wall', () => {
    const pts = points(surroundGeometry(b), new Matrix4());
    const inTheWay = pts.filter(
      (p) => p.x > b.x0 + 0.01 && p.x < b.x1 - 0.01 && p.y > b.y + 0.01 && p.y < f.yHead - 0.01,
    );
    expect(inTheWay).toEqual([]);
    expect(f.zBack).toBeGreaterThan(face);
  });

  it('each chain runs from its ring on the deck to the roller in the head, longer the lower the bridge', () => {
    for (const [i, s] of ([-1, 1] as const).entries()) {
      const len = (a: number): number =>
        chainRing(b, s, a).distanceTo(new Vector3().copy(b.anchors[i]! as Vector3));
      expect(len(UP)).toBeLessThan(0.5);
      for (let k = 1; k <= 9; k++) expect(len((UP * k) / 9)).toBeLessThan(len((UP * (k - 1)) / 9));
    }
  });
});

describe('who is on the bridge', () => {
  it('a bridge that is down waits, open, until it is clear, then rises', () => {
    const g = new GateState();
    g.clear = false;
    g.toggle();
    expect(g.waiting).toBe(true);
    expect(g.moving).toBe(false);
    expect(g.solid).toBe(false); // whoever is on it can walk off
    expect(g.step(1)).toBe(false);
    expect(g.open).toBe(1);
    g.clear = true;
    expect(g.solid).toBe(true);
    expect(g.step(GATE_SECONDS)).toBe(true);
    expect(g.open).toBe(0);
  });

  it('shut, both banks and the arch are closed: nobody steps into the water or under the bridge as it comes down', () => {
    const whats = plan.gateSolids.map((s) => s.what);
    expect(whats).toEqual([
      'raised bridge (street bank)',
      'raised bridge (castle bank)',
      'portcullis',
    ]);
    const landing = plan.gateSolids[1]!;
    expect(landing.rect).toMatchObject({ minX: b.x0, maxX: b.x1, maxZ: b.zHinge });
    // (the winch outside stands clear of it, and of the jambs)
    const winch = plan.solids.filter((s) => s.what === 'winch');
    expect(winch).toHaveLength(2);
    for (const w of winch)
      for (const o of [...plan.gateSolids, ...plan.solids.filter((s) => s.what === 'gate jamb')])
        expect(rectsOverlap(w.rect, o.rect), o.what).toBe(false);
  });
});
