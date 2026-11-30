// The ground (Crew House C5)

import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshToonMaterial,
  Path,
  Shape,
  ShapeGeometry,
  type Material,
} from 'three';
import type { Rect } from '@shared/home/geometry';
import type { Neighborhood } from '@shared/house/neighborhood';
import { toonGradient } from '../../office/scene/style/toon';
import { TERRAIN_Y } from './moduleIndex';
import { warmRamp } from './warmRamp';

interface Pt {
  x: number;
  z: number;
}

export function roadHoles(n: Neighborhood): Pt[][] {
  const half = n.street.width / 2;
  const c = n.turnaround.center;
  // a hair inside the outer curb (the curb covers the seam)
  const r = n.turnaround.roadRadius - 0.1;
  // where the band's edges (z = +-half) meet the circle, on the street side of the disc
  const x = c.x - Math.sqrt(r * r - half * half);
  const a = Math.asin(half / r);
  const poly: Pt[] = [
    { x: 0, z: -half },
    { x, z: -half },
  ];
  // around the disc the long way
  const start = Math.PI + a;
  const end = Math.PI - a + 2 * Math.PI;
  const steps = 72;
  for (let i = 0; i <= steps; i++) {
    const t = start + ((end - start) * i) / steps;
    poly.push({ x: c.x + Math.cos(t) * r, z: c.z + Math.sin(t) * r });
  }
  poly.push({ x: 0, z: half });
  return [poly];
}

export const GRASS = '#A9D8A0';
export const SOIL = '#B98D63';
// The neighbourhood is a diorama plate floating in the sky (the backdrop shows around it when
// zoomed out).
export const WORLD = { minX: -26, maxX: 190, minZ: -68, maxZ: 68 };
export const PLATE_DEPTH = 7;

function toon(color: string): MeshToonMaterial {
  return warmRamp(new MeshToonMaterial({ color: new Color(color), gradientMap: toonGradient() }));
}

export class Terrain {
  readonly group = new Group();
  private ground: Mesh;
  private readonly groundMaterial = toon(GRASS);
  private readonly soilMaterial = toon(SOIL);
  private pitWalls: Mesh | null = null;
  private pitKey = '';
  private readonly owned: Material[] = [this.groundMaterial, this.soilMaterial];

  private readonly roadHoles: Pt[][];

  constructor(neighborhood: Neighborhood) {
    this.group.name = 'Terrain';
    this.roadHoles = roadHoles(neighborhood);
    this.ground = this.makeGround(null);
    this.group.add(this.ground);
    this.group.add(this.makePlate());
  }

  // The lawn's material (HouseWorld patches it so it never shows inside the house's walls:
  // groundHoles.ts).
  get lawnMaterial(): Material {
    return this.groundMaterial;
  }

  // the diorama plate's soil walls show in the overview only
  setPlateVisible(visible: boolean): void {
    const plate = this.group.getObjectByName('Plate');
    if (plate) plate.visible = visible;
  }

  private flat(rect: Rect, hole: Rect | null, polygons: readonly Pt[][] = []): ShapeGeometry {
    const shape = new Shape();
    // The shape lives in (x, -z) so that rotating it flat lays it on the ground facing up
    shape.moveTo(rect.minX, -rect.minZ);
    shape.lineTo(rect.maxX, -rect.minZ);
    shape.lineTo(rect.maxX, -rect.maxZ);
    shape.lineTo(rect.minX, -rect.maxZ);
    shape.closePath();
    if (hole) {
      const path = new Path();
      path.moveTo(hole.minX, -hole.minZ);
      path.lineTo(hole.minX, -hole.maxZ);
      path.lineTo(hole.maxX, -hole.maxZ);
      path.lineTo(hole.maxX, -hole.minZ);
      path.closePath();
      shape.holes.push(path);
    }
    for (const poly of polygons) {
      const path = new Path();
      poly.forEach((p, i) => (i === 0 ? path.moveTo(p.x, -p.z) : path.lineTo(p.x, -p.z)));
      path.closePath();
      shape.holes.push(path);
    }
    const geometry = new ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  }

  private makePlate(): Mesh {
    const { minX, maxX, minZ, maxZ } = WORLD;
    const top = TERRAIN_Y;
    const bottom = TERRAIN_Y - PLATE_DEPTH;
    const p: number[] = [];
    const quad = (ax: number, az: number, bx: number, bz: number): void => {
      p.push(ax, top, az, bx, bottom, bz, ax, bottom, az, ax, top, az, bx, top, bz, bx, bottom, bz);
    };
    quad(minX, minZ, maxX, minZ);
    quad(maxX, minZ, maxX, maxZ);
    quad(maxX, maxZ, minX, maxZ);
    quad(minX, maxZ, minX, minZ);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(p, 3));
    geometry.computeVertexNormals();
    const mat = this.soilMaterial.clone();
    mat.side = 2;
    this.owned.push(mat);
    const mesh = new Mesh(geometry, mat);
    mesh.name = 'Plate';
    return mesh;
  }

  private makeGround(pit: Rect | null): Mesh {
    const mesh = new Mesh(this.flat(WORLD, pit, this.roadHoles), this.groundMaterial);
    mesh.position.y = TERRAIN_Y;
    mesh.receiveShadow = true;
    mesh.name = 'Ground';
    return mesh;
  }

  setPit(pit: Rect | null, floorY = -3.2): void {
    const key = pit ? `${pit.minX},${pit.minZ},${pit.maxX},${pit.maxZ},${floorY}` : '';
    if (key === this.pitKey) return;
    this.pitKey = key;
    this.group.remove(this.ground);
    this.ground.geometry.dispose();
    this.ground = this.makeGround(pit);
    this.group.add(this.ground);
    if (this.pitWalls) {
      this.group.remove(this.pitWalls);
      this.pitWalls.geometry.dispose();
      this.pitWalls = null;
    }
    if (!pit) return;
    const top = TERRAIN_Y;
    const p: number[] = [];
    const quad = (ax: number, az: number, bx: number, bz: number): void => {
      p.push(ax, top, az, ax, floorY, az, bx, floorY, bz, ax, top, az, bx, floorY, bz, bx, top, bz);
    };
    // Inward-facing soil walls (the camera looks into the pit).
    quad(pit.minX, pit.minZ, pit.maxX, pit.minZ);
    quad(pit.maxX, pit.minZ, pit.maxX, pit.maxZ);
    quad(pit.maxX, pit.maxZ, pit.minX, pit.maxZ);
    quad(pit.minX, pit.maxZ, pit.minX, pit.minZ);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(p, 3));
    geometry.computeVertexNormals();
    const mat = this.soilMaterial.clone();
    mat.side = 2;
    this.owned.push(mat);
    this.pitWalls = new Mesh(geometry, mat);
    this.pitWalls.receiveShadow = true;
    this.pitWalls.name = 'PitWalls';
    this.group.add(this.pitWalls);
  }

  dispose(): void {
    this.ground.geometry.dispose();
    this.pitWalls?.geometry.dispose();
    for (const m of this.owned) m.dispose();
    this.group.clear();
  }
}
