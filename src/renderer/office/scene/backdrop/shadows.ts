import {
  CanvasTexture,
  CircleGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from 'three';

/** The most shadows at once (a few scenes of a few actors each) */
export const SHADOW_CAPACITY = 24;
const LIFT = 0.012;
export const SHADOW_MAX_HEIGHT = 0.8;

function gradientTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new CanvasTexture(canvas);
}

export class ActorShadows {
  readonly mesh: InstancedMesh;
  count = 0;
  private readonly material: MeshBasicMaterial;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly scale = new Vector3();
  private readonly quaternion = new Quaternion();
  private readonly up = new Vector3(0, 1, 0);

  constructor() {
    const geometry = new CircleGeometry(1, 20);
    geometry.rotateX(-Math.PI / 2);
    this.material = new MeshBasicMaterial({
      map: gradientTexture(),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      color: new Color('#8A6C55'),
      opacity: 0.3,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new InstancedMesh(geometry, this.material, SHADOW_CAPACITY);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    this.mesh.userData.noAO = true;
  }

  setStyle(color: Color, opacity: number): void {
    this.material.color.copy(color);
    this.material.opacity = opacity;
  }

  begin(): void {
    this.count = 0;
  }

  // one shadow: under (x, laneY, z), `rx` across, `rz` along the heading `yaw` (radians), grown in
  // by `k` 0..1.
  add(x: number, laneY: number, z: number, rx: number, rz: number, yaw: number, k: number): void {
    if (this.count >= SHADOW_CAPACITY || k <= 0.01) return;
    this.position.set(x, laneY + LIFT, z);
    this.quaternion.setFromAxisAngle(this.up, yaw);
    this.scale.set(rx * k, 1, rz * k);
    this.matrix.compose(this.position, this.quaternion, this.scale);
    this.mesh.setMatrixAt(this.count++, this.matrix);
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.map?.dispose();
    this.material.dispose();
  }
}
