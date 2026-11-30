// Even paint (Crew House).

import { BufferAttribute, type BufferGeometry } from 'three';

export function evenPaint(geometry: BufferGeometry): BufferGeometry {
  const color = geometry.getAttribute('color');
  if (!color) return geometry;
  const out = geometry.clone();
  out.setAttribute(
    'color',
    new BufferAttribute(new Float32Array(color.count * color.itemSize).fill(1), color.itemSize),
  );
  return out;
}
