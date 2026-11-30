import {
  BoxGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshToonMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  COMING_SOON,
  comingSoonLayout,
  type ComingSoonLayout,
  type Spot,
} from '@shared/house/comingSoon';
import type { Neighborhood } from '@shared/house/neighborhood';
import { toonMaterial } from '../../office/scene/style/toon';
import type { Target as PickTarget } from '../player/interactions';
import type { Solid } from '../player/collisionPlan';
import { TERRAIN_Y } from '../world/moduleIndex';

const FONT = '"Figtree Variable", Figtree, "Segoe UI", system-ui, sans-serif';
const INK = '#4A3B32';
const CREAM = '#FFF1D6';
const TIMBER = '#9A7450';
const TIMBER_DARK = '#7A5A3E';
const CORK = '#C99A66';
const SHINGLE = '#B9644A';
const CORAL = '#E8735C';
const SAGE = '#8DB580';
const GRAVEL = '#CDBFA6';
const STRIPE_RED = '#D9534A';
const WHITE = '#FFF9EE';
const CONE = '#F08A3C';
const STRING = '#F2E3C4';
const MOWN = '#B9DFA9';

const deg = (d: number): number => (d * Math.PI) / 180;

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  max: number,
  weight: number,
  size: number,
): void {
  let px = size;
  ctx.font = `${weight} ${px}px ${FONT}`;
  while (px > 10 && ctx.measureText(text).width > max) {
    px -= 2;
    ctx.font = `${weight} ${px}px ${FONT}`;
  }
  ctx.fillText(text, x, y);
}

function houseIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  fill: string,
): void {
  const w = s * 0.9;
  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(3, s * 0.07);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, cy + s / 2);
  ctx.lineTo(cx - w / 2, cy - s * 0.05);
  ctx.lineTo(cx, cy - s / 2);
  ctx.lineTo(cx + w / 2, cy - s * 0.05);
  ctx.lineTo(cx + w / 2, cy + s / 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.fillRect(cx - s * 0.1, cy + s * 0.15, s * 0.2, s * 0.35);
  ctx.restore();
}

function twoHouses(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  houseIcon(ctx, cx - s * 0.75, cy, s, '#FFE3B8');
  houseIcon(ctx, cx + s * 0.75, cy, s, '#CFE6C6');
  ctx.save();
  ctx.fillStyle = CORAL;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.arc(cx + i * s * 0.11, cy + s * 0.42, s * 0.04, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function pin(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.save();
  ctx.fillStyle = 'rgba(60,40,20,0.25)';
  ctx.beginPath();
  ctx.arc(x + 3, y + 4, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.arc(x - 3, y - 3, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// The notice board's face: cork, the COMING SOON poster, a pinned sketch of the street. 1024 x 640.
export function drawNoticeBoard(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = CORK;
  ctx.fillRect(0, 0, w, h);
  // cork speckle (deterministic)
  let s = 7;
  const rnd = (): number => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(120,80,40,0.18)' : 'rgba(255,230,190,0.16)';
    ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  // the poster
  ctx.save();
  ctx.translate(372, 330);
  ctx.rotate(-0.015);
  ctx.fillStyle = 'rgba(60,40,20,0.22)';
  roundRect(ctx, -322, -282, 660, 580, 18);
  ctx.fill();
  ctx.fillStyle = CREAM;
  roundRect(ctx, -330, -292, 660, 580, 18);
  ctx.fill();
  ctx.fillStyle = CORAL;
  roundRect(ctx, -330, -292, 660, 120, 18);
  ctx.fill();
  ctx.fillRect(-330, -200, 660, 28);
  ctx.fillStyle = WHITE;
  ctx.textAlign = 'center';
  fitText(ctx, COMING_SOON.boardTitle, 0, -205, 600, 800, 76);
  ctx.textAlign = 'left';
  const icons: ((x: number, y: number) => void)[] = [
    (x, y) => twoHouses(ctx, x, y, 40),
    (x, y) => {
      // a little desk with a screen: agents at work
      ctx.fillStyle = INK;
      ctx.fillRect(x - 34, y + 10, 68, 8);
      ctx.fillRect(x - 28, y + 18, 6, 18);
      ctx.fillRect(x + 22, y + 18, 6, 18);
      ctx.fillStyle = '#9CC8E8';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      roundRect(ctx, x - 22, y - 30, 44, 32, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = SAGE;
      ctx.beginPath();
      ctx.arc(x + 30, y - 8, 9, 0, Math.PI * 2);
      ctx.fill();
    },
    (x, y) => {
      // two people: shared rooms
      for (const [dx, c] of [
        [-14, '#F6C9B8'],
        [16, '#CFE6C6'],
      ] as const) {
        ctx.fillStyle = c;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(x + dx, y - 16, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + dx, y + 26, 22, Math.PI, 0);
        ctx.fill();
        ctx.stroke();
      }
    },
  ];
  COMING_SOON.boardLines.forEach((line, i) => {
    const y = -88 + i * 118;
    icons[i]?.(-250, y);
    ctx.fillStyle = INK;
    fitText(ctx, line, -180, y + 18, 490, 700, 48);
  });
  ctx.fillStyle = INK;
  ctx.globalAlpha = 0.6;
  fitText(ctx, 'Crew is single-player for now.', -290, 262, 580, 600, 30);
  ctx.globalAlpha = 1;
  ctx.restore();
  pin(ctx, 60, 54, '#E8735C');
  pin(ctx, 682, 50, '#5B8DEF');
  // the sketch of the street, pinned at the right: your house, the road, friends' plots dashed
  ctx.save();
  ctx.translate(862, 250);
  ctx.rotate(0.05);
  ctx.fillStyle = 'rgba(60,40,20,0.22)';
  ctx.fillRect(-122, -146, 250, 300);
  ctx.fillStyle = '#FFFDF6';
  ctx.fillRect(-128, -152, 250, 300);
  ctx.strokeStyle = '#8FB7D6';
  ctx.lineWidth = 2;
  for (let y = -110; y < 140; y += 28) {
    ctx.beginPath();
    ctx.moveTo(-118, y);
    ctx.lineTo(112, y);
    ctx.stroke();
  }
  ctx.fillStyle = '#B9B3BE';
  ctx.fillRect(-118, -10, 230, 26);
  houseIcon(ctx, -70, -60, 52, '#FFE3B8');
  ctx.fillStyle = INK;
  ctx.font = `700 22px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('you', -70, -100);
  ctx.setLineDash([8, 7]);
  ctx.strokeStyle = CORAL;
  ctx.lineWidth = 4;
  for (const [x, y] of [
    [30, -84],
    [-70, 40],
    [30, 40],
  ] as const) {
    ctx.strokeRect(x - 34, y, 68, 60);
  }
  ctx.setLineDash([]);
  ctx.fillStyle = CORAL;
  ctx.font = `700 22px ${FONT}`;
  ctx.fillText('friends', 30, -94 + 0);
  ctx.fillText('soon', -20, 134);
  ctx.restore();
  pin(ctx, 860, 106, '#F2C14E');
}

/** The empty lot's sign: COMING SOON, "Visit friends' houses", two little houses. 1024 x 512 */
export function drawLotSign(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, 10, 10, w - 20, h - 20, 46);
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.lineWidth = 18;
  ctx.strokeStyle = CORAL;
  ctx.stroke();
  // everything stays between the posts (they stand 0.98 m either side of the middle: canvas x 87 to
  // 937)
  twoHouses(ctx, 235, 250, 120);
  ctx.fillStyle = CORAL;
  ctx.textAlign = 'left';
  fitText(ctx, COMING_SOON.signTitle, 385, 228, 535, 800, 100);
  ctx.fillStyle = INK;
  fitText(ctx, COMING_SOON.signLine, 389, 318, 535, 700, 58);
  ctx.globalAlpha = 0.6;
  fitText(ctx, 'This lot is kept for a friend', 391, 388, 535, 600, 36);
  ctx.globalAlpha = 1;
}

// the lane's banner: FRIENDS' STREETS, coming soon. 1024 x 224.
export function drawBanner(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = CORAL;
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 32, 0);
    ctx.lineTo(x + 16, 22);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  fitText(ctx, COMING_SOON.laneBanner, w / 2, 128, w - 80, 800, 84);
  ctx.fillStyle = CORAL;
  fitText(ctx, COMING_SOON.laneSub, w / 2, 192, w - 80, 700, 50);
}

export function drawPlotSign(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, 6, 6, w - 12, h - 12, 26);
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = SAGE;
  ctx.stroke();
  houseIcon(ctx, 92, 128, 96, '#CFE6C6');
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  fitText(ctx, COMING_SOON.plotSign, 160, 118, w - 180, 800, 50);
  ctx.fillStyle = CORAL;
  fitText(ctx, COMING_SOON.plotSub, 162, 174, w - 180, 700, 40);
}

/** COMING SOON painted on the gravel, for the map. 1024 x 256, transparent */
export function drawLanePaint(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(255,249,238,0.92)';
  ctx.textAlign = 'center';
  fitText(ctx, COMING_SOON.signTitle, canvas.width / 2, 182, canvas.width - 40, 800, 150);
}

interface Part {
  geo: BufferGeometry;
  color: string;
}

class Batch {
  private readonly parts: Part[] = [];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly up = new Vector3(0, 1, 0);

  box(
    color: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    tilt: { x?: number; z?: number } = {},
  ): void {
    const geo = new BoxGeometry(w, h, d);
    if (tilt.x) geo.rotateX(tilt.x);
    if (tilt.z) geo.rotateZ(tilt.z);
    this.place(geo, color, x, y, z, yaw);
  }

  add(geo: BufferGeometry, color: string, x: number, y: number, z: number, yaw = 0): void {
    this.place(geo, color, x, y, z, yaw);
  }

  private place(
    geo: BufferGeometry,
    color: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
  ): void {
    this.q.setFromAxisAngle(this.up, yaw);
    this.m.compose(new Vector3(x, y, z), this.q, new Vector3(1, 1, 1));
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.applyMatrix4(this.m);
    for (const name of Object.keys(g.attributes))
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    this.parts.push({ geo: g, color });
  }

  build(into: Group, owned: BufferGeometry[]): void {
    const byColor = new Map<string, BufferGeometry[]>();
    for (const p of this.parts) {
      const list = byColor.get(p.color) ?? [];
      list.push(p.geo);
      byColor.set(p.color, list);
    }
    for (const [color, list] of byColor) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      owned.push(merged);
      const mesh = new Mesh(merged, toonMaterial(color));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `ComingSoon:${color}`;
      into.add(mesh);
    }
    this.parts.length = 0;
  }
}

function at(
  spot: { x: number; z: number },
  yaw: number,
  dx: number,
  dz: number,
): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: spot.x + dx * c + dz * s, z: spot.z - dx * s + dz * c };
}

export type ComingSoonRef = 'soon:board' | 'soon:lot' | 'soon:lane';

export class ComingSoonStreet {
  readonly group = new Group();
  readonly layout: ComingSoonLayout;
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly textures: CanvasTexture[] = [];
  private readonly solids: Solid[] = [];
  private readonly reads: {
    ref: ComingSoonRef;
    x: number;
    z: number;
    hx: number;
    hz: number;
    yaw: number;
    y1: number;
    label: string;
  }[] = [];

  constructor(neighborhood: Neighborhood) {
    this.group.name = 'ComingSoonStreet';
    this.layout = comingSoonLayout(neighborhood);
    const batch = new Batch();
    this.buildBoard(batch, this.layout.board);
    for (const s of this.layout.lotSigns) this.buildLotSign(batch, s.spot);
    this.buildLane(batch);
    for (const plot of this.layout.plots) this.buildPlot(batch, plot);
    batch.build(this.group, this.geometries);
    this.group.traverse((o) => {
      o.userData.noAO = true;
    });
  }

  private texture(draw: (c: HTMLCanvasElement) => void, w: number, h: number): CanvasTexture {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    this.textures.push(t);
    return t;
  }

  /** A lit face with a canvas texture (toon, so it darkens at night like the rest of the street) */
  private face(
    tex: CanvasTexture,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    opts: { transparent?: boolean; flat?: boolean } = {},
  ): Mesh {
    const geo = new PlaneGeometry(w, h);
    this.geometries.push(geo);
    const mat = new MeshToonMaterial({ map: tex, color: '#ffffff' });
    const shared = toonMaterial('#ffffff');
    mat.gradientMap = shared.gradientMap;
    if (opts.transparent) {
      mat.transparent = true;
      mat.alphaTest = 0.05;
      mat.depthWrite = false;
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -2;
      mat.polygonOffsetUnits = -2;
    }
    if (opts.flat) mat.side = DoubleSide;
    this.materials.push(mat);
    const mesh = new Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (opts.flat) {
      // lying on the ground: the words' "up" points to -z before the yaw turns it
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = yaw;
      mesh.rotation.x = -Math.PI / 2;
    } else mesh.rotation.y = yaw;
    mesh.receiveShadow = !opts.transparent;
    this.group.add(mesh);
    return mesh;
  }

  private solid(x: number, z: number, hx: number, hz: number, yaw: number, y1: number): void {
    this.solids.push({ x, z, hx, hz, yaw, y0: TERRAIN_Y, y1: TERRAIN_Y + y1, tag: 'wall' });
  }

  private buildBoard(b: Batch, spot: Spot): void {
    const yaw = deg(spot.yaw);
    const y = TERRAIN_Y;
    const W = 2.3;
    // two posts, the frame, the cork, a shingle roof and a shelf with a little planter
    for (const dx of [-W / 2 - 0.02, W / 2 + 0.02]) {
      const p = at(spot, yaw, dx, 0);
      b.box(TIMBER_DARK, 0.13, 2.55, 0.13, p.x, y + 1.27, p.z, yaw);
    }
    const c = at(spot, yaw, 0, 0);
    b.box(TIMBER, W + 0.16, 1.5, 0.09, c.x, y + 1.55, c.z, yaw);
    // the roof: two slopes and a ridge
    for (const side of [1, -1]) {
      const r = at(spot, yaw, 0, side * 0.2);
      b.box(SHINGLE, W + 0.5, 0.06, 0.5, r.x, y + 2.47, r.z, yaw, { x: side * 0.5 });
    }
    b.box(TIMBER_DARK, W + 0.5, 0.08, 0.08, c.x, y + 2.6, c.z, yaw);
    const shelf = at(spot, yaw, 0, 0.12);
    b.box(TIMBER, W + 0.1, 0.05, 0.2, shelf.x, y + 0.76, shelf.z, yaw);
    const pot = at(spot, yaw, W / 2 - 0.25, 0.12);
    b.add(new CylinderGeometry(0.1, 0.08, 0.16, 10), '#C7785B', pot.x, y + 0.86, pot.z);
    b.add(new ConeGeometry(0.14, 0.28, 8), SAGE, pot.x, y + 1.08, pot.z);
    // the face (front only: the back is plain timber)
    const tex = this.texture(drawNoticeBoard, 1024, 640);
    const f = at(spot, yaw, 0, 0.05);
    this.face(tex, W, W * (640 / 1024), f.x, y + 1.55, f.z, yaw);
    this.solid(c.x, c.z, W / 2 + 0.1, 0.12, yaw, 2.6);
    this.reads.push({
      ref: 'soon:board',
      x: c.x,
      z: c.z,
      hx: W / 2,
      hz: 0.3,
      yaw,
      y1: 2.4,
      label: COMING_SOON.boardPrompt,
    });
  }

  private buildLotSign(b: Batch, spot: Spot): void {
    const yaw = deg(spot.yaw);
    const y = TERRAIN_Y;
    for (const dx of [-1.05, 1.05]) {
      const p = at(spot, yaw, dx, 0);
      b.box(TIMBER, 0.14, 2.5, 0.14, p.x, y + 1.25, p.z, yaw);
      b.box(CORAL, 0.2, 0.2, 0.2, p.x, y + 2.6, p.z, yaw);
    }
    const c = at(spot, yaw, 0, 0);
    b.box(CREAM, 2.4, 1.2, 0.08, c.x, y + 1.55, c.z, yaw);
    b.box(CORAL, 2.7, 0.1, 0.34, c.x, y + 2.58, c.z, yaw);
    const tex = this.texture(drawLotSign, 1024, 512);
    for (const side of [1, -1]) {
      const f = at(spot, yaw, 0, side * 0.045);
      this.face(tex, 2.36, 1.18, f.x, y + 1.55, f.z, side > 0 ? yaw : yaw + Math.PI);
    }
    this.solid(c.x, c.z, 1.2, 0.12, yaw, 2.6);
    this.reads.push({
      ref: 'soon:lot',
      x: c.x,
      z: c.z,
      hx: 1.2,
      hz: 0.3,
      yaw,
      y1: 2.2,
      label: COMING_SOON.lanePrompt,
    });
  }

  private buildLane(b: Batch): void {
    const l = this.layout.lane;
    const y = TERRAIN_Y;
    const len = l.x1 - l.x0;
    // the gravel and its timber edging
    b.box(GRAVEL, len, 0.04, l.width, (l.x0 + l.x1) / 2, y + 0.01, l.z);
    for (const side of [1, -1])
      b.box(
        TIMBER,
        len,
        0.08,
        0.12,
        (l.x0 + l.x1) / 2,
        y + 0.04,
        l.z + side * (l.width / 2 + 0.06),
      );
    // COMING SOON painted on the gravel (for the map), reading along the lane
    const paint = this.texture(drawLanePaint, 1024, 256);
    this.face(paint, 9, 2.25, l.x0 + 13, y + 0.04, l.z, 0, { transparent: true, flat: true });
    // two striped sawhorses across the lane, and cones
    for (const [k, dz] of [
      [0, -1.5],
      [1, 1.5],
    ] as const) {
      const x = l.barrierX + k * 0.9;
      const z = l.z + dz;
      for (const s of [-1, 1]) {
        b.box(WHITE, 0.08, 1.05, 0.08, x - 0.22, y + 0.5, z + s * 1.05, 0, { x: 0, z: 0.22 });
        b.box(WHITE, 0.08, 1.05, 0.08, x + 0.22, y + 0.5, z + s * 1.05, 0, { x: 0, z: -0.22 });
      }
      // the rail: alternating red and white blocks
      for (let i = 0; i < 6; i++)
        b.box(i % 2 ? WHITE : STRIPE_RED, 0.06, 0.24, 0.42, x, y + 0.9, z - 1.05 + i * 0.42);
      this.solid(x, z, 0.3, 1.25, 0, 1.1);
    }
    for (const dz of [-2.6, 2.6, -0.3, 0.6]) {
      const x = l.barrierX + (dz > 0 ? 2.2 : 2.6);
      b.add(new ConeGeometry(0.2, 0.6, 12), CONE, x, y + 0.3, l.z + dz);
      b.add(new CylinderGeometry(0.115, 0.14, 0.09, 12), WHITE, x, y + 0.36, l.z + dz);
      b.box(CONE, 0.42, 0.04, 0.42, x, y + 0.02, l.z + dz);
    }
    // the banner on two posts over the lane
    const bx = l.bannerX;
    const half = l.width / 2 + 0.5;
    for (const s of [-1, 1]) {
      b.box(TIMBER_DARK, 0.2, 4.6, 0.2, bx, y + 2.3, l.z + s * half);
      b.box(CORAL, 0.3, 0.3, 0.3, bx, y + 4.72, l.z + s * half);
      this.solid(bx, l.z + s * half, 0.15, 0.15, 0, 4.6);
    }
    b.box(TIMBER_DARK, 0.12, 0.12, half * 2 + 0.3, bx, y + 4.35, l.z);
    b.box(CREAM, 0.06, 1.12, 5.6, bx, y + 3.55, l.z);
    const tex = this.texture(drawBanner, 1024, 224);
    for (const side of [1, -1])
      this.face(
        tex,
        5.5,
        5.5 * (224 / 1024),
        bx + side * 0.035,
        y + 3.55,
        l.z,
        side > 0 ? Math.PI / 2 : -Math.PI / 2,
      );
    this.reads.push({
      ref: 'soon:lane',
      x: l.barrierX + 0.5,
      z: l.z,
      hx: 1,
      hz: l.width / 2,
      yaw: 0,
      y1: 4.8,
      label: COMING_SOON.lanePrompt,
    });
  }

  private buildPlot(b: Batch, plot: ComingSoonLayout['plots'][number]): void {
    const y = TERRAIN_Y;
    const w = plot.maxX - plot.minX;
    const d = plot.maxZ - plot.minZ;
    const cx = (plot.minX + plot.maxX) / 2;
    const cz = (plot.minZ + plot.maxZ) / 2;
    // a mown footprint inside the string
    b.box(MOWN, w - 6, 0.02, d - 8, cx, y + 0.005, cz);
    // survey stakes every ~4 m and two strings around (instanced stakes: one draw call per plot)
    const stakes: { x: number; z: number }[] = [];
    const nx = Math.max(2, Math.round(w / 4));
    const nz = Math.max(2, Math.round(d / 4));
    for (let i = 0; i <= nx; i++) {
      const x = plot.minX + (w * i) / nx;
      stakes.push({ x, z: plot.minZ }, { x, z: plot.maxZ });
    }
    for (let i = 1; i < nz; i++) {
      const z = plot.minZ + (d * i) / nz;
      stakes.push({ x: plot.minX, z }, { x: plot.maxX, z });
    }
    const stakeGeo = new BoxGeometry(0.07, 0.75, 0.07);
    this.geometries.push(stakeGeo);
    const inst = new InstancedMesh(stakeGeo, toonMaterial(TIMBER), stakes.length);
    const m = new Matrix4();
    stakes.forEach((s, i) => inst.setMatrixAt(i, m.makeTranslation(s.x, y + 0.37, s.z)));
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.name = 'ComingSoon:stakes';
    this.group.add(inst);
    for (const h of [0.42, 0.68]) {
      b.box(STRING, w, 0.02, 0.02, cx, y + h, plot.minZ);
      b.box(STRING, w, 0.02, 0.02, cx, y + h, plot.maxZ);
      b.box(STRING, 0.02, 0.02, d, plot.minX, y + h, cz);
      b.box(STRING, 0.02, 0.02, d, plot.maxX, y + h, cz);
    }
    // little flags on the corner stakes
    for (const [x, z] of [
      [plot.minX, plot.minZ],
      [plot.maxX, plot.minZ],
      [plot.minX, plot.maxZ],
      [plot.maxX, plot.maxZ],
    ] as const)
      b.box(CORAL, 0.02, 0.16, 0.24, x, y + 0.66, z + 0.12);
    // its sign
    const s = plot.sign;
    const yaw = deg(s.yaw);
    b.box(TIMBER, 0.08, 1.1, 0.08, s.x, y + 0.55, s.z, yaw);
    const c = at(s, yaw, 0, 0);
    b.box(CREAM, 1.24, 0.62, 0.05, c.x, y + 1.2, c.z, yaw);
    const tex = this.texture(drawPlotSign, 512, 256);
    for (const side of [1, -1]) {
      const f = at(s, yaw, 0, side * 0.03);
      this.face(tex, 1.2, 0.6, f.x, y + 1.2, f.z, side > 0 ? yaw : yaw + Math.PI);
    }
    this.solid(s.x, s.z, 0.65, 0.1, yaw, 1.5);
  }

  /** Boxes the walker cannot pass through (the board, the signs, the barriers, the banner's posts) */
  collisionSolids(): Solid[] {
    return this.solids.map((s) => ({ ...s }));
  }

  interactTargets(feet: { x: number; z: number }): PickTarget[] {
    const out: PickTarget[] = [];
    for (const r of this.reads) {
      if (Math.hypot(r.x - feet.x, r.z - feet.z) > 9) continue;
      out.push({
        id: r.ref,
        kind: 'mailbox',
        label: r.label,
        shape: {
          kind: 'box',
          x: r.x,
          z: r.z,
          hx: r.hx,
          hz: r.hz,
          yaw: r.yaw,
          y0: TERRAIN_Y,
          y1: TERRAIN_Y + r.y1,
        },
        priority: 3,
        ref: r.ref,
        reach: 4,
      });
    }
    return out;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}

export function isComingSoonRef(ref: string): ref is ComingSoonRef {
  return ref === 'soon:board' || ref === 'soon:lot' || ref === 'soon:lane';
}
