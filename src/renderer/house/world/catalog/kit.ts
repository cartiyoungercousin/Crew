import {
  BackSide,
  BoxGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  MeshToonMaterial,
  Shape,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALL_THICKNESS } from '@shared/home/geometry';
import { toonMaterial } from '../../../office/scene/style/toon';

// How far the room face of a wall stands from the wall line a wall item is placed on (m).
export const WALL_FACE = WALL_THICKNESS / 2 + 0.005;

export const PAL = {
  ink: '#2B2F3A',
  charcoal: '#3E4350',
  slate: '#5B6372',
  steel: '#9AA3AF',
  chrome: '#D5DCE3',
  white: '#FBF8F2',
  cream: '#F2E6D2',
  linen: '#E8DCC6',
  sand: '#D9C3A0',
  oak: '#C9955E',
  walnut: '#8A5A3B',
  darkWood: '#5C3B28',
  brass: '#D7A84A',
  copper: '#C77A4A',
  terracotta: '#C8714E',
  oxblood: '#8E3B3B',
  rose: '#E79BA8',
  blush: '#F3C2B8',
  coral: '#F08A6E',
  butter: '#F2CF6B',
  mustard: '#D9A33A',
  leaf: '#5E9F5A',
  moss: '#4F7F4A',
  mint: '#9ED6B8',
  sage: '#A9C3A0',
  emerald: '#2F7D5B',
  teal: '#3C8C8C',
  sky: '#8CC6EC',
  navy: '#2F4A72',
  denim: '#5876A8',
  lilac: '#BFA2DC',
  plum: '#6E4A7E',
  marble: '#EEEBE6',
  stone: '#B9B2A6',
  granite: '#8B857C',
  rubber: '#26282D',
  glass: '#BFE3F2',
  water: '#6FC2DE',
  red: '#D9534A',
  orange: '#F0954A',
  snow: '#FFFFFF',
  soil: '#6B4A33',
  pink: '#F49CC0',
} as const;

export interface GlowPaint {
  glow: string;
  kind: 'lamp' | 'screen';
}

const glows: { lamp: MeshBasicMaterial | null; screen: MeshBasicMaterial | null } = {
  lamp: null,
  screen: null,
};
export function glowMaterial(kind: 'lamp' | 'screen'): MeshBasicMaterial {
  let m = glows[kind];
  if (!m) {
    m = new MeshBasicMaterial({ color: new Color('#ffffff'), vertexColors: true });
    m.name = kind === 'screen' ? 'crewPiece screen' : 'crewPiece bulb';
    m.toneMapped = false;
    glows[kind] = m;
  }
  return m;
}

/** Paint a part as glass, a bulb or a screen that glows (see glowMaterial) */
export function glow(color: string, kind: 'lamp' | 'screen' = 'lamp'): GlowPaint {
  return { glow: color, kind };
}

// The inside of a shell (an egg chair, a tub, a dome shade) seen through its opening
export interface InsidePaint {
  inside: string;
}
type Paint = string | Material | InsidePaint | GlowPaint;

export function inside(color: string): InsidePaint {
  return { inside: color };
}

const painted: { front: MeshToonMaterial | null; back: MeshToonMaterial | null } = {
  front: null,
  back: null,
};
export function paintedMaterial(back = false): MeshToonMaterial {
  const key = back ? 'back' : 'front';
  let m = painted[key];
  if (!m) {
    m = toonMaterial('#ffffff', { unique: true });
    m.vertexColors = true;
    m.name = back ? 'crewPieceInside' : 'crewPiece';
    if (back) m.side = BackSide;
    painted[key] = m;
  }
  return m;
}

const _c = new Color();
// Paint a geometry one colour in its vertices (the shared painted material reads it).
function paintVertices(geo: BufferGeometry, hex: string): void {
  _c.set(hex);
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = _c.r;
    col[i * 3 + 1] = _c.g;
    col[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
}

function materialFor(geo: BufferGeometry, p: Paint): Material {
  if (typeof p === 'string') {
    paintVertices(geo, p);
    return paintedMaterial(false);
  }
  if ('inside' in p) {
    paintVertices(geo, p.inside);
    return paintedMaterial(true);
  }
  if ('glow' in p) {
    paintVertices(geo, p.glow);
    return glowMaterial(p.kind);
  }
  return p;
}

export function shade(hex: string, k: number): string {
  const c = new Color(hex);
  if (k < 1) c.multiplyScalar(k);
  else c.lerp(new Color('#ffffff'), Math.min(1, k - 1));
  return `#${c.getHexString()}`;
}

export interface Turn {
  rx?: number;
  ry?: number;
  rz?: number;
}

export class Piece {
  readonly group = new Group();
  private into = this.group;

  part(name: string, draw: () => void): void {
    const outer = this.into;
    let g = outer.children.find((c): c is Group => c.name === name) ?? null;
    if (!g) {
      g = new Group();
      g.name = name;
      outer.add(g);
    }
    this.into = g;
    draw();
    this.into = outer;
  }

  private add(geo: BufferGeometry, paint: Paint, x: number, y: number, z: number, t?: Turn): Mesh {
    const m = new Mesh(geo, materialFor(geo, paint));
    m.position.set(x, y, z);
    if (t) m.rotation.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0);
    m.castShadow = true;
    m.receiveShadow = true;
    this.into.add(m);
    return m;
  }

  box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    paint: Paint,
    r = 0,
    t?: Turn,
  ): Mesh {
    const rad = Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002);
    // a hairline bevel needs one step (a chamfer catches the light the same), a soft cushion two
    const geo =
      rad > 0.003
        ? new RoundedBoxGeometry(w, h, d, rad < 0.02 ? 1 : 2, rad)
        : new BoxGeometry(w, h, d);
    geo.translate(0, h / 2, 0);
    return this.add(geo, paint, x, y, z, t);
  }

  cyl(
    rTop: number,
    rBottom: number,
    h: number,
    x: number,
    y: number,
    z: number,
    paint: Paint,
    seg = 16,
    t?: Turn,
  ): Mesh {
    const geo = new CylinderGeometry(rTop, rBottom, h, seg);
    geo.translate(0, h / 2, 0);
    return this.add(geo, paint, x, y, z, t);
  }

  // A horizontal cylinder along x (a bar, an axle, a bolster) centred at (x, y, z).
  rod(r: number, len: number, x: number, y: number, z: number, paint: Paint, seg = 12): Mesh {
    const geo = new CylinderGeometry(r, r, len, seg);
    return this.add(geo, paint, x, y, z, { rz: Math.PI / 2 });
  }

  // A horizontal cylinder along z, centred at (x, y, z).
  rodZ(r: number, len: number, x: number, y: number, z: number, paint: Paint, seg = 12): Mesh {
    const geo = new CylinderGeometry(r, r, len, seg);
    return this.add(geo, paint, x, y, z, { rx: Math.PI / 2 });
  }

  /** A sphere (an ellipsoid with sx, sy, sz) centred at (x, y, z) */
  ball(
    r: number,
    x: number,
    y: number,
    z: number,
    paint: Paint,
    s: [number, number, number] = [1, 1, 1],
    seg = 14,
  ): Mesh {
    const m = this.add(
      new SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7))),
      paint,
      x,
      y,
      z,
    );
    m.scale.set(s[0], s[1], s[2]);
    return m;
  }

  cone(
    r: number,
    h: number,
    x: number,
    y: number,
    z: number,
    paint: Paint,
    seg = 12,
    t?: Turn,
  ): Mesh {
    const geo = new ConeGeometry(r, h, seg);
    geo.translate(0, h / 2, 0);
    return this.add(geo, paint, x, y, z, t);
  }

  ring(
    R: number,
    r: number,
    x: number,
    y: number,
    z: number,
    paint: Paint,
    t?: Turn,
    arc = Math.PI * 2,
  ): Mesh {
    return this.add(new TorusGeometry(R, r, 8, 28, arc), paint, x, y, z, t);
  }

  lathe(
    profile: [number, number][],
    x: number,
    y: number,
    z: number,
    paint: Paint,
    seg = 20,
  ): Mesh {
    const pts = profile.map(([r, h]) => new Vector2(Math.max(0.0005, r), h));
    return this.add(new LatheGeometry(pts, seg), paint, x, y, z);
  }

  tube(
    points: [number, number, number][],
    r: number,
    paint: Paint,
    closed = false,
    seg = 24,
  ): Mesh {
    const curve = new CatmullRomCurve3(
      points.map(([x, y, z]) => new Vector3(x, y, z)),
      closed,
      'catmullrom',
      0.2,
    );
    return this.add(new TubeGeometry(curve, seg, r, 8, closed), paint, 0, 0, 0);
  }

  /** A wheel lying on its side along x: tyre, rim and hub, centred at (x, y, z) */
  wheel(r: number, width: number, x: number, y: number, z: number, rim: string = PAL.chrome): void {
    const tyre = new CylinderGeometry(r, r, width, 22);
    this.add(tyre, PAL.rubber, x, y, z, { rz: Math.PI / 2 });
    this.add(new CylinderGeometry(r * 0.62, r * 0.62, width + 0.012, 18), rim, x, y, z, {
      rz: Math.PI / 2,
    });
    this.add(new CylinderGeometry(r * 0.2, r * 0.2, width + 0.024, 10), PAL.charcoal, x, y, z, {
      rz: Math.PI / 2,
    });
  }

  slab(
    outline: [number, number][],
    h: number,
    y: number,
    paint: Paint,
    smooth = false,
    bevel = 0.01,
  ): Mesh {
    const shape = new Shape();
    const pts = outline.map(([x, z]) => new Vector2(x, -z));
    shape.moveTo(pts[0]!.x, pts[0]!.y);
    if (smooth) shape.splineThru(pts.slice(1).concat([pts[0]!]));
    else for (const p of pts.slice(1)) shape.lineTo(p.x, p.y);
    const geo = new ExtrudeGeometry(shape, {
      depth: Math.max(0.001, h - bevel * 2),
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 1,
      curveSegments: 10,
    });
    // the extrusion runs along +z: lay it down so the outline is in the floor plane and the
    // thickness goes up
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, bevel, 0);
    return this.add(geo, paint, 0, y, 0);
  }

  shell(
    r: number,
    x: number,
    y: number,
    z: number,
    paint: Paint,
    phiStart: number,
    phiLength: number,
    thetaStart = 0,
    thetaLength = Math.PI,
    s: [number, number, number] = [1, 1, 1],
  ): Mesh {
    const geo = new SphereGeometry(r, 26, 16, phiStart, phiLength, thetaStart, thetaLength);
    const m = this.add(geo, paint, x, y, z);
    m.scale.set(s[0], s[1], s[2]);
    return m;
  }

  strut(
    a: [number, number, number],
    b: [number, number, number],
    w: number,
    d: number,
    paint: Paint,
    r = 0,
  ): Mesh {
    const va = new Vector3(...a);
    const vb = new Vector3(...b);
    const len = va.distanceTo(vb);
    const rad = Math.min(r, w / 2 - 0.002, d / 2 - 0.002, len / 2 - 0.002);
    const geo =
      rad > 0.003 ? new RoundedBoxGeometry(w, len, d, 2, rad) : new BoxGeometry(w, len, d);
    const m = this.add(geo, paint, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), vb.sub(va).normalize());
    return m;
  }

  pane(corners: [number, number, number][], paint: Paint): Mesh {
    const geo = new BufferGeometry();
    const [a, b, c, d] = corners as [
      [number, number, number],
      [number, number, number],
      [number, number, number],
      [number, number, number],
    ];
    geo.setAttribute(
      'position',
      new Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3),
    );
    geo.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
    geo.computeVertexNormals();
    const m = this.add(geo, paint, 0, 0, 0);
    m.castShadow = false;
    return m;
  }

  profile(outline: [number, number][], width: number, x: number, paint: Paint, bevel = 0.02): Mesh {
    const shape = new Shape();
    shape.moveTo(outline[0]![0], outline[0]![1]);
    for (const [u, v] of outline.slice(1)) shape.lineTo(u, v);
    const geo = new ExtrudeGeometry(shape, {
      depth: Math.max(0.001, width - bevel * 2),
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      curveSegments: 6,
    });
    // shape x is along the car (world z), shape y is up, the extrusion runs across (world x)
    geo.rotateY(-Math.PI / 2);
    geo.translate(width / 2 - bevel, 0, 0);
    return this.add(geo, paint, x, 0, 0);
  }

  bake(): this {
    const g = this.group;
    g.updateMatrixWorld(true);
    const inv = g.matrixWorld.clone().invert();
    const byMat = new Map<Material, BufferGeometry[]>();
    const meshes: Mesh[] = [];
    g.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh || Array.isArray(m.material)) return;
      meshes.push(m);
      const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(
        inv.clone().multiply(m.matrixWorld),
      );
      for (const name of Object.keys(geo.attributes))
        if (!['position', 'normal', 'uv', 'color'].includes(name)) geo.deleteAttribute(name);
      if (!geo.getAttribute('uv'))
        geo.setAttribute(
          'uv',
          new Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count * 2), 2),
        );
      if (!geo.getAttribute('color')) paintVertices(geo, '#ffffff');
      geo.clearGroups();
      const list = byMat.get(m.material) ?? [];
      list.push(geo);
      byMat.set(m.material, list);
    });
    for (const m of meshes) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    for (const child of [...g.children]) g.remove(child);
    for (const [material, geos] of byMat) {
      const merged = mergeGeometries(geos, false);
      for (const geo of geos) geo.dispose();
      if (!merged) continue;
      const mesh = new Mesh(merged, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    return this;
  }

  addGroup(g: Group, x = 0, y = 0, z = 0, ry = 0): void {
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.group.add(g);
  }
}

/** A tiny seeded random (the same piece always looks the same) */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
