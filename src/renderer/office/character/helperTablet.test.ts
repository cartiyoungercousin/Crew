import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { VISUAL_STATES } from '@shared/agent';
import { HelperTablet, TABLET_SIZE, screenModeFor } from './helperTablet';

const pos = (v: Vector3) => [v.x, v.y, v.z].map((n) => Math.round(n * 1000) / 1000);

describe('screenModeFor', () => {
  it('has a screen for every visual state, and the working ones differ', () => {
    for (const visual of VISUAL_STATES) expect(screenModeFor(visual), visual).toBeTypeOf('string');
    const modes = new Set(
      ['editing', 'reading', 'thinking', 'running', 'web'].map((v) => screenModeFor(v as never)),
    );
    expect(modes.size).toBe(5);
    expect(screenModeFor('idle')).toBe('idle');
  });
});

describe('HelperTablet', () => {
  it('is out of sight until it is shown, eases in, and goes away again', () => {
    const tablet = new HelperTablet('#ff8800');
    expect(tablet.group.visible).toBe(false);
    expect(tablet.amount).toBe(0);
    for (let i = 0; i < 40; i++) tablet.step(1 / 30, true);
    expect(tablet.amount).toBe(1);
    expect(tablet.group.visible).toBe(true);
    expect(tablet.group.scale.x).toBeCloseTo(1);
    for (let i = 0; i < 60; i++) tablet.step(1 / 30, false);
    expect(tablet.amount).toBe(0);
    expect(tablet.group.visible).toBe(false);
    tablet.dispose();
  });

  it('puts the grips on the two sides of the slab, the left one on +X like every rig', () => {
    const tablet = new HelperTablet('#ff8800');
    const root = new Group();
    root.add(tablet.group);
    for (let i = 0; i < 40; i++) tablet.step(1 / 30, true);
    root.updateMatrixWorld(true);
    const left = tablet.gripWorld('left', new Vector3());
    const right = tablet.gripWorld('right', new Vector3());
    expect(left.x).toBeGreaterThan(0);
    expect(right.x).toBeLessThan(0);
    // across the slab's width (plus a little, the wrists sit outside it) and at the same height:
    // the tablet is level
    expect(left.x - right.x).toBeGreaterThan(TABLET_SIZE.w);
    expect(left.x - right.x).toBeLessThan(TABLET_SIZE.w * 1.4);
    expect(left.y).toBeCloseTo(right.y, 5);
    expect(left.z).toBeCloseTo(right.z, 5);
    tablet.dispose();
  });

  it('follows its group (the helper): moved and turned, the grips go with it', () => {
    const tablet = new HelperTablet('#3366ff');
    const holder = new Group();
    holder.add(tablet.group);
    for (let i = 0; i < 40; i++) tablet.step(1 / 30, true);
    holder.position.set(3, 0, 2);
    holder.rotation.y = Math.PI / 2;
    holder.updateMatrixWorld(true);
    const left = tablet.gripWorld('left', new Vector3());
    const right = tablet.gripWorld('right', new Vector3());
    expect(left.z).toBeLessThan(right.z);
    expect(pos(left)[0]).toBeCloseTo(pos(right)[0]!, 2);
    tablet.dispose();
  });

  it('draws every screen mode without a bad number, and a floor laptop sizes itself', () => {
    const tablet = new HelperTablet('#ff8800', { floor: true, scale: 0.6 });
    for (let i = 0; i < 40; i++) tablet.step(1 / 30, true);
    expect(tablet.group.scale.x).toBeCloseTo(0.6);
    for (const visual of VISUAL_STATES) {
      tablet.setVisual(visual);
      for (let i = 0; i < 30; i++) tablet.update(1 / 30);
    }
    tablet.group.traverse((o) => {
      expect(Number.isFinite(o.scale.x) && Number.isFinite(o.scale.y)).toBe(true);
    });
    tablet.dispose();
  });
});
