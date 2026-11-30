import { BoxGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HeadTopProbe, SCREEN_RIGHT, SCREEN_UP, type HeadTop } from './headTop';

const material = new MeshBasicMaterial();

function figure(): { root: Group; head: Vector3 } {
  const root = new Group();
  const body = new Mesh(new BoxGeometry(0.6, 1, 0.3), material);
  body.position.set(0, 0.5, 0);
  const head = new Mesh(new SphereGeometry(0.15, 24, 16), material);
  head.position.set(0, 1.2, 0);
  const hand = new Mesh(new SphereGeometry(0.06, 12, 8), material);
  hand.position.set(0.9, 1.9, 0);
  root.add(body, head, hand);
  root.updateMatrixWorld(true);
  return { root, head: new Vector3(0, 1.2, 0) };
}

const reading = (): HeadTop => ({ point: new Vector3(), width: 0 });

describe('HeadTopProbe', () => {
  it('finds the highest point on screen of the whole model when it is not told where the head is', () => {
    const { root } = figure();
    const out = reading();
    expect(new HeadTopProbe(root, 0.1).measure(out)).toBe(true);
    // the raised hand is the highest thing
    expect(out.point.dot(SCREEN_UP)).toBeGreaterThan(
      new Vector3(0.9, 1.96, 0).dot(SCREEN_UP) - 0.08,
    );
  });

  it('looks only near the head when told where it is: a raised hand or a curled tail is not the head', () => {
    const { root, head } = figure();
    const out = reading();
    expect(new HeadTopProbe(root, 0.1).measure(out, { center: head, radius: 0.4 })).toBe(true);
    const top = head.dot(SCREEN_UP) + 0.15; // the head's own top, along the screen's up
    expect(out.point.dot(SCREEN_UP)).toBeGreaterThan(top - 0.03);
    expect(out.point.dot(SCREEN_UP)).toBeLessThan(top + 0.01);
    // and it is the middle of the head, not off at the hand
    const across = out.point.dot(SCREEN_RIGHT) - head.dot(SCREEN_RIGHT);
    expect(Math.abs(across)).toBeLessThan(0.05);
    // the head is about as wide as the sphere (a band across its top, so a little less than the
    // whole width)
    expect(out.width).toBeGreaterThan(0.1);
    expect(out.width).toBeLessThan(0.32);
  });

  it('falls back to the whole model when nothing is near the point it was given', () => {
    const { root } = figure();
    const out = reading();
    expect(
      new HeadTopProbe(root, 0.1).measure(out, { center: new Vector3(40, 40, 40), radius: 0.2 }),
    ).toBe(true);
    expect(out.point.dot(SCREEN_UP)).toBeGreaterThan(1.2);
  });

  it('follows the model as it moves (it reads the world matrices, not the first pose)', () => {
    const { root, head } = figure();
    const probe = new HeadTopProbe(root, 0.1);
    const before = reading();
    probe.measure(before, { center: head, radius: 0.4 });
    root.position.set(0, 0.5, 0);
    root.updateMatrixWorld(true);
    const after = reading();
    probe.measure(after, { center: head.clone().add(new Vector3(0, 0.5, 0)), radius: 0.4 });
    expect(after.point.y - before.point.y).toBeCloseTo(0.5, 1);
  });

  it('has nothing to measure for a rig without meshes', () => {
    expect(new HeadTopProbe(new Group(), 0.1).measure(reading())).toBe(false);
  });

  it('screen up is perpendicular to the way the camera looks and points upward', () => {
    expect(SCREEN_UP.y).toBeGreaterThan(0.5);
    expect(SCREEN_UP.length()).toBeCloseTo(1, 5);
    expect(SCREEN_RIGHT.length()).toBeCloseTo(1, 5);
    expect(SCREEN_UP.dot(SCREEN_RIGHT)).toBeCloseTo(0, 5);
  });
});
