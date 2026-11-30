import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { earSide, phoneAnchor } from './phone';

describe('phoneAnchor', () => {
  const head = { x: 1, y: 1.6, z: 2 };

  it('sits on the character right side: -X when they face +Z', () => {
    const p = phoneAnchor(head, 0, 1, new Vector3());
    expect(p.x).toBeLessThan(head.x);
    expect(p.z).toBeGreaterThan(head.z);
    expect(p.y).toBeGreaterThan(head.y); // up at ear height, not at the neck
  });

  it('turns with the character: facing +X, their right is +Z', () => {
    const p = phoneAnchor(head, Math.PI / 2, 1, new Vector3());
    expect(p.z).toBeGreaterThan(head.z);
    expect(p.x).toBeGreaterThan(head.x); // the small forward push
  });

  it('keeps the same distance from the head at every heading, and scales with the character', () => {
    const near = phoneAnchor(head, 0.7, 1, new Vector3());
    const far = phoneAnchor(head, 2.9, 1, new Vector3());
    const d = (a: Vector3) => Math.hypot(a.x - head.x, a.z - head.z);
    expect(d(near)).toBeCloseTo(d(far));
    expect(d(phoneAnchor(head, 0.7, 2, new Vector3()))).toBeCloseTo(d(near) * 2);
  });
});

describe('earSide', () => {
  it('picks the ear that faces the isometric camera (toward +X +Z), so the head never hides the phone', () => {
    // facing +Z (yaw 0): their left is +X, nearer the camera
    expect(earSide(0)).toBe(-1);
    // facing +X: their right is +Z
    expect(earSide(Math.PI / 2)).toBe(1);
    // facing -X: their right is -Z, their left +Z
    expect(earSide(-Math.PI / 2)).toBe(-1);
  });

  it('puts the phone on the camera side of the head', () => {
    for (const yaw of [0, 0.9, 2.2, -1.4, 3]) {
      const p = phoneAnchor({ x: 0, y: 1.5, z: 0 }, yaw, 1, new Vector3(), earSide(yaw));
      expect(p.x + p.z).toBeGreaterThan(0);
    }
  });
});
