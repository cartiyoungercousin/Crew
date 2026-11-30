// the detail of a room theme

import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshToonMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  SphereGeometry,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RoomTheme } from '@shared/roomStyle/themes';
import type { OfficeLayout } from '../deskLayout';
import { WALL_HEIGHT } from '../layout';
import { lampShadeMaterial, toonMaterial } from '../style/toon';
import { WAINSCOT_HEIGHT } from '../wallTrim';
import type { Glow, Part, PanelPart, SignPart, Tier } from './parts';
import { planShell, roomOutline, shellFactsOf, type OutlinePoint, type ShellPlan } from './plan';
import {
  acquireFloor,
  acquirePanelling,
  acquireWall,
  releaseSurface,
  type WallTexture,
} from './surfaceTextures';
import { surfacesFor } from './surfaceStyles';

// the room's own materials a theme repaints (room.ts owns them).
export interface ThemeTargets {
  wallA: MeshToonMaterial;
  wallB: MeshToonMaterial;
  floorTop: MeshToonMaterial | null;
  wainscot: MeshToonMaterial;
}

export interface Painted {
  floor: boolean;
  wallA: boolean;
  wallB: boolean;
}

export type DetailLevel = 0 | 1 | 2;

export function detailLevelFor(lightDetail: number): DetailLevel {
  return lightDetail >= 2 ? 2 : lightDetail >= 1 ? 1 : 0;
}

const MAGENTA = '#FF00FF';

export class ThemeDetail {
  readonly group = new Group();
  private readonly tiers: [Group, Group, Group] = [new Group(), new Group(), new Group()];
  private floorTex: Texture | null = null;
  private wallTex: { a: Texture | null; b: Texture | null } = { a: null, b: null };
  private panelTex: Texture | null = null;
  private owned: { geometries: BufferGeometry[]; materials: Material[]; textures: Texture[] } = {
    geometries: [],
    materials: [],
    textures: [],
  };
  private themeId = '';
  private level: DetailLevel = 2;
  private plan: ShellPlan | null = null;

  constructor(
    private readonly layout: OfficeLayout,
    private readonly targets: ThemeTargets,
  ) {
    this.group.name = 'ThemeDetail';
    this.group.add(...this.tiers);
    this.tiers[0].name = 'ThemeDetail:structure';
    this.tiers[1].name = 'ThemeDetail:dressing';
    this.tiers[2].name = 'ThemeDetail:fine';
  }

  get glows(): readonly Glow[] {
    return this.plan?.glows ?? [];
  }

  private outlinePts: readonly OutlinePoint[] | null = null;

  get outline(): readonly OutlinePoint[] {
    this.outlinePts ??= roomOutline(this.layout, this.plan);
    return this.outlinePts;
  }

  get partCount(): number {
    return this.plan?.parts.length ?? 0;
  }

  // Put a theme on the room: its surfaces, then its shell. Returns which surfaces it painted.
  setTheme(theme: RoomTheme): Painted {
    if (theme.id === this.themeId) return this.paintedNow;
    this.themeId = theme.id;
    const painted = this.paintSurfaces(theme);
    this.buildShell(theme);
    return painted;
  }

  private paintedNow: Painted = { floor: false, wallA: false, wallB: false };

  setDetail(level: DetailLevel): void {
    this.level = level;
    this.tiers[1].visible = level >= 1;
    this.tiers[2].visible = level >= 2;
  }

  private paintSurfaces(theme: RoomTheme): Painted {
    const s = surfacesFor(theme);
    const { width: W, depth: D } = this.layout;
    this.releaseSurfaces();
    const out: Painted = { floor: false, wallA: false, wallB: false };

    const floor = this.targets.floorTop;
    if (floor && s.floor !== 'kit' && s.floor !== 'boards') {
      const f = acquireFloor(s.floor, `${theme.id}`);
      f.texture.repeat.set(W / f.metres, D / f.metres);
      floor.map = f.texture;
      floor.color.set('#FFFFFF');
      floor.needsUpdate = true;
      this.floorTex = f.texture;
      out.floor = true;
    }
    const wall = (which: 'a' | 'b'): boolean => {
      const spec = which === 'a' ? s.wallA : s.wallB;
      if (spec === 'canvas') return false;
      const mat = which === 'a' ? this.targets.wallA : this.targets.wallB;
      const len = which === 'a' ? D : W;
      const t: WallTexture = acquireWall(spec, `${theme.id}|${which}`);
      t.texture.repeat.set(len / t.tileW, WALL_HEIGHT / t.tileH);
      mat.map = t.texture;
      mat.color.set('#FFFFFF');
      mat.needsUpdate = true;
      this.wallTex[which] = t.texture;
      return true;
    };
    out.wallA = wall('a');
    out.wallB = wall('b');
    if (s.panelling && s.panelling !== 'none') {
      const t = acquirePanelling(s.panelling, `${theme.id}`);
      this.panelTex = t.texture;
      this.panelTile = t;
    } else this.panelTile = null;
    // the kit's panelling tiles are shown only when the theme has no panelling of its own
    this.targets.wainscot.visible = s.panelling === null;
    this.paintedNow = out;
    return out;
  }

  private panelTile: WallTexture | null = null;

  private releaseSurfaces(): void {
    releaseSurface(this.floorTex);
    releaseSurface(this.wallTex.a);
    releaseSurface(this.wallTex.b);
    releaseSurface(this.panelTex);
    this.floorTex = this.panelTex = this.wallTex.a = this.wallTex.b = null;
  }

  private clearShell(): void {
    this.glowMats.clear();
    for (const t of this.tiers) {
      for (const child of [...t.children]) t.remove(child);
    }
    for (const g of this.owned.geometries) g.dispose();
    for (const m of this.owned.materials) m.dispose();
    for (const t of this.owned.textures) t.dispose();
    this.owned = { geometries: [], materials: [], textures: [] };
  }

  private buildShell(theme: RoomTheme): void {
    this.clearShell();
    const plan = planShell(theme, shellFactsOf(this.layout));
    this.plan = plan;
    this.outlinePts = null;
    const buckets = new Map<
      string,
      { tier: Tier; material: Material; geometries: BufferGeometry[]; receive: boolean }
    >();
    const add = (
      tier: Tier,
      key: string,
      material: Material,
      g: BufferGeometry,
      receive = true,
    ): void => {
      const id = `${tier}|${material.uuid}|${receive}`;
      let b = buckets.get(id);
      if (!b) {
        b = { tier, material, geometries: [], receive };
        buckets.set(id, b);
      }
      b.geometries.push(g);
      void key;
    };
    // Every plain colour shares ONE toon material and carries its colour in the vertices
    const plain = this.plainMaterial();
    const tint = new Color();
    const material = (key: string, g: BufferGeometry): { m: Material; receive: boolean } => {
      if (key === 'bulb') return { m: lampShadeMaterial(), receive: false };
      if (key.startsWith('glow:'))
        return { m: this.glowMaterial(plan.palette[key.slice(5)] ?? MAGENTA), receive: true };
      tint.set(plan.palette[key] ?? MAGENTA);
      const n = g.getAttribute('position').count;
      const rgb = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        rgb[i * 3] = tint.r;
        rgb[i * 3 + 1] = tint.g;
        rgb[i * 3 + 2] = tint.b;
      }
      g.setAttribute('color', new Float32BufferAttribute(rgb, 3));
      return { m: plain, receive: true };
    };
    for (const tagged of plan.parts) {
      const part = tagged.part;
      if (part.k === 'panel') {
        this.addPanel(part, tagged.tier);
        continue;
      }
      if (part.k === 'sign') {
        this.addSign(part, tagged.tier, plan);
        continue;
      }
      const g = geometryOf(part);
      const { m, receive } = material(part.m, g);
      add(tagged.tier, part.m, m, g, receive);
    }
    for (const b of buckets.values()) {
      const merged =
        b.geometries.length === 1 ? b.geometries[0]! : mergeGeometries(b.geometries, false);
      if (b.geometries.length > 1) for (const g of b.geometries) g.dispose();
      if (!merged) continue;
      const mesh = new Mesh(merged, b.material);
      mesh.castShadow = false;
      mesh.receiveShadow = b.receive;
      mesh.name = 'themeDetail';
      mesh.matrixAutoUpdate = false;
      mesh.userData.keep = true;
      this.tiers[b.tier].add(mesh);
      this.owned.geometries.push(merged);
    }
    this.setDetail(this.level);
  }

  private addPanel(part: PanelPart, tier: Tier): void {
    const tile = this.panelTile;
    if (!tile) return;
    const mat = this.panelMaterial(tile.texture);
    const len = part.to - part.from;
    const g = new BoxGeometry(
      part.wall === 'z0' ? len : 0.05,
      WAINSCOT_HEIGHT,
      part.wall === 'z0' ? 0.05 : len,
    );
    g.translate(
      part.wall === 'z0' ? (part.from + part.to) / 2 : 0.025,
      WAINSCOT_HEIGHT / 2,
      part.wall === 'z0' ? 0.025 : (part.from + part.to) / 2,
    );
    // u runs along the wall in tiles (continuous from run to run), v up the panelling
    const pos = g.getAttribute('position');
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const along = part.wall === 'z0' ? pos.getX(i) : pos.getZ(i);
      uv[i * 2] = along / tile.tileW;
      uv[i * 2 + 1] = pos.getY(i) / WAINSCOT_HEIGHT;
    }
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    const mesh = new Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.name = 'themePanelling';
    mesh.matrixAutoUpdate = false;
    mesh.userData.keep = true;
    this.tiers[tier].add(mesh);
    this.owned.geometries.push(g);
  }

  private lamp = 0;
  private readonly glowMats = new Map<string, MeshToonMaterial>();

  setLamp(level: number): void {
    this.lamp = level;
    for (const m of this.glowMats.values()) m.emissiveIntensity = level * 0.95;
  }

  private glowMaterial(hex: string): MeshToonMaterial {
    let m = this.glowMats.get(hex);
    if (!m) {
      m = toonMaterial(hex, { unique: true });
      m.emissive.set('#FFC27A');
      m.emissiveIntensity = this.lamp * 0.95;
      this.glowMats.set(hex, m);
      this.owned.materials.push(m);
    }
    return m;
  }

  private plainMat: MeshToonMaterial | null = null;
  private plainMaterial(): MeshToonMaterial {
    if (!this.plainMat) {
      this.plainMat = toonMaterial('#FFFFFF', { unique: true });
      this.plainMat.vertexColors = true;
      this.plainMat.needsUpdate = true;
    }
    return this.plainMat;
  }

  private panelMat: MeshToonMaterial | null = null;
  private panelMaterial(texture: Texture): MeshToonMaterial {
    if (!this.panelMat || this.panelMat.map !== texture) {
      this.panelMat?.dispose();
      this.panelMat = toonMaterial('#FFFFFF', { map: texture, unique: true });
      this.owned.materials.push(this.panelMat);
    }
    return this.panelMat;
  }

  private addSign(part: SignPart, tier: Tier, plan: ShellPlan): void {
    const tex = drawSign(part.key, plan.palette);
    if (!tex) return;
    this.owned.textures.push(tex);
    const mat = toonMaterial('#FFFFFF', { map: tex, unique: true });
    this.owned.materials.push(mat);
    const g = new PlaneGeometry(part.w, part.h);
    const mesh = new Mesh(g, mat);
    // flat on the z = 0 wall, a hair in front of its frame
    mesh.position.set(part.along, part.y, 0.03);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.userData.keep = true;
    this.tiers[tier].add(mesh);
    this.owned.geometries.push(g);
    const frame = toonMaterial(plan.palette.woodDark ?? '#6A4A2B');
    const fw = 0.045;
    const bits: [number, number, number, number][] = [
      [part.along, part.y + part.h / 2 + fw / 2, part.w + fw * 2, fw],
      [part.along, part.y - part.h / 2 - fw / 2, part.w + fw * 2, fw],
      [part.along - part.w / 2 - fw / 2, part.y, fw, part.h],
      [part.along + part.w / 2 + fw / 2, part.y, fw, part.h],
    ];
    for (const [x, y, w, h] of bits) {
      const fg = new BoxGeometry(w, h, 0.03);
      fg.translate(x, y, 0.015);
      const fm = new Mesh(fg, frame);
      fm.matrixAutoUpdate = false;
      fm.receiveShadow = true;
      fm.userData.keep = true;
      this.tiers[tier].add(fm);
      this.owned.geometries.push(fg);
    }
  }

  dispose(): void {
    this.clearShell();
    this.releaseSurfaces();
    this.panelMat?.dispose();
    this.panelMat = null;
    this.plainMat?.dispose();
    this.plainMat = null;
    this.group.removeFromParent();
  }
}

const euler = new Euler();
const matrix = new Matrix4();

function geometryOf(part: Exclude<Part, PanelPart | SignPart>): BufferGeometry {
  if (part.k === 'box') {
    const g = new BoxGeometry(part.w, part.h, part.d);
    if (part.rx || part.ry || part.rz)
      g.applyMatrix4(
        matrix.makeRotationFromEuler(euler.set(part.rx ?? 0, part.ry ?? 0, part.rz ?? 0, 'XYZ')),
      );
    g.translate(part.x, part.y, part.z);
    return g;
  }
  if (part.k === 'cyl') {
    const g = new CylinderGeometry(part.r0, part.r1, part.h, part.seg);
    if (part.spin) g.rotateY(part.spin);
    if (part.axis === 'x') g.rotateZ(-Math.PI / 2);
    else if (part.axis === 'z') g.rotateX(Math.PI / 2);
    g.translate(part.x, part.y, part.z);
    return g;
  }
  const g = new SphereGeometry(1, 10, 7);
  g.applyMatrix4(matrix.makeScale(part.rx, part.ry, part.rz));
  g.translate(part.x, part.y, part.z);
  return g;
}

function drawSign(key: string, palette: Record<string, string>): CanvasTexture | null {
  if (key !== 'menu') return null;
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 380;
  const g = c.getContext('2d');
  if (!g) return null;
  const board = g.createLinearGradient(0, 0, 640, 380);
  board.addColorStop(0, '#2F3A36');
  board.addColorStop(1, '#25302D');
  g.fillStyle = board;
  g.fillRect(0, 0, 640, 380);
  // a ghost of old chalk where it was wiped
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(230,236,228,${0.012 + (i % 5) * 0.004})`;
    g.beginPath();
    g.ellipse(
      ((i * 97) % 640) + 20,
      ((i * 53) % 380) + 10,
      70 + (i % 4) * 20,
      22 + (i % 3) * 10,
      ((i % 7) - 3) * 0.12,
      0,
      Math.PI * 2,
    );
    g.fill();
  }
  const chalk = 'rgba(244,240,226,0.92)';
  const warm = palette.bloomGold ?? '#F2D26B';
  g.textBaseline = 'alphabetic';
  g.fillStyle = warm;
  g.font = '700 54px "Nunito Variable", "Nunito", system-ui, sans-serif';
  g.fillText('Menu', 36, 74);
  // a cup with steam, in chalk
  g.strokeStyle = chalk;
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(500, 40);
  g.lineTo(512, 100);
  g.quadraticCurveTo(540, 116, 568, 100);
  g.lineTo(580, 40);
  g.closePath();
  g.stroke();
  g.beginPath();
  g.arc(582, 64, 14, -1.2, 1.2);
  g.stroke();
  for (const x of [520, 540, 560]) {
    g.beginPath();
    g.moveTo(x, 28);
    g.bezierCurveTo(x - 10, 14, x + 10, 4, x, -8);
    g.stroke();
  }
  g.strokeStyle = 'rgba(244,240,226,0.5)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(36, 96);
  g.lineTo(470, 98);
  g.stroke();
  const rows: [string, string][] = [
    ['Espresso', '3'],
    ['Flat white', '4'],
    ['Cold brew', '4'],
    ['Chai', '4'],
    ['Pastry of the day', '3'],
  ];
  g.font = '600 38px "Nunito Variable", "Nunito", system-ui, sans-serif';
  rows.forEach(([name, price], i) => {
    const y = 150 + i * 56;
    g.fillStyle = chalk;
    g.fillText(name, 40, y);
    g.fillStyle = warm;
    g.fillText(price, 560, y);
    g.fillStyle = 'rgba(244,240,226,0.35)';
    for (let x = 40 + g.measureText(name).width + 14; x < 540; x += 12) g.fillRect(x, y - 6, 4, 3);
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
