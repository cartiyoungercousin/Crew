import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { Rect } from '@shared/home/geometry';
import type { BlockZones } from './placer';

export const COLOR_OK = '#3FAF6E';
export const COLOR_BAD = '#E5484D';
export const COLOR_SELECT = '#4F7DF3';
export const COLOR_HOVER = '#FFFFFF';
export const COLOR_PAINT = '#F2A93B';

const ABOVE = 0.04;
const ORDER = 1000;

function overlayMaterial<T extends Material>(m: T): T {
  m.transparent = true;
  m.depthTest = false;
  m.depthWrite = false;
  m.toneMapped = false;
  return m;
}

const PLANE = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

export class RectMarker {
  readonly group = new Group();
  private readonly fill = new Mesh(
    PLANE,
    overlayMaterial(new MeshBasicMaterial({ color: COLOR_OK, opacity: 0.25, side: DoubleSide })),
  );
  private readonly frameMaterial = overlayMaterial(
    new MeshBasicMaterial({ color: COLOR_OK, side: DoubleSide }),
  );
  private readonly frame: Mesh;
  private readonly frameGeometry = new BufferGeometry();
  thickness = 0.07;

  constructor() {
    this.frameGeometry.setAttribute(
      'position',
      new Float32BufferAttribute(new Array(8 * 3 * 3).fill(0), 3),
    );
    this.frameGeometry.setIndex([
      0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
    ]);
    this.frame = new Mesh(this.frameGeometry, this.frameMaterial);
    this.frame.frustumCulled = false;
    this.fill.renderOrder = ORDER;
    this.frame.renderOrder = ORDER + 1;
    this.group.add(this.fill, this.frame);
    this.group.visible = false;
  }

  set(rect: Rect | null, y: number, color: string, fillOpacity = 0.25, edgeOpacity = 1): void {
    if (!rect) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.set(0, y + ABOVE, 0);
    this.fill.position.set((rect.minX + rect.maxX) / 2, 0, (rect.minZ + rect.maxZ) / 2);
    this.fill.scale.set(
      Math.max(0.01, rect.maxX - rect.minX),
      1,
      Math.max(0.01, rect.maxZ - rect.minZ),
    );
    (this.fill.material as MeshBasicMaterial).color.set(color);
    (this.fill.material as MeshBasicMaterial).opacity = fillOpacity;
    this.frameMaterial.color.set(color);
    this.frameMaterial.opacity = edgeOpacity;
    const t = Math.min(this.thickness, (rect.maxX - rect.minX) / 3, (rect.maxZ - rect.minZ) / 3);
    const o = [
      [rect.minX, rect.minZ],
      [rect.maxX, rect.minZ],
      [rect.maxX, rect.maxZ],
      [rect.minX, rect.maxZ],
    ] as const;
    const inner = [
      [rect.minX + t, rect.minZ + t],
      [rect.maxX - t, rect.minZ + t],
      [rect.maxX - t, rect.maxZ - t],
      [rect.minX + t, rect.maxZ - t],
    ] as const;
    const pos = this.frameGeometry.getAttribute('position') as Float32BufferAttribute;
    [...o, ...inner].forEach(([x, z], i) => pos.setXYZ(i, x, 0.001, z));
    pos.needsUpdate = true;
    this.frameGeometry.computeBoundingSphere();
  }

  setOpacity(fill: number, edge: number): void {
    (this.fill.material as MeshBasicMaterial).opacity = fill;
    this.frameMaterial.opacity = edge;
  }

  dispose(): void {
    this.frameGeometry.dispose();
    (this.fill.material as Material).dispose();
    this.frameMaterial.dispose();
  }
}

export class BuildOverlay {
  readonly group = new Group();
  private readonly gridMaterial = overlayMaterial(
    new LineBasicMaterial({ color: '#2B2A33', opacity: 0.16 }),
  );
  private grid: LineSegments | null = null;
  private readonly zones: RectMarker[] = [];
  private readonly hover = new RectMarker();
  private readonly select = new RectMarker();
  private readonly footprint = new RectMarker();
  private readonly pulses: RectMarker[] = [];
  private ghostRoot: Group | null = null;
  private ghostMaterials: Material[] = [];
  private y = 0;
  private clock = 0;
  private pulseActive = false;
  private readonly zoneRects: Rect[] = [];
  private readonly zoneKinds: boolean[] = [];
  private readonly fitMaterial = overlayMaterial(
    new MeshBasicMaterial({ color: COLOR_OK, opacity: 0.28, side: DoubleSide }),
  );
  private fitMesh: Mesh | null = null;

  constructor() {
    this.group.name = 'BuildOverlay';
    this.group.add(this.hover.group, this.select.group, this.footprint.group);
  }

  /** The floor being built: its y and the rooms whose grid to draw */
  setLevel(y: number, rooms: readonly Rect[]): void {
    this.y = y;
    this.grid?.geometry.dispose();
    this.grid?.removeFromParent();
    const pts: number[] = [];
    for (const r of rooms) {
      for (let x = Math.ceil(r.minX); x <= r.maxX + 1e-9; x++) pts.push(x, 0, r.minZ, x, 0, r.maxZ);
      for (let z = Math.ceil(r.minZ); z <= r.maxZ + 1e-9; z++) pts.push(r.minX, 0, z, r.maxX, 0, z);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.grid = new LineSegments(g, this.gridMaterial);
    this.grid.position.y = y + ABOVE;
    this.grid.renderOrder = ORDER - 1;
    this.group.add(this.grid);
  }

  // Door clearances and stair landings, shown while something is carried (null hides them).
  setZones(zones: BlockZones | null): void {
    this.zoneRects.length = 0;
    this.zoneKinds.length = 0;
    if (zones) {
      for (const r of zones.doors) {
        this.zoneRects.push(r);
        this.zoneKinds.push(false);
      }
      for (const r of zones.connectors) {
        this.zoneRects.push(r);
        this.zoneKinds.push(true);
      }
    }
    while (this.zones.length < this.zoneRects.length) {
      const m = new RectMarker();
      this.zones.push(m);
      this.group.add(m.group);
    }
    this.zones.forEach((m, i) => {
      const r = this.zoneRects[i];
      m.thickness = 0.035;
      m.set(r ?? null, this.y, COLOR_BAD, this.zoneKinds[i] ? 0.14 : 0.09, 0.45);
    });
  }

  /** The cursor cells where the carried item fits, filled faint green (null or empty hides them) */
  setFitCells(cells: readonly Rect[] | null): void {
    this.fitMesh?.geometry.dispose();
    this.fitMesh?.removeFromParent();
    this.fitMesh = null;
    if (!cells || cells.length === 0) return;
    const pos = new Float32Array(cells.length * 4 * 3);
    const index: number[] = [];
    const inset = 0;
    cells.forEach((c, i) => {
      const x0 = c.minX + inset;
      const x1 = c.maxX - inset;
      const z0 = c.minZ + inset;
      const z1 = c.maxZ - inset;
      pos.set([x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1], i * 12);
      const v = i * 4;
      index.push(v, v + 1, v + 2, v, v + 2, v + 3);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    const mesh = new Mesh(g, this.fitMaterial);
    mesh.position.y = this.y + ABOVE * 0.5;
    mesh.renderOrder = ORDER - 1;
    mesh.frustumCulled = false;
    this.fitMesh = mesh;
    this.group.add(mesh);
  }

  setHover(rect: Rect | null, color = COLOR_HOVER, fill = 0.1): void {
    this.hover.set(rect, this.y, color, fill, 0.9);
  }

  setSelect(rect: Rect | null): void {
    this.select.set(rect, this.y, COLOR_SELECT, 0.16, 1);
  }

  setPulse(rects: readonly Rect[]): void {
    while (this.pulses.length < rects.length) {
      const m = new RectMarker();
      this.pulses.push(m);
      this.group.add(m.group);
    }
    this.pulses.forEach((m, i) => m.set(rects[i] ?? null, this.y, COLOR_BAD, 0.3, 1));
    this.pulseActive = rects.length > 0;
  }

  setGhostModel(model: Object3D | null): void {
    if (this.ghostRoot) {
      this.ghostRoot.removeFromParent();
      for (const m of this.ghostMaterials) m.dispose();
      this.ghostMaterials = [];
      this.ghostRoot = null;
    }
    if (!model) {
      this.footprint.set(null, this.y, COLOR_OK);
      return;
    }
    const root = new Group();
    root.add(model);
    model.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const clone = (m: Material): Material => {
        const c = m.clone();
        c.transparent = true;
        c.opacity = Math.min(c.opacity, 0.9);
        c.depthWrite = false;
        this.ghostMaterials.push(c);
        return c;
      };
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(clone)
        : clone(mesh.material);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = ORDER - 2;
    });
    root.visible = false;
    this.ghostRoot = root;
    this.group.add(root);
  }

  moveGhost(x: number, y: number, z: number, yaw: number, cover: Rect | null, ok: boolean): void {
    const root = this.ghostRoot;
    if (root) {
      root.visible = true;
      root.position.set(x, y, z);
      root.rotation.y = yaw;
    }
    this.footprint.set(cover, this.y, ok ? COLOR_OK : COLOR_BAD, 0.34, 1);
  }

  hideGhost(): void {
    if (this.ghostRoot) this.ghostRoot.visible = false;
    this.footprint.set(null, this.y, COLOR_OK);
  }

  get hasGhost(): boolean {
    return this.ghostRoot !== null;
  }

  // Pulse the blockers; true while something animates (the scene keeps rendering).
  update(dt: number, reduced: boolean): boolean {
    if (!this.pulseActive) return false;
    this.clock += dt;
    const k = reduced ? 0.6 : 0.5 + 0.5 * Math.sin(this.clock * 6);
    for (const m of this.pulses) m.setOpacity(0.12 + 0.3 * k, 0.45 + 0.55 * k);
    return true;
  }

  dispose(): void {
    this.setGhostModel(null);
    this.setFitCells(null);
    this.fitMaterial.dispose();
    this.grid?.geometry.dispose();
    this.gridMaterial.dispose();
    for (const m of [...this.zones, ...this.pulses, this.hover, this.select, this.footprint])
      m.dispose();
    this.group.removeFromParent();
  }
}
