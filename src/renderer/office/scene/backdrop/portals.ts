// What the platforms are made of beyond the ribbon

import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  RingGeometry,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PLATFORM_STYLE, type PlatformStyle } from './platform';
import type { StageId } from './theme';

/** The underside of every deck and portal (the ribbon is this thick) */
const BASE = -0.05;

class Parts {
  readonly list: BufferGeometry[] = [];

  add(g: BufferGeometry, color: string): this {
    const c = new Color(color);
    const n = g.getAttribute('position').count;
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      rgb[i * 3] = c.r;
      rgb[i * 3 + 1] = c.g;
      rgb[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new Float32BufferAttribute(rgb, 3));
    g.deleteAttribute('uv');
    this.list.push(g);
    return this;
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string): this {
    const g = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return this.add(g, color);
  }

  dome(radius: number, squash: number, x: number, y: number, z0: number, z1: number, color: string): this {
    const g = new CylinderGeometry(radius, radius, z1 - z0, 16, 1, false, Math.PI / 2, Math.PI);
    g.rotateX(Math.PI / 2);
    g.scale(1, squash, 1);
    g.translate(x, y, (z0 + z1) / 2);
    return this.add(g, color);
  }

  // A half disc standing on `y`, facing +z (the dark mouth of an arch), `z` in front of the wall.
  halfDisc(radius: number, squash: number, x: number, y: number, z: number, color: string): this {
    const g = new CircleGeometry(radius, 18, 0, Math.PI);
    g.scale(1, squash, 1);
    g.translate(x, y, z);
    return this.add(g, color);
  }

  halfRing(inner: number, outer: number, squash: number, x: number, y: number, z: number, color: string): this {
    const g = new RingGeometry(inner, outer, 18, 1, 0, Math.PI);
    g.scale(1, squash, 1);
    g.translate(x, y, z);
    return this.add(g, color);
  }

  ball(radius: number, x: number, y: number, z: number, color: string): this {
    const g = new SphereGeometry(radius, 6, 4);
    g.translate(x, y, z);
    return this.add(g, color);
  }
}

// Copies of these parts moved by a transform (the portal at the far end, the mouth on the outer
// side)
function moved(list: readonly BufferGeometry[], m: Matrix4): BufferGeometry[] {
  return list.map((g) => g.clone().applyMatrix4(m));
}

function turnAbout(z: number): Matrix4 {
  return new Matrix4().makeRotationY(Math.PI).setPosition(0, 0, 2 * z);
}

interface BoxSink {
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string): unknown;
}

const colorCache = new Map<string, Color>();

class BoxWriter implements BoxSink {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string): this {
    let c = colorCache.get(color);
    if (!c) {
      c = new Color(color);
      colorCache.set(color, c);
    }
    // each face: its normal and its four corners, counter-clockwise seen from outside
    const faces: [number, number, number, number[]][] = [
      [1, 0, 0, [x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1]],
      [-1, 0, 0, [x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0]],
      [0, 1, 0, [x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0]],
      [0, -1, 0, [x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1]],
      [0, 0, 1, [x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]],
      [0, 0, -1, [x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0]],
    ];
    for (const [nx, ny, nz, v] of faces) {
      const base = this.pos.length / 3;
      for (let i = 0; i < 4; i++) {
        this.pos.push(v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!);
        this.nor.push(nx, ny, nz);
        this.col.push(c.r, c.g, c.b);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return this;
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}

/** A thin slab lying in front of a wall: the dark of a doorway, a frame, a stripe */
const DECAL = 0.006;

// ---- the five portals

function tunnel(p: Parts, m: Parts, s: PlatformStyle): void {
  const w = 0.6;
  const D = s.depth;
  const low = 0.22;
  p.box(-w, w, BASE, low, -D, 0, '#86B86F');
  p.dome(w, (s.roof - low) / w, 0, low, -D, 0, '#86B86F');
  // a few stones and tufts on the mound
  p.ball(0.07, -0.3, 0.52, -0.4, '#9CC884').ball(0.06, 0.24, 0.6, -0.85, '#9CC884').ball(0.05, 0.38, 0.42, -0.2, '#7BAE66');
  // the arch: a stone ring, a dark mouth
  m.halfRing(0.34, 0.46, 1, 0, 0.0, DECAL * 2, '#D2C8BC');
  m.halfDisc(0.34, 0.98, 0, 0.0, DECAL, '#2F2B36');
  m.box(-0.46, -0.34, BASE, 0, 0, DECAL * 2, '#D2C8BC').box(0.34, 0.46, BASE, 0, 0, DECAL * 2, '#D2C8BC');
  m.box(-0.34, 0.34, BASE, 0, 0, DECAL, '#2F2B36');
}

function garage(p: Parts, m: Parts, s: PlatformStyle): void {
  const w = 0.92;
  const D = s.depth;
  const wall = s.roof - 0.1;
  p.box(-w, w, BASE, wall, -D, 0, '#C98F78');
  // the flat roof with a lip, and a pale panel on it
  p.box(-w - 0.05, w + 0.05, wall, s.roof, -D - 0.03, 0.06, '#7E5E57');
  p.box(-w + 0.12, w - 0.12, s.roof, s.roof + 0.02, -D + 0.2, -0.12, '#9A7A70');
  // the door: dark, framed in pale stone, a lintel with hazard stripes
  const open = 0.5;
  const top = 0.62;
  m.box(-open, open, BASE, top, 0, DECAL, '#34303A');
  m.box(-open - 0.1, -open, BASE, wall, 0, DECAL * 2, '#EADFD0').box(open, open + 0.1, BASE, wall, 0, DECAL * 2, '#EADFD0');
  m.box(-open - 0.1, open + 0.1, top, wall, 0, DECAL * 2, '#EADFD0');
  for (let i = 0; i < 5; i++) {
    const x0 = -open + 0.1 + i * 0.18;
    m.box(x0, x0 + 0.09, top + 0.02, wall - 0.02, DECAL * 2, DECAL * 3, i % 2 === 0 ? '#E8B84A' : '#4A433F');
  }
}

function hedge(p: Parts, m: Parts, s: PlatformStyle): void {
  const w = 0.64;
  const D = s.depth;
  const body = s.roof - 0.22;
  p.box(-w, w, BASE, body, -D, 0, '#6BAA67');
  p.dome(w, 0.35, 0, body, -D, 0, '#5F9E5E');
  // the gate: a dark opening, a wooden arch round it
  const open = 0.4;
  const stem = 0.78;
  m.box(-open, open, BASE, stem, 0, DECAL, '#2D5A3A');
  m.halfDisc(open, 0.55, 0, stem, DECAL, '#2D5A3A');
  m.box(-open - 0.07, -open, BASE, stem, 0, DECAL * 2, '#A47551').box(open, open + 0.07, BASE, stem, 0, DECAL * 2, '#A47551');
  m.halfRing(open, open + 0.07, 0.55, 0, stem, DECAL * 2, '#A47551');
  // flowers on the hedge
  const colors = ['#F2A6B8', '#F6DE86', '#FFFFFF', '#C7B2EA'];
  const spots: [number, number][] = [
    [-0.55, 0.3],
    [-0.5, 0.75],
    [-0.28, 1.0],
    [0.3, 1.02],
    [0.52, 0.7],
    [0.56, 0.28],
    [-0.58, 0.55],
    [0.12, 1.1],
  ];
  spots.forEach(([x, y], i) => m.ball(0.035, x, y, 0.01, colors[i % colors.length]!));
}

function hangar(p: Parts, m: Parts, s: PlatformStyle): void {
  const w = 0.98;
  const D = s.depth;
  const wall = 0.5;
  p.box(-w, w, BASE, wall, -D, 0, '#EDE3D2');
  p.dome(w, (s.roof - wall) / w, 0, wall, -D, 0, '#D9CFBF');
  // a red band down the middle of the roof, a red band over the door
  p.box(-0.06, 0.06, wall, s.roof - 0.02, -D, -D + 0.04, '#C9605A');
  m.box(-w, w, wall - 0.06, wall, 0, DECAL, '#C9605A');
  // the door, wide enough for the wings
  const open = 0.72;
  m.box(-open, open, BASE, wall - 0.06, 0, DECAL, '#3B3742');
  m.box(-open - 0.04, -open, BASE, wall - 0.06, 0, DECAL * 2, '#BDB2A2').box(open, open + 0.04, BASE, wall - 0.06, 0, DECAL * 2, '#BDB2A2');
}

function grotto(p: Parts, m: Parts, s: PlatformStyle): void {
  // (the pond is the one lane that is all on the window at the home view
  const w = 0.6;
  const D = s.depth;
  const body = 0.45;
  p.box(-w, w, BASE, body, -D, 0, '#9A958C');
  p.dome(w, (s.roof - body) / w, 0, body, -D, 0, '#8E897F');
  // moss on top, a couple of boulders at the mouth
  p.dome(w - 0.12, 0.14, 0, s.roof - 0.1, -D + 0.18, -0.12, '#86BB7F');
  m.ball(0.1, -0.51, 0.05, 0.1, '#A8A398').ball(0.07, 0.53, 0.04, 0.12, '#A8A398');
  // the mouth: dark water under a rough stone arch
  const open = 0.38;
  m.box(-open, open, BASE, 0.48, 0, DECAL, '#2E4A5C');
  m.halfDisc(open, 0.55, 0, 0.48, DECAL, '#2E4A5C');
  m.box(-open - 0.09, -open, BASE, 0.48, 0, DECAL * 2, '#BDB6AA').box(open, open + 0.09, BASE, 0.48, 0, DECAL * 2, '#BDB6AA');
  m.halfRing(open, open + 0.09, 0.55, 0, 0.48, DECAL * 2, '#BDB6AA');
}

const PORTALS: Partial<Record<StageId, (p: Parts, m: Parts, s: PlatformStyle) => void>> = {
  rail: tunnel,
  road: garage,
  path: hedge,
  runway: hangar,
  pond: grotto,
};

const VERGE: Partial<Record<StageId, string>> = {
  road: '#D8CFC4',
  runway: '#B6D6A1',
  path: '#B9DAA3',
  rail: '#B7AB9E',
};

function verge(p: BoxSink, stage: StageId, ribbonHalf: number, s: PlatformStyle, length: number): void {
  const color = VERGE[stage];
  if (!color) return;
  const top = stage === 'road' ? 0.012 : stage === 'rail' ? 0.004 : 0;
  for (const side of [-1, 1]) {
    const x0 = Math.min(side * ribbonHalf, side * s.half);
    const x1 = Math.max(side * ribbonHalf, side * s.half);
    p.box(x0, x1, BASE, top, 0, length, color);
  }
  if (stage === 'road') {
    // a pale kerb along the edge of the road
    for (const side of [-1, 1]) {
      const x0 = Math.min(side * ribbonHalf, side * (ribbonHalf + 0.03));
      const x1 = Math.max(side * ribbonHalf, side * (ribbonHalf + 0.03));
      p.box(x0, x1, top, top + 0.012, 0, length, '#EFE8DD');
    }
  }
  if (stage === 'rail') {
    // sleepers across the ballast and two steel rails along it
    const n = Math.max(1, Math.floor(length / 0.17));
    const step = length / n;
    for (let i = 0; i < n; i++) {
      const z = (i + 0.5) * step;
      p.box(-ribbonHalf * 0.86, ribbonHalf * 0.86, 0, 0.022, z - 0.03, z + 0.03, '#7E6756');
    }
    for (const side of [-1, 1]) p.box(side * 0.085 - 0.012, side * 0.085 + 0.012, 0.022, 0.044, 0, length, '#C9C2B8');
  }
}

const ends = new Map<StageId, BufferGeometry>();

function endOf(stage: StageId, style: PlatformStyle): BufferGeometry | null {
  const hit = ends.get(stage);
  if (hit) return hit;
  const portal = PORTALS[stage];
  if (!portal) return null;
  const body = new Parts();
  const mouth = new Parts();
  portal(body, mouth, style);
  const parts = [...body.list, ...mouth.list, ...moved(mouth.list, turnAbout(-style.depth / 2))];
  const merged = mergeGeometries(parts, false);
  for (const g of [...body.list, ...mouth.list, ...parts]) g.dispose();
  if (merged) ends.set(stage, merged);
  return merged;
}

export function buildExtras(
  stage: StageId,
  ribbonWidth: number,
  length: number,
  color: string,
): BufferGeometry | null {
  const style = PLATFORM_STYLE[stage];
  if (!style) return null;
  const end = endOf(stage, style);
  if (!end) return null;
  const deck = new BoxWriter();
  if (style.disc > 0) {
    // the pond: a channel from mouth to mouth under the disc (a hair below it)
    deck.box(-style.half, style.half, BASE, -0.002, 0, length, color);
  } else verge(deck, stage, ribbonWidth / 2, style, length);
  // the near portal sits at the start of the lane; the far one is the same turned half way round,
  // at the other end
  const near = end.clone().translate(0, 0, -length / 2);
  const far = end.clone().applyMatrix4(new Matrix4().makeRotationY(Math.PI).setPosition(0, 0, length / 2));
  // (the deck was written from z = 0 to the length: centre it on the lane like the portals)
  const base = deck.geometry().translate(0, 0, -length / 2);
  const merged = mergeGeometries([base, near, far], false);
  base.dispose();
  near.dispose();
  far.dispose();
  return merged;
}
