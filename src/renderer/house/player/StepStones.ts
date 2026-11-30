// The steps in front of the doors (Crew House C6)

import { BoxGeometry, Color, Group, Mesh, MeshToonMaterial, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonGradient } from '../../office/scene/style/toon';
import type { StepSpec } from './collisionPlan';

const STONE = '#DCCFBB';

export class StepStones {
  readonly group = new Group();
  private mesh: Mesh | null = null;
  private readonly material = new MeshToonMaterial({
    color: new Color(STONE),
    gradientMap: toonGradient(),
  });

  constructor(steps: readonly StepSpec[]) {
    this.group.name = 'StepStones';
    if (steps.length === 0) return;
    const parts: BufferGeometry[] = steps.map((s) => {
      const g = new BoxGeometry(s.hx * 2, s.y1 - s.y0, s.hz * 2);
      g.rotateY(s.yaw);
      g.translate(s.x, (s.y0 + s.y1) / 2, s.z);
      return g;
    });
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) return;
    this.mesh = new Mesh(merged, this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'Steps';
    this.group.add(this.mesh);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.mesh?.geometry.dispose();
    this.material.dispose();
  }
}
