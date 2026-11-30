// The parts of a room level that are not shop items

import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
  Texture,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hasGoldPlate, hasLoft, type LightMood, type WindowView } from '@shared/roomStyle/levels';
import type { TimeOfDayName } from '../../../shared/theme/sceneTokens';
import { WALL_HEIGHT } from '../layout';
import { toonMaterial } from '../style/toon';
import { box } from '../furniture';
import { loftRect } from '../decorSlots';
import type { OfficeLayout } from '../deskLayout';
import { WINDOW_WIDTH, WINDOW_Y0, WINDOW_Y1, wallTrim } from '../wallTrim';

const GOLD = '#D9A93A';
const GOLD_DARK = '#9C7420';

export interface ExtrasStyle {
  level: number;
  view: WindowView;
  mood: LightMood;
}

type Period = TimeOfDayName;

const SKY: Record<Period, [string, string, string]> = {
  morning: ['#BFE3F5', '#FBE3D0', '#FFD9C2'],
  day: ['#A9D8F7', '#D6EEFB', '#F6EFE0'],
  golden: ['#F7B98A', '#FFD3A1', '#FFE9C7'],
  night: ['#1F2547', '#2B3566', '#4A4F80'],
};
const CLOUD: Record<Period, { color: string; alpha: number }> = {
  morning: { color: '#FFF4EA', alpha: 0.9 },
  day: { color: '#FFFFFF', alpha: 0.95 },
  golden: { color: '#FFE6CF', alpha: 0.9 },
  night: { color: '#5A6699', alpha: 0.5 },
};

const VIEW_W = 280;
const VIEW_H = 240;

/** A tiny seeded generator so a painting looks the same every time */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function sky(g: CanvasRenderingContext2D, period: Period, horizon: number): void {
  const [top, mid, low] = SKY[period];
  const grad = g.createLinearGradient(0, 0, 0, VIEW_H * horizon);
  grad.addColorStop(0, top);
  grad.addColorStop(0.6, mid);
  grad.addColorStop(1, low);
  g.fillStyle = grad;
  g.fillRect(0, 0, VIEW_W, VIEW_H);
}

function stars(g: CanvasRenderingContext2D, seed: number, maxY: number): void {
  const r = rng(seed);
  g.fillStyle = '#FFF6D8';
  for (let i = 0; i < 28; i++) g.fillRect(r() * VIEW_W, r() * maxY, 1.5, 1.5);
}

function paintCity(g: CanvasRenderingContext2D, period: Period): void {
  sky(g, period, 1);
  const night = period === 'night';
  if (night) stars(g, 7, VIEW_H * 0.4);
  const layers: [string, number, number, number][] = [
    [night ? '#2A2F55' : '#B7C4D6', 0.34, 18, 31],
    [night ? '#1B2042' : '#8798B2', 0.5, 22, 17],
    [night ? '#12162F' : '#5E6F8C', 0.66, 26, 5],
  ];
  for (const [color, top, w, seed] of layers) {
    const r = rng(seed);
    g.fillStyle = color;
    for (let x = -4; x < VIEW_W;) {
      const bw = w + r() * w * 0.9;
      const bh = VIEW_H * (1 - top) * (0.45 + r() * 0.55);
      g.fillRect(x, VIEW_H - bh, bw, bh);
      if (night && top > 0.45) {
        g.fillStyle = '#FFE08A';
        for (let wy = VIEW_H - bh + 6; wy < VIEW_H - 4; wy += 9)
          for (let wx = x + 4; wx < x + bw - 4; wx += 8) if (r() > 0.55) g.fillRect(wx, wy, 3, 4);
        g.fillStyle = color;
      }
      x += bw + 2 + r() * 3;
    }
  }
}

function paintForest(g: CanvasRenderingContext2D, period: Period): void {
  sky(g, period, 0.8);
  const night = period === 'night';
  if (night) stars(g, 11, VIEW_H * 0.35);
  const hills = night ? ['#26324A', '#1C2740'] : ['#B9D6B0', '#9CC7A8'];
  hills.forEach((c, i) => {
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(0, VIEW_H);
    for (let x = 0; x <= VIEW_W; x += 10)
      g.lineTo(x, VIEW_H * (0.55 + i * 0.1) + Math.sin(x / (38 - i * 9) + i * 2) * 14);
    g.lineTo(VIEW_W, VIEW_H);
    g.closePath();
    g.fill();
  });
  const pine = night ? ['#1B3A33', '#12302B'] : ['#5FA873', '#3F8458'];
  [0.7, 0.82].forEach((row, i) => {
    const r = rng(5 + i * 9);
    g.fillStyle = pine[i] ?? '#3F8458';
    for (let x = 4; x < VIEW_W; x += 16 + r() * 14) {
      const h = 34 + r() * 30 + i * 12;
      const w = 12 + r() * 8 + i * 4;
      const base = VIEW_H * row + 20;
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.moveTo(x, base - h + k * (h * 0.22));
        g.lineTo(x - w * (0.55 + k * 0.2), base - h * 0.45 + k * (h * 0.22));
        g.lineTo(x + w * (0.55 + k * 0.2), base - h * 0.45 + k * (h * 0.22));
        g.closePath();
        g.fill();
      }
      g.fillRect(x - 1.5, base - h * 0.2, 3, h * 0.25);
    }
  });
}

function paintSea(g: CanvasRenderingContext2D, period: Period): void {
  const night = period === 'night';
  sky(g, period, 0.52);
  if (night) stars(g, 3, VIEW_H * 0.4);
  const horizon = VIEW_H * 0.52;
  // the sun or the moon with a soft halo
  const sx = VIEW_W * 0.68;
  const sy = horizon - (period === 'golden' ? 12 : night ? 48 : 52);
  const halo = g.createRadialGradient(sx, sy, 2, sx, sy, 46);
  halo.addColorStop(0, night ? 'rgba(255,246,216,0.55)' : 'rgba(255,240,200,0.7)');
  halo.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = halo;
  g.fillRect(sx - 50, sy - 50, 100, 100);
  g.fillStyle = night ? '#FFF6D8' : period === 'golden' ? '#FFD27A' : '#FFF3C4';
  g.beginPath();
  g.arc(sx, sy, night ? 9 : 12, 0, Math.PI * 2);
  g.fill();
  // the sea in bands, lighter toward the horizon
  const water = g.createLinearGradient(0, horizon, 0, VIEW_H);
  const deep = night
    ? ['#2C4066', '#1B2A4A']
    : period === 'golden'
      ? ['#F2A98A', '#5F86A8']
      : ['#8CCBDB', '#3F86AB'];
  water.addColorStop(0, deep[0] ?? '#8CCBDB');
  water.addColorStop(1, deep[1] ?? '#3F86AB');
  g.fillStyle = water;
  g.fillRect(0, horizon, VIEW_W, VIEW_H - horizon);
  // sparkle strokes under the sun
  const r = rng(21);
  g.strokeStyle = night ? 'rgba(255,246,216,0.5)' : 'rgba(255,255,255,0.7)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 26; i++) {
    const y = horizon + 6 + r() * (VIEW_H - horizon - 10);
    const spread = 10 + (y - horizon) * 0.5;
    const x = sx + (r() - 0.5) * spread * 2;
    g.beginPath();
    g.moveTo(x - 5 - r() * 6, y);
    g.lineTo(x + 5 + r() * 6, y);
    g.stroke();
  }
  // a far sail
  g.fillStyle = night ? '#C9CCE0' : '#FFFFFF';
  g.beginPath();
  g.moveTo(VIEW_W * 0.25, horizon - 1);
  g.lineTo(VIEW_W * 0.25 + 12, horizon - 1);
  g.lineTo(VIEW_W * 0.25 + 5, horizon - 18);
  g.closePath();
  g.fill();
}

const PAINTERS: Record<
  Exclude<WindowView, 'none'>,
  (g: CanvasRenderingContext2D, p: Period) => void
> = {
  city: paintCity,
  forest: paintForest,
  sea: paintSea,
};

function paintedTexture(view: Exclude<WindowView, 'none'>, period: Period): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
  const g = canvas.getContext('2d');
  if (g) PAINTERS[view](g, period);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

// A strip of soft clouds that tiles sideways (so its offset can drift forever).
function cloudTexture(period: Period): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  if (g) {
    const { color, alpha } = CLOUD[period];
    g.fillStyle = color;
    g.globalAlpha = alpha;
    const r = rng(77);
    for (let i = 0; i < 5; i++) {
      const cx = (i + 0.3 + r() * 0.4) * (512 / 5);
      const cy = 24 + r() * 44;
      const w = 54 + r() * 40;
      for (const [dx, dy, k] of [
        [0, 0, 1],
        [-w * 0.35, 5, 0.7],
        [w * 0.38, 4, 0.75],
        [w * 0.08, -7, 0.65],
      ] as const) {
        g.beginPath();
        g.ellipse(cx + dx, cy + dy, w * 0.42 * k, 11 * k + 3, 0, 0, Math.PI * 2);
        g.fill();
        // wrap around the seam
        g.beginPath();
        g.ellipse(cx + dx - 512, cy + dy, w * 0.42 * k, 11 * k + 3, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  return tex;
}

export class RoomExtras {
  readonly group = new Group();
  private layout: OfficeLayout | null = null;
  private style: ExtrasStyle = { level: 1, view: 'none', mood: 'default' };
  private roomName = '';
  private period: Period = 'day';
  private readonly textures = new Map<string, Texture>();
  private views = new Group();
  private clouds: { texture: Texture; material: MeshBasicMaterial } | null = null;
  private mood = new Group();
  private trim = new Group();
  private loft = new Group();
  private plate = new Group();
  private twinkle: { a: MeshBasicMaterial; b: MeshBasicMaterial } | null = null;
  private readonly owned = new Map<Group, { dispose(): void }[]>();
  onChange: (() => void) | null = null;

  constructor() {
    this.group.name = 'RoomExtras';
    this.group.add(this.views, this.mood, this.trim, this.loft, this.plate);
  }

  setLayout(layout: OfficeLayout): void {
    this.layout = layout;
    this.rebuild();
  }

  setRoomName(name: string): void {
    if (name === this.roomName) return;
    this.roomName = name;
    if (hasGoldPlate(this.style.level)) this.rebuildPlate();
  }

  apply(style: ExtrasStyle): void {
    const before = this.style;
    this.style = { ...style };
    if (before.view !== style.view || before.level !== style.level) this.rebuildViews();
    if (before.mood !== style.mood) this.rebuildMood();
    if (hasGoldPlate(before.level) !== hasGoldPlate(style.level)) {
      this.rebuildTrim();
      this.rebuildPlate();
    }
    if (hasLoft(before.level) !== hasLoft(style.level)) this.rebuildLoft();
    this.onChange?.();
  }

  setPeriod(period: Period): void {
    if (period === this.period) return;
    this.period = period;
    if (this.style.view !== 'none') this.rebuildViews();
    if (this.style.mood !== 'default') this.rebuildMood();
  }

  get warmth(): number {
    return this.style.mood === 'warm' ? 1 : 0;
  }

  private rebuild(): void {
    this.rebuildViews();
    this.rebuildMood();
    this.rebuildTrim();
    this.rebuildPlate();
    this.rebuildLoft();
  }

  private own(group: Group, ...things: { dispose(): void }[]): void {
    const list = this.owned.get(group) ?? [];
    list.push(...things);
    this.owned.set(group, list);
  }

  private clear(group: Group): void {
    for (const thing of this.owned.get(group) ?? []) thing.dispose();
    this.owned.delete(group);
    for (const child of [...group.children]) {
      group.remove(child);
      child.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh || (o as LineSegments).isLineSegments) {
          const g = m.geometry as BufferGeometry | undefined;
          if (g && g.userData.extras) g.dispose();
        }
      });
    }
  }

  private texture(key: string, make: () => Texture): Texture {
    let t = this.textures.get(key);
    if (!t) {
      t = make();
      this.textures.set(key, t);
    }
    return t;
  }

  private rebuildViews(): void {
    this.clear(this.views);
    this.clouds = null;
    const layout = this.layout;
    const view = this.style.view;
    if (!layout || view === 'none' || this.style.level < 4) return;
    const map = this.texture(`${view}|${this.period}`, () => paintedTexture(view, this.period));
    const cloudMap = this.texture(`cloud|${this.period}`, () => cloudTexture(this.period));
    const material = new MeshBasicMaterial({ map, toneMapped: false });
    const cloudMaterial = new MeshBasicMaterial({
      map: cloudMap,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.own(this.views, material, cloudMaterial);
    const w = WINDOW_WIDTH;
    const h = WINDOW_Y1 - WINDOW_Y0;
    for (const zc of layout.windows) {
      // a hair in front of the glass pane (x = -0.03), behind the frame bars: seen only through the
      // openings
      const painting = new Mesh(new PlaneGeometry(w, h), material);
      painting.rotation.y = Math.PI / 2;
      painting.position.set(-0.02, (WINDOW_Y0 + WINDOW_Y1) / 2, zc);
      painting.userData.noAO = true;
      painting.userData.extras = true;
      painting.geometry.userData.extras = true;
      const cloud = new Mesh(new PlaneGeometry(w, h * 0.6), cloudMaterial);
      cloud.rotation.y = Math.PI / 2;
      cloud.position.set(-0.019, WINDOW_Y1 - h * 0.3, zc);
      cloud.renderOrder = 2;
      cloud.userData.noAO = true;
      cloud.geometry.userData.extras = true;
      this.views.add(painting, cloud);
    }
    this.clouds = { texture: cloudMap, material: cloudMaterial };
  }

  private rebuildMood(): void {
    this.clear(this.mood);
    this.twinkle = null;
    const layout = this.layout;
    const mood = this.style.mood;
    if (!layout || this.style.level < 7) return;
    if (mood === 'fairy') this.buildFairyLights(layout);
    else if (mood === 'neon') this.buildNeon(layout);
  }

  private buildFairyLights(layout: OfficeLayout): void {
    const bulbA: BufferGeometry[] = [];
    const bulbB: BufferGeometry[] = [];
    const wire: number[] = [];
    const sphere = new SphereGeometry(0.024, 6, 5);
    const m = new Matrix4();
    let n = 0;
    const swag = (x0: number, z0: number, x1: number, z1: number): void => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const count = Math.max(6, Math.round(len / 0.12));
      let prev: [number, number, number] | null = null;
      for (let i = 0; i <= count; i++) {
        const u = i / count;
        const x = x0 + (x1 - x0) * u;
        const z = z0 + (z1 - z0) * u;
        const y = WALL_HEIGHT - 0.2 - 0.16 * 4 * u * (1 - u);
        if (prev) wire.push(prev[0], prev[1], prev[2], x, y, z);
        prev = [x, y, z];
        if (i % 2 === 1) {
          const g = sphere.clone();
          g.applyMatrix4(m.makeTranslation(x, y - 0.03, z));
          (n++ % 2 === 0 ? bulbA : bulbB).push(g);
        }
      }
    };
    const SEG = 1.5;
    // along the left wall (x = 0.06) and the right wall (z = 0.06, from the door to the end)
    for (let z = 0.4; z + SEG <= layout.depth - 0.2; z += SEG) swag(0.07, z, 0.07, z + SEG);
    const from = layout.door.x + layout.door.w / 2 + 0.5;
    for (let x = from; x + SEG <= layout.width - 0.2; x += SEG) swag(x, 0.07, x + SEG, 0.07);
    sphere.dispose();
    const a = new MeshBasicMaterial({ color: new Color('#FFD98A'), toneMapped: false });
    const b = new MeshBasicMaterial({ color: new Color('#FFB487'), toneMapped: false });
    this.own(this.mood, a, b);
    for (const [geos, material] of [
      [bulbA, a],
      [bulbB, b],
    ] as const) {
      const merged = geos.length > 0 ? mergeGeometries(geos, false) : null;
      for (const g of geos) g.dispose();
      if (!merged) continue;
      merged.userData.extras = true;
      const mesh = new Mesh(merged, material);
      mesh.userData.noAO = true;
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      this.mood.add(mesh);
    }
    const lines = new BufferGeometry();
    lines.setAttribute('position', new Float32BufferAttribute(wire, 3));
    lines.userData.extras = true;
    const line = new LineSegments(lines, new LineBasicMaterial({ color: '#6B5648' }));
    line.frustumCulled = false;
    this.own(this.mood, line.material as Material);
    this.mood.add(line);
    this.twinkle = { a, b };
  }

  private buildNeon(layout: OfficeLayout): void {
    const color = '#FF8FA8';
    const glow = new MeshBasicMaterial({
      color: new Color(color).multiplyScalar(1.7),
      toneMapped: false,
    });
    const halo = new MeshBasicMaterial({
      color: new Color(color),
      transparent: true,
      opacity: 0.1,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.own(this.mood, glow, halo);
    const y = WALL_HEIGHT - 0.24;
    const from = layout.door.x + layout.door.w / 2 + 0.6;
    const strips: [number, number, number, number, boolean][] = [
      // x0, z0, length, _, alongX
      [from, 0.06, layout.width - 0.4 - from, 0, true],
      [0.06, 0.4, layout.depth - 0.8, 0, false],
    ];
    for (const [x, z, len, , alongX] of strips) {
      const geo = new PlaneGeometry(len, 0.035);
      geo.userData.extras = true;
      const strip = new Mesh(geo, glow);
      const cx = alongX ? x + len / 2 : x;
      const cz = alongX ? z : z + len / 2;
      strip.position.set(cx, y, cz);
      if (alongX) strip.rotation.y = 0;
      else strip.rotation.y = Math.PI / 2;
      // the plane faces +z (along x) or +x (along z)
      strip.userData.noAO = true;
      const haloGeo = new PlaneGeometry(len, 0.3);
      haloGeo.userData.extras = true;
      const soft = new Mesh(haloGeo, halo);
      soft.position.copy(strip.position);
      soft.position.y -= 0.14;
      soft.rotation.y = strip.rotation.y;
      soft.renderOrder = 3;
      soft.userData.noAO = true;
      this.mood.add(strip, soft);
    }
  }

  private rebuildTrim(): void {
    this.clear(this.trim);
    const layout = this.layout;
    if (!layout || !hasGoldPlate(this.style.level)) return;
    const gold = toonMaterial(GOLD);
    // a gold line on top of the rail (never across the doorway
    for (const seg of wallTrim(layout)) {
      if (seg.kind !== 'rail') continue;
      const len = seg.to - seg.from;
      const mid = (seg.from + seg.to) / 2;
      if (seg.wall === 'z0')
        box(
          this.trim,
          len,
          0.016,
          seg.depth + 0.012,
          gold,
          mid,
          seg.y1 + 0.008,
          (seg.depth + 0.012) / 2,
        ).castShadow = false;
      else
        box(
          this.trim,
          seg.depth + 0.012,
          0.016,
          len,
          gold,
          (seg.depth + 0.012) / 2,
          seg.y1 + 0.008,
          mid,
        ).castShadow = false;
    }
    const top = WALL_HEIGHT + 0.04;
    box(
      this.trim,
      layout.width,
      0.03,
      0.19,
      gold,
      layout.width / 2,
      top + 0.015,
      -0.055,
    ).castShadow = false;
    box(
      this.trim,
      0.19,
      0.03,
      layout.depth,
      gold,
      -0.055,
      top + 0.015,
      layout.depth / 2,
    ).castShadow = false;
  }

  private rebuildPlate(): void {
    this.clear(this.plate);
    if (!hasGoldPlate(this.style.level) || !this.layout) return;
    const w = 0.96;
    const h = 0.24;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const g = canvas.getContext('2d');
    if (g) {
      const grad = g.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0, '#F3D27A');
      grad.addColorStop(0.5, '#D9A93A');
      grad.addColorStop(1, '#B98A26');
      g.fillStyle = grad;
      g.fillRect(0, 0, 512, 128);
      g.strokeStyle = '#8A641B';
      g.lineWidth = 5;
      g.strokeRect(10, 10, 492, 108);
      g.strokeStyle = 'rgba(255,240,190,0.7)';
      g.lineWidth = 2;
      g.strokeRect(16, 16, 480, 96);
      let name = this.roomName.trim() || 'Office';
      g.fillStyle = '#5A3E0E';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let size = 54;
      g.font = `700 ${size}px "Figtree Variable", "Figtree", sans-serif`;
      while (g.measureText(name).width > 440 && size > 26) {
        size -= 2;
        g.font = `700 ${size}px "Figtree Variable", "Figtree", sans-serif`;
      }
      if (g.measureText(name).width > 440) name = `${name.slice(0, 22)}...`;
      g.fillText(name, 256, 66);
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const face = new MeshBasicMaterial({ map });
    this.own(this.plate, face, map);
    const geo = new PlaneGeometry(w, h);
    geo.userData.extras = true;
    const plate = new Mesh(geo, face);
    // on the right wall, above the pictures (the wall slots stop at 1.95)
    plate.position.set(3.5, 2.2, 0.045);
    plate.userData.noAO = true;
    const frame = box(this.plate, w + 0.05, h + 0.05, 0.03, GOLD_DARK, 3.5, 2.2, 0.025);
    frame.castShadow = false;
    this.plate.add(plate);
  }

  private rebuildLoft(): void {
    this.clear(this.loft);
    const layout = this.layout;
    if (!layout || !hasLoft(this.style.level)) return;
    const r = loftRect(layout);
    const wood = toonMaterial('#C99A68');
    const dark = toonMaterial('#8A6644');
    const cream = toonMaterial('#EFE6D2');
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    const w = r.maxX - r.minX;
    const d = r.maxZ - r.minZ;
    const H = 0.5;
    // the deck on four posts, a cream rug and a low pouf on it, a rail on the two outer sides,
    // three steps up
    const deck = box(this.loft, w, 0.1, d, wood, cx, H, cz);
    deck.castShadow = true;
    for (const [px, pz] of [
      [r.minX + 0.12, r.minZ + 0.12],
      [r.maxX - 0.12, r.minZ + 0.12],
      [r.minX + 0.12, r.maxZ - 0.12],
      [r.maxX - 0.12, r.maxZ - 0.12],
    ] as const)
      box(this.loft, 0.12, H, 0.12, dark, px, H / 2, pz);
    box(this.loft, w - 0.5, 0.02, d - 0.5, cream, cx, H + 0.06, cz).castShadow = false;
    box(this.loft, 0.5, 0.26, 0.5, toonMaterial('#7A8FA6'), cx + w * 0.18, H + 0.18, cz - d * 0.1);
    box(this.loft, 0.5, 0.26, 0.5, toonMaterial('#C97A5D'), cx - w * 0.12, H + 0.18, cz + d * 0.12);
    // rail on the east side and the south side (the sides the camera sees the room from are left
    // open)
    const railY = H + 0.5;
    box(this.loft, 0.05, 0.05, d, dark, r.maxX - 0.025, railY, cz);
    box(this.loft, w, 0.05, 0.05, dark, cx, railY, r.maxZ - 0.025);
    for (let k = 0; k <= 4; k++) {
      box(
        this.loft,
        0.035,
        0.45,
        0.035,
        dark,
        r.maxX - 0.03,
        H + 0.3,
        r.minZ + 0.1 + (k * (d - 0.2)) / 4,
      );
      box(
        this.loft,
        0.035,
        0.45,
        0.035,
        dark,
        r.minX + 0.1 + (k * (w - 0.2)) / 4,
        H + 0.3,
        r.maxZ - 0.03,
      );
    }
    // three steps up on the north side
    for (let k = 0; k < 3; k++)
      box(
        this.loft,
        0.9,
        0.1,
        0.32,
        wood,
        cx - w * 0.28,
        0.1 + k * 0.16,
        r.minZ - 0.18 - (2 - k) * 0.3,
      );
  }

  update(t: number, reducedMotion: boolean): void {
    if (this.clouds && !reducedMotion) this.clouds.texture.offset.x = (t * 0.004) % 1;
    if (this.twinkle && !reducedMotion) {
      const k = 1.1 + 0.5 * Math.sin(t * 2.1);
      const k2 = 1.1 + 0.5 * Math.sin(t * 2.1 + Math.PI);
      this.twinkle.a.color.set('#FFD98A').multiplyScalar(k);
      this.twinkle.b.color.set('#FFB487').multiplyScalar(k2);
    }
  }

  get animating(): boolean {
    return this.clouds !== null || this.twinkle !== null;
  }

  dispose(): void {
    for (const g of [this.views, this.mood, this.trim, this.loft, this.plate]) this.clear(g);
    for (const t of this.textures.values()) t.dispose();
    this.textures.clear();
    this.group.removeFromParent();
  }
}
