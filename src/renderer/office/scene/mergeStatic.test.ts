// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  PlaneGeometry,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  Object3D,
} from 'three';
import { mergeStatic, toFloat32Attributes } from './room';

function quantizedTriangle(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute(
    'position',
    new BufferAttribute(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3, true),
  );
  g.setAttribute(
    'normal',
    new BufferAttribute(new Int8Array([0, 0, 127, 0, 0, 127, 0, 0, 127]), 3, true),
  );
  return g;
}

describe('toFloat32Attributes', () => {
  it('turns quantized integer attributes into Float32 with the same values', () => {
    const g = quantizedTriangle();
    toFloat32Attributes(g);
    const position = g.getAttribute('position');
    expect(position.array).toBeInstanceOf(Float32Array);
    expect(position.getX(1)).toBeCloseTo(1, 4);
    expect(g.getAttribute('normal').array).toBeInstanceOf(Float32Array);
    expect(g.getAttribute('normal').getZ(0)).toBeCloseTo(1, 2);
  });
});

describe('mergeStatic', () => {
  it('merges a quantized mesh with a plain one without logging a three error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const material = new MeshBasicMaterial();
    const root = new Object3D();
    root.add(new Mesh(new PlaneGeometry(1, 1), material));
    root.add(new Mesh(quantizedTriangle(), material));
    mergeStatic(root);
    expect(error).not.toHaveBeenCalled();
    expect(root.children).toHaveLength(1);
    expect(root.children[0]!.name).toBe('merged');
    error.mockRestore();
  });
});
