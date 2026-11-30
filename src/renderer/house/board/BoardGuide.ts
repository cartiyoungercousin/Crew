// "Go to" on the house board (Crew House)

import {
  CatmullRomCurve3,
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  TubeGeometry,
  Vector3,
} from 'three';

const COLOR = '#F08A5D';
const ORDER = 998;

export class BoardGuide {
  readonly group = new Group();
  private line: Mesh | null = null;
  private arrow: Mesh | null = null;
  private readonly material = new MeshBasicMaterial({
    color: COLOR,
    transparent: true,
    opacity: 0.72,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  constructor() {
    this.group.name = 'BoardGuide';
  }

  set(points: readonly { x: number; y: number; z: number }[] | null): void {
    this.line?.geometry.dispose();
    this.line?.removeFromParent();
    this.arrow?.geometry.dispose();
    this.arrow?.removeFromParent();
    this.line = null;
    this.arrow = null;
    if (!points || points.length < 2) return;
    const vs = points.map((p) => new Vector3(p.x, p.y, p.z));
    // thin out a path that has a point every cell
    const kept = vs.filter((_, i) => i === 0 || i === vs.length - 1 || i % 3 === 0);
    const curve = new CatmullRomCurve3(kept, false, 'catmullrom', 0.3);
    this.line = new Mesh(
      new TubeGeometry(curve, Math.max(8, kept.length * 4), 0.05, 6, false),
      this.material,
    );
    this.line.renderOrder = ORDER;
    const end = vs[vs.length - 1] as Vector3;
    const before = vs[Math.max(0, vs.length - 3)] as Vector3;
    this.arrow = new Mesh(new ConeGeometry(0.17, 0.4, 14), this.material);
    this.arrow.position.copy(end).setY(end.y + 0.08);
    // the cone points up by default: lay it along the last stretch of the path
    const dir = end.clone().sub(before).setY(0);
    if (dir.lengthSq() > 1e-6) {
      dir.normalize();
      this.arrow.rotation.z = -Math.PI / 2;
      this.arrow.rotation.y = Math.atan2(-dir.z, dir.x);
    }
    this.arrow.renderOrder = ORDER;
    this.group.add(this.line, this.arrow);
  }

  get active(): boolean {
    return this.line !== null;
  }

  dispose(): void {
    this.set(null);
    this.material.dispose();
    this.group.removeFromParent();
  }
}
