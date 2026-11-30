// What the room shows while a piece is in the user's hand

import {
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Material,
} from 'three';
import type { WallBox } from '../decorSlots';
import type { PlaceWorld } from '../freePlace';

const OK_COLOR = '#58BC84';
const NO_COLOR = '#E0584B';
// Pixels of the floor texture per metre of floor.
const PX = 24;
const GRID_Y = 0.034;

export interface OutlineSpec {
  cx: number;
  cy: number;
  cz: number;
  ax: readonly [number, number, number];
  bx: readonly [number, number, number];
  ha: number;
  hb: number;
}

export class PlacementOverlay {
  readonly group = new Group();
  private floor: Mesh | null = null;
  private walls: Mesh | null = null;
  private wallKey = '';
  private readonly frame: Mesh;
  private readonly fill: Mesh;
  private readonly frameGeometry = new BufferGeometry();
  private readonly fillGeometry = new BufferGeometry();
  private readonly frameMaterial: MeshBasicMaterial;
  private readonly fillMaterial: MeshBasicMaterial;
  private world: PlaceWorld | null = null;
  private floorOn = false;
  private wallsOn = false;
  // Called when something drawn changed (a redraw, no new shadow map).
  onVisual: (() => void) | null = null;

  constructor() {
    this.group.name = 'PlacementOverlay';
    const line = (opacity: number, depthTest: boolean): MeshBasicMaterial =>
      new MeshBasicMaterial({
        color: OK_COLOR,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest,
        toneMapped: false,
        side: DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
    this.frameMaterial = line(0.95, false);
    this.fillMaterial = line(0.3, false);
    const pos = (n: number): Float32BufferAttribute => {
      const a = new Float32BufferAttribute(new Float32Array(n * 3), 3);
      a.setUsage(DynamicDrawUsage);
      return a;
    };
    this.frameGeometry.setAttribute('position', pos(8));
    this.frameGeometry.setIndex([0, 1, 4, 1, 5, 4, 1, 2, 5, 2, 6, 5, 2, 3, 6, 3, 7, 6, 3, 0, 7, 0, 4, 7]);
    this.fillGeometry.setAttribute('position', pos(4));
    this.fillGeometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.frame = new Mesh(this.frameGeometry, this.frameMaterial);
    this.fill = new Mesh(this.fillGeometry, this.fillMaterial);
    for (const m of [this.frame, this.fill]) {
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 8;
      m.userData.noAO = true;
      m.userData.keep = true;
      this.group.add(m);
    }
  }

  /** The room the guides are drawn for (null clears them) */
  setWorld(world: PlaceWorld | null): void {
    if (world === this.world) return;
    this.world = world;
    this.dropFloor();
    this.dropWalls();
    this.refresh();
  }

  setGuides(floor: boolean, walls: boolean, wallBoxes: readonly (WallBox & { wall: 'z0' | 'x0' })[] = []): void {
    this.floorOn = floor;
    this.wallsOn = walls;
    this.refresh(wallBoxes);
  }

  private refresh(extra: readonly (WallBox & { wall: 'z0' | 'x0' })[] = []): void {
    const world = this.world;
    if (this.floorOn && world && !this.floor) this.floor = this.buildFloor(world);
    if (this.floor) this.floor.visible = this.floorOn;
    if (this.wallsOn && world) {
      const key = extra.map((b) => `${b.wall}${b.from.toFixed(2)}${b.to.toFixed(2)}${b.y0.toFixed(2)}${b.y1.toFixed(2)}`).join(',');
      if (!this.walls || key !== this.wallKey) {
        this.dropWalls();
        this.walls = this.buildWalls(world, extra);
        this.wallKey = key;
      }
    }
    if (this.walls) this.walls.visible = this.wallsOn;
    this.onVisual?.();
  }

  setOutline(spec: OutlineSpec | null, ok: boolean): void {
    if (!spec) {
      if (this.frame.visible) {
        this.frame.visible = this.fill.visible = false;
        this.onVisual?.();
      }
      return;
    }
    const t = Math.min(0.06, spec.ha * 0.5, spec.hb * 0.5);
    const set = (g: BufferGeometry, ha: number, hb: number, at: number): void => {
      const a = g.getAttribute('position') as Float32BufferAttribute;
      const corners: [number, number][] = [
        [-ha, -hb],
        [ha, -hb],
        [ha, hb],
        [-ha, hb],
      ];
      corners.forEach(([u, v], i) => {
        a.setXYZ(
          at + i,
          spec.cx + spec.ax[0] * u + spec.bx[0] * v,
          spec.cy + spec.ax[1] * u + spec.bx[1] * v,
          spec.cz + spec.ax[2] * u + spec.bx[2] * v,
        );
      });
      a.needsUpdate = true;
    };
    set(this.frameGeometry, spec.ha, spec.hb, 0);
    set(this.frameGeometry, spec.ha - t, spec.hb - t, 4);
    set(this.fillGeometry, spec.ha - t, spec.hb - t, 0);
    this.frameGeometry.computeBoundingSphere();
    this.fillGeometry.computeBoundingSphere();
    const color = ok ? OK_COLOR : NO_COLOR;
    this.frameMaterial.color.set(color);
    this.fillMaterial.color.set(color);
    this.frame.visible = this.fill.visible = true;
    this.onVisual?.();
  }

  get active(): boolean {
    return this.frame.visible || this.floorOn || this.wallsOn;
  }

  private buildFloor(world: PlaceWorld): Mesh | null {
    // (no canvas: a test with no DOM, which draws no grid)
    if (typeof document === 'undefined') return null;
    const w = world.width;
    const d = world.depth;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(8, Math.round(w * PX));
    canvas.height = Math.max(8, Math.round(d * PX));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // the keep-clear zones, furniture and desks
    ctx.beginPath();
    for (const r of [...world.zones, ...world.blockers])
      ctx.rect(r.minX * PX, r.minZ * PX, (r.maxX - r.minX) * PX, (r.maxZ - r.minZ) * PX);
    ctx.fillStyle = 'rgba(200, 62, 52, 0.24)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(170, 40, 34, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (let x = 0; x <= w + 1e-6; x += 0.5) {
      const px = Math.min(canvas.width - 2, Math.round(x * PX));
      const whole = Number.isInteger(x);
      ctx.fillStyle = whole ? 'rgba(70, 44, 28, 0.34)' : 'rgba(70, 44, 28, 0.20)';
      ctx.fillRect(px, 0, 1, canvas.height);
      ctx.fillStyle = whole ? 'rgba(255, 246, 232, 0.40)' : 'rgba(255, 246, 232, 0.24)';
      ctx.fillRect(px + 1, 0, 1, canvas.height);
    }
    for (let z = 0; z <= d + 1e-6; z += 0.5) {
      const pz = Math.min(canvas.height - 2, Math.round(z * PX));
      const whole = Number.isInteger(z);
      ctx.fillStyle = whole ? 'rgba(70, 44, 28, 0.34)' : 'rgba(70, 44, 28, 0.20)';
      ctx.fillRect(0, pz, canvas.width, 1);
      ctx.fillStyle = whole ? 'rgba(255, 246, 232, 0.40)' : 'rgba(255, 246, 232, 0.24)';
      ctx.fillRect(0, pz + 1, canvas.width, 1);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    const mesh = new Mesh(
      new PlaneGeometry(w, d),
      new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false, opacity: 1 }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(w / 2, GRID_Y, d / 2);
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.userData.noAO = true;
    mesh.userData.keep = true;
    mesh.name = 'PlacementGrid';
    this.group.add(mesh);
    return mesh;
  }

  private buildWalls(world: PlaceWorld, extra: readonly (WallBox & { wall: 'z0' | 'x0' })[]): Mesh | null {
    const boxes: { wall: 'z0' | 'x0'; from: number; to: number; y0: number; y1: number }[] = [];
    for (const wall of ['z0', 'x0'] as const) {
      for (const b of world.wall[wall]) boxes.push({ wall, ...b });
    }
    boxes.push(...extra);
    if (boxes.length === 0) return null;
    const positions: number[] = [];
    const index: number[] = [];
    for (const b of boxes) {
      const y0 = Math.max(0.05, b.y0);
      const at = positions.length / 3;
      // (a hand's breadth in front of the wall, so it never fights the wall's own picture)
      if (b.wall === 'z0') {
        positions.push(b.from, y0, 0.045, b.to, y0, 0.045, b.to, b.y1, 0.045, b.from, b.y1, 0.045);
      } else {
        positions.push(0.045, y0, b.from, 0.045, y0, b.to, 0.045, b.y1, b.to, 0.045, b.y1, b.from);
      }
      index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setIndex(index);
    const mesh = new Mesh(
      g,
      new MeshBasicMaterial({
        color: NO_COLOR,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        toneMapped: false,
        side: DoubleSide,
      }),
    );
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.userData.noAO = true;
    mesh.userData.keep = true;
    mesh.name = 'PlacementWalls';
    this.group.add(mesh);
    return mesh;
  }

  private dropFloor(): void {
    if (!this.floor) return;
    this.group.remove(this.floor);
    this.floor.geometry.dispose();
    const m = this.floor.material as MeshBasicMaterial;
    m.map?.dispose();
    m.dispose();
    this.floor = null;
  }

  private dropWalls(): void {
    if (!this.walls) return;
    this.group.remove(this.walls);
    this.walls.geometry.dispose();
    (this.walls.material as Material).dispose();
    this.walls = null;
    this.wallKey = '';
  }

  dispose(): void {
    this.dropFloor();
    this.dropWalls();
    this.frameGeometry.dispose();
    this.fillGeometry.dispose();
    this.frameMaterial.dispose();
    this.fillMaterial.dispose();
    this.group.removeFromParent();
  }
}
