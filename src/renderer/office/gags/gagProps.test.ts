import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Box3, Group, Mesh, Vector3, type BufferGeometry } from 'three';
import { PEN, PenProp, ZzzFx, penSpinAngle } from './gagProps';

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => null }),
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
});

function finiteGeometry(root: Group): number {
  let meshes = 0;
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    const g = mesh.geometry as BufferGeometry;
    const pos = g.getAttribute('position');
    expect(pos.count).toBeGreaterThan(0);
    for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i])).toBe(true);
  });
  return meshes;
}

describe('PenProp', () => {
  it('builds finite geometry, about a pen long, and starts hidden', () => {
    const pen = new PenProp('#e8c547');
    expect(finiteGeometry(pen.group)).toBeGreaterThanOrEqual(4);
    expect(pen.group.visible).toBe(false);
    const size = new Box3().setFromObject(pen.group).getSize(new Vector3());
    expect(size.x).toBeGreaterThan(PEN.length * 0.9);
    expect(size.x).toBeLessThan(PEN.length + PEN.tip + 0.05);
    expect(size.y).toBeLessThan(0.1);
    pen.dispose();
  });

  it('hangs on a hand bone at a fixed world size whatever the rig scale, and leaves it again', () => {
    const rig = new Group();
    rig.scale.setScalar(0.8); // a rig drawn at 0.8
    const hand = new Group();
    rig.add(hand);
    rig.updateMatrixWorld(true);
    const pen = new PenProp();
    expect(pen.attach(hand)).toBe(true);
    expect(pen.attached).toBe(true);
    rig.updateMatrixWorld(true);
    const size = new Box3().setFromObject(pen.group).getSize(new Vector3());
    expect(size.x).toBeGreaterThan(PEN.length * 0.9);
    expect(size.x).toBeLessThan(PEN.length + PEN.tip + 0.05);
    pen.setShown(true);
    expect(pen.group.visible).toBe(true);
    pen.setShown(false);
    expect(pen.group.visible).toBe(false);
    pen.dispose();
    expect(hand.children.length).toBe(0);
  });

  it('nothing to hold it with: it does not attach and never shows', () => {
    const pen = new PenProp();
    expect(pen.attach(null)).toBe(false);
    pen.setShown(true);
    expect(pen.group.visible).toBe(false);
    pen.dispose();
  });

  it('the spin turns about two and a half times, slows at the end and never jumps backwards', () => {
    expect(penSpinAngle(0)).toBeCloseTo(0, 2);
    let last = penSpinAngle(0);
    let worstBack = 0;
    for (let t = 0; t <= 2.6; t += 1 / 60) {
      const a = penSpinAngle(t);
      worstBack = Math.max(worstBack, last - a);
      last = a;
    }
    expect(worstBack).toBeLessThan(0.05);
    expect(last).toBeGreaterThan(Math.PI * 2 * 2.4);
    expect(last).toBeLessThan(Math.PI * 2 * 2.6);
    // the last step is much smaller than the first fast ones
    const early = penSpinAngle(0.4) - penSpinAngle(0.3);
    const late = penSpinAngle(2.4) - penSpinAngle(2.3);
    expect(late).toBeLessThan(early);
  });
});

describe('ZzzFx', () => {
  it("shows three z's only while the sleeper sleeps, rising a little and fading, and cleans up", () => {
    const fx = new ZzzFx();
    expect(fx.group.children.length).toBe(3);
    expect(fx.visible).toBe(false);
    for (let i = 0; i < 90; i++) fx.update(1 / 30, true);
    expect(fx.visible).toBe(true);
    let tallest = 0;
    for (let i = 0; i < 200; i++) {
      fx.update(1 / 30, true);
      for (const s of fx.group.children) {
        expect(Number.isFinite(s.position.x + s.position.y + s.position.z)).toBe(true);
        tallest = Math.max(tallest, s.position.y);
        expect(s.scale.x).toBeLessThan(0.12);
      }
    }
    expect(tallest).toBeGreaterThan(0.1);
    expect(tallest).toBeLessThan(0.35);
    for (let i = 0; i < 120; i++) fx.update(1 / 30, false);
    expect(fx.visible).toBe(false);
    fx.dispose();
  });
});
