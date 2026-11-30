export type Wall = 'x0' | 'z0';

export type MatKey = string;

export interface BoxPart {
  k: 'box';
  m: MatKey;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  /** turns about each axis, radians (the order is x, y, z) */
  rx?: number;
  ry?: number;
  rz?: number;
}

export interface CylPart {
  k: 'cyl';
  m: MatKey;
  x: number;
  y: number;
  z: number;
  /** Radius at the top and at the bottom (top and bottom of the cylinder's own axis) */
  r0: number;
  r1: number;
  h: number;
  axis: 'x' | 'y' | 'z';
  /** Radial segments (3 makes a triangular flag, 5 a flat-sided pot) */
  seg: number;
  spin?: number;
}

export interface BallPart {
  k: 'ball';
  m: MatKey;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface PanelPart {
  k: 'panel';
  wall: Wall;
  from: number;
  to: number;
}

// A painted sign flat on a wall (a chalkboard menu): `key` names what is drawn, the builder draws
// it.
export interface SignPart {
  k: 'sign';
  key: string;
  wall: Wall;
  along: number;
  y: number;
  w: number;
  h: number;
}

export type Part = BoxPart | CylPart | BallPart | PanelPart | SignPart;

// Where the shell sits, in the same terms as the walls' own pieces: used to keep every part out of
// the room.
export type Zone =
  'trim' | 'window' | 'door' | 'cap' | 'above' | 'hanging' | 'relief' | 'floor' | 'panel';

/** How much detail a piece is */
export type Tier = 0 | 1 | 2;

export interface Tagged {
  part: Part;
  zone: Zone;
  tier: Tier;
}

export interface Glow {
  x: number;
  z: number;
  rx: number;
  rz: number;
  strength: number;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export class Parts {
  readonly list: Tagged[] = [];
  readonly glows: Glow[] = [];
  zone: Zone = 'trim';
  tier: Tier = 0;

  box(
    m: MatKey,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    turn?: { rx?: number; ry?: number; rz?: number },
  ): void {
    if (x1 - x0 <= 1e-5 || y1 - y0 <= 1e-5 || z1 - z0 <= 1e-5) return;
    this.list.push({
      zone: this.zone,
      tier: this.tier,
      part: {
        k: 'box',
        m,
        x: r3((x0 + x1) / 2),
        y: r3((y0 + y1) / 2),
        z: r3((z0 + z1) / 2),
        w: r3(x1 - x0),
        h: r3(y1 - y0),
        d: r3(z1 - z0),
        ...turn,
      },
    });
  }

  wallBox(
    wall: Wall,
    m: MatKey,
    a0: number,
    a1: number,
    y0: number,
    y1: number,
    d0: number,
    d1: number,
    turn?: { rx?: number; ry?: number; rz?: number },
  ): void {
    if (wall === 'x0') this.box(m, d0, d1, y0, y1, a0, a1, turn);
    else this.box(m, a0, a1, y0, y1, d0, d1, turn);
  }

  wallCyl(
    wall: Wall,
    m: MatKey,
    a: number,
    y: number,
    d: number,
    r0: number,
    r1: number,
    h: number,
    axis: 'a' | 'd' | 'y',
    seg = 10,
    spin = 0,
  ): void {
    const world: 'x' | 'y' | 'z' =
      axis === 'y' ? 'y' : (axis === 'a') === (wall === 'z0') ? 'x' : 'z';
    const x = wall === 'x0' ? d : a;
    const z = wall === 'x0' ? a : d;
    this.list.push({
      zone: this.zone,
      tier: this.tier,
      part: { k: 'cyl', m, x: r3(x), y: r3(y), z: r3(z), r0, r1, h, axis: world, seg, spin },
    });
  }

  wallBall(
    wall: Wall,
    m: MatKey,
    a: number,
    y: number,
    d: number,
    ra: number,
    ry: number,
    rd: number,
  ): void {
    const x = wall === 'x0' ? d : a;
    const z = wall === 'x0' ? a : d;
    this.list.push({
      zone: this.zone,
      tier: this.tier,
      part: {
        k: 'ball',
        m,
        x: r3(x),
        y: r3(y),
        z: r3(z),
        rx: wall === 'x0' ? rd : ra,
        ry,
        rz: wall === 'x0' ? ra : rd,
      },
    });
  }

  ball(m: MatKey, x: number, y: number, z: number, rx: number, ry = rx, rz = rx): void {
    this.list.push({
      zone: this.zone,
      tier: this.tier,
      part: { k: 'ball', m, x: r3(x), y: r3(y), z: r3(z), rx, ry, rz },
    });
  }

  panel(wall: Wall, from: number, to: number): void {
    if (to - from > 0.02)
      this.list.push({
        zone: 'panel',
        tier: 0,
        part: { k: 'panel', wall, from: r3(from), to: r3(to) },
      });
  }

  sign(key: string, wall: Wall, along: number, y: number, w: number, h: number): void {
    this.list.push({
      zone: 'relief',
      tier: this.tier,
      part: { k: 'sign', key, wall, along: r3(along), y, w, h },
    });
  }

  glow(g: Glow): void {
    this.glows.push(g);
  }
}

export function extentsOf(
  part: Part,
): { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number } | null {
  if (part.k === 'box') {
    const hx = part.w / 2;
    const hy = part.h / 2;
    const hz = part.d / 2;
    if (!(part.rx || part.ry || part.rz))
      return {
        x0: part.x - hx,
        x1: part.x + hx,
        y0: part.y - hy,
        y1: part.y + hy,
        z0: part.z - hz,
        z1: part.z + hz,
      };
    // the same turn the builder applies (three.js Euler order XYZ: a vector is turned about z
    // first, then y, then x)
    const out = {
      x0: Infinity,
      x1: -Infinity,
      y0: Infinity,
      y1: -Infinity,
      z0: Infinity,
      z1: -Infinity,
    };
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          let x = sx * hx;
          let y = sy * hy;
          let z = sz * hz;
          const cz = Math.cos(part.rz ?? 0);
          const sz2 = Math.sin(part.rz ?? 0);
          [x, y] = [x * cz - y * sz2, x * sz2 + y * cz];
          const cy = Math.cos(part.ry ?? 0);
          const sy2 = Math.sin(part.ry ?? 0);
          [x, z] = [x * cy + z * sy2, -x * sy2 + z * cy];
          const cx = Math.cos(part.rx ?? 0);
          const sx2 = Math.sin(part.rx ?? 0);
          [y, z] = [y * cx - z * sx2, y * sx2 + z * cx];
          out.x0 = Math.min(out.x0, part.x + x);
          out.x1 = Math.max(out.x1, part.x + x);
          out.y0 = Math.min(out.y0, part.y + y);
          out.y1 = Math.max(out.y1, part.y + y);
          out.z0 = Math.min(out.z0, part.z + z);
          out.z1 = Math.max(out.z1, part.z + z);
        }
    return out;
  }
  if (part.k === 'cyl') {
    const r = Math.max(part.r0, part.r1);
    const half = part.h / 2;
    const ex = part.axis === 'x' ? half : r;
    const ey = part.axis === 'y' ? half : r;
    const ez = part.axis === 'z' ? half : r;
    return {
      x0: part.x - ex,
      x1: part.x + ex,
      y0: part.y - ey,
      y1: part.y + ey,
      z0: part.z - ez,
      z1: part.z + ez,
    };
  }
  if (part.k === 'ball') {
    return {
      x0: part.x - part.rx,
      x1: part.x + part.rx,
      y0: part.y - part.ry,
      y1: part.y + part.ry,
      z0: part.z - part.rz,
      z1: part.z + part.rz,
    };
  }
  return null;
}
