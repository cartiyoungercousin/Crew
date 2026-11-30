import { Box3, Line3, Ray, Vector3, type BufferGeometry, type Mesh } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export const RADIUS = 0.25;
export const HEIGHT = 1.6;
export const STEP_HEIGHT = 0.15;
const DOWN = new Vector3(0, -1, 0);

export class CapsuleBody {
  readonly feet = new Vector3();
  private readonly segment = new Line3();
  private readonly box = new Box3();
  private readonly triPoint = new Vector3();
  private readonly capPoint = new Vector3();
  private readonly ray = new Ray();
  private readonly bvh: MeshBVH;

  constructor(geometry: BufferGeometry) {
    this.bvh = new MeshBVH(geometry);
  }

  // Move by `delta` (x/z only; y is decided by the ground). Returns the corrected feet position.
  move(delta: Vector3): Vector3 {
    const target = this.feet.clone().add(new Vector3(delta.x, 0, delta.z));
    // Capsule segment from the lifted bottom sphere centre to the top sphere centre.
    this.segment.start.set(target.x, target.y + STEP_HEIGHT + RADIUS, target.z);
    this.segment.end.set(target.x, target.y + HEIGHT - RADIUS, target.z);
    // Iterate a few times so corners (two walls) resolve
    for (let iter = 0; iter < 4; iter++) {
      let pushed = false;
      this.box.makeEmpty();
      this.box.expandByPoint(this.segment.start).expandByPoint(this.segment.end);
      this.box.min.addScalar(-RADIUS);
      this.box.max.addScalar(RADIUS);
      this.bvh.shapecast({
        intersectsBounds: (b) => b.intersectsBox(this.box),
        intersectsTriangle: (tri) => {
          const d = tri.closestPointToSegment(this.segment, this.triPoint, this.capPoint);
          if (d < RADIUS) {
            const depth = RADIUS - d;
            const dir = this.capPoint.clone().sub(this.triPoint);
            dir.y = 0;
            if (dir.lengthSq() < 1e-12) return false;
            dir.normalize().multiplyScalar(depth);
            this.segment.start.add(dir);
            this.segment.end.add(dir);
            pushed = true;
          }
          return false;
        },
      });
      if (!pushed) break;
    }
    const x = this.segment.start.x;
    const z = this.segment.start.z;
    // Ground: highest hit below (feet + STEP_HEIGHT).
    this.ray.origin.set(x, this.feet.y + STEP_HEIGHT + 0.01, z);
    this.ray.direction.copy(DOWN);
    const hit = this.bvh.raycastFirst(this.ray);
    const groundY = hit ? hit.point.y : 0;
    this.feet.set(x, groundY, z);
    return this.feet;
  }
}

export function staticGeometry(
  meshes: readonly Mesh[],
  merge: (g: BufferGeometry[]) => BufferGeometry,
): BufferGeometry {
  const parts = meshes.map((m) => {
    m.updateMatrixWorld(true);
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    // mergeGeometries needs identical attribute sets: keep position + index only.
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    return g;
  });
  return merge(parts);
}
