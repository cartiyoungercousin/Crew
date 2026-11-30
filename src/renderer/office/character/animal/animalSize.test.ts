// The shipped animals stand at the size their definition says, over the origin, on the floor

import { Box3, SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { SHIPPED_ANIMALS, loadAnimalRig } from './animalGaitCheck.testutil';
import { withNodeTransform, type AnimalExtras } from './AnimalRig';

// The skinned model's world box at the rest pose (the vertices as the skeleton poses them).
async function restBox(id: string): Promise<{ box: Box3; height: number }> {
  const rig = await loadAnimalRig(id);
  try {
    rig.root.updateMatrixWorld(true);
    const box = new Box3();
    const v = new Vector3();
    rig.root.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      mesh.skeleton.update();
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        mesh.getVertexPosition(i, v);
        box.expandByPoint(v.applyMatrix4(mesh.matrixWorld));
      }
    });
    return { box, height: rig.height };
  } finally {
    rig.dispose();
  }
}

describe('animal size and placement', () => {
  for (const id of SHIPPED_ANIMALS) {
    it(`${id} stands on the floor, centred over its origin`, async () => {
      const { box } = await restBox(id);
      const centre = box.getCenter(new Vector3());
      expect(Math.abs(centre.x)).toBeLessThan(0.03);
      expect(Math.abs(centre.z)).toBeLessThan(0.03);
      expect(Math.abs(box.min.y)).toBeLessThan(0.01);
    });
  }

  it('the pug and the dog stand as tall as their definitions say (the dog was 21 % over)', async () => {
    for (const id of ['pug', 'dog']) {
      const { box, height } = await restBox(id);
      const tall = box.getSize(new Vector3()).y;
      expect(tall / height).toBeGreaterThan(0.97);
      expect(tall / height).toBeLessThan(1.03);
    }
  });

  it('extras follow a node that carries a scale and an offset, and are left alone when it carries none', () => {
    const extras: AnimalExtras = {
      kind: 'quadruped',
      anchors: { nose: [0.28, 0.3, 0], back: [0, 0.25, 0], headTop: 0.35, bodyLength: 0.56 },
      clips: {},
      center: [0, 0, 0],
      faceYaw: 0,
    };
    expect(withNodeTransform(extras, 1, [0, 0, 0])).toBe(extras);
    const moved = withNodeTransform(extras, 2, [0.2, 0, -0.3]);
    expect(moved.center).toEqual([0.2, 0, -0.3]);
    expect(moved.anchors.headTop).toBeCloseTo(0.7);
    expect(moved.anchors.bodyLength).toBeCloseTo(1.12);
    expect(moved.anchors.nose).toEqual([0.56, 0.6, 0]);
  });
});
