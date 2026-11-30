import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import type { RoomTheme } from '@shared/roomStyle/themes';
import { doorLook, type DoorLook } from '@shared/roomStyle/doorLook';
import { fitText, type DoorLabels, type DoorSide } from '@shared/roomRow';
import { sideDoorPlacements, type SideDoorPlacement } from './decorSlots';
import type { OfficeLayout } from './deskLayout';
import { disposeObject } from './furniture';
import { toonMaterial } from './style/toon';
import { DOOR_HEIGHT } from './wallTrim';

const FONT = '"Figtree Variable", Figtree, "Segoe UI", system-ui, sans-serif';
const LEAF_W = 0.9;
const LEAF_H = DOOR_HEIGHT - 0.03;
const LEAF_T = 0.05;
const LEAF_INSET = 0.04;
// The leaf swings this far into the room when fully open.
export const DOOR_OPEN_ANGLE = (78 * Math.PI) / 180;
// The leaf stands this far open while the pointer is on the door.
const AJAR = 0.1;
const SIGN_H = 0.27;
const SIGN_Y = DOOR_HEIGHT + 0.075 + 0.04 + SIGN_H / 2 + 0.02;
const SIGN_PX_PER_M = 520;
// The open/close easing rate (per second).
const OPEN_RATE = 13;

const sharedGeo = new Map<string, BoxGeometry>();
function boxGeo(w: number, h: number, d: number): BoxGeometry {
  const key = `${w}|${h}|${d}`;
  let g = sharedGeo.get(key);
  if (!g) {
    g = new BoxGeometry(w, h, d);
    g.userData.crewKeep = true;
    sharedGeo.set(key, g);
  }
  return g;
}

interface DoorUnit {
  side: DoorSide;
  placement: SideDoorPlacement;
  root: Group;
  pivot: Group;
  leaf: MeshToonMaterial;
  inset: MeshToonMaterial;
  handle: MeshToonMaterial;
  plate: MeshToonMaterial;
  edge: MeshToonMaterial;
  doorway: MeshBasicMaterial;
  signMap: CanvasTexture;
  signCanvas: HTMLCanvasElement;
  hit: Mesh;
  label: string;
  look: DoorLook;
  swing: 1 | -1;
  open: number;
  hover: boolean;
  held: boolean;
  driven: number | null;
}

function part(
  parent: Object3D,
  w: number,
  h: number,
  d: number,
  material: Material,
  x: number,
  y: number,
  z: number,
): Mesh {
  const m = new Mesh(boxGeo(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export class SideDoors {
  readonly group = new Group();
  private units = new Map<DoorSide, DoorUnit>();
  private labels: DoorLabels = { left: null, right: null };
  private theme: RoomTheme | null = null;
  private moving = false;
  private fontsHooked = false;

  constructor() {
    this.group.name = 'SideDoors';
  }

  setLayout(layout: OfficeLayout): void {
    this.clear();
    if (layout.sideDoors.length === 0) return;
    const placements = sideDoorPlacements(layout);
    for (const opening of layout.sideDoors) {
      const placement = placements.find((p) => p.slot.side === opening.side);
      if (placement) this.build(placement);
    }
    this.applyTheme();
    this.paintAllSigns();
    this.hookFonts();
  }

  has(side: DoorSide): boolean {
    return this.units.has(side);
  }

  setTheme(theme: RoomTheme): void {
    this.theme = theme;
    this.applyTheme();
    this.paintAllSigns();
  }

  setLabels(labels: DoorLabels): void {
    this.labels = labels;
    this.paintAllSigns();
  }

  setHover(side: DoorSide | null): boolean {
    let changed = false;
    for (const unit of this.units.values()) {
      const on = unit.side === side;
      if (unit.hover !== on) {
        unit.hover = on;
        changed = true;
        this.paintLook(unit);
      }
    }
    if (changed) this.moving = true;
    return changed;
  }

  hold(side: DoorSide, open: boolean): void {
    const unit = this.units.get(side);
    if (!unit || unit.held === open) return;
    unit.held = open;
    this.moving = true;
  }

  drive(side: DoorSide, amount: number | null): void {
    const unit = this.units.get(side);
    if (!unit) return;
    unit.driven = amount;
    this.moving = true;
  }

  openness(side: DoorSide): number {
    return this.units.get(side)?.open ?? 0;
  }

  get animating(): boolean {
    return this.moving;
  }

  update(dt: number, reducedMotion: boolean): void {
    if (!this.moving) return;
    let any = false;
    const k = reducedMotion ? 1 : 1 - Math.exp(-OPEN_RATE * dt);
    for (const unit of this.units.values()) {
      const target =
        unit.driven !== null
          ? unit.driven
          : unit.held
            ? 1
            : unit.hover && !reducedMotion
              ? AJAR
              : 0;
      const next = unit.open + (target - unit.open) * k;
      unit.open = Math.abs(target - next) < 0.002 ? target : next;
      if (unit.open !== target) any = true;
      unit.pivot.rotation.y = -unit.swing * unit.open * DOOR_OPEN_ANGLE;
    }
    this.moving = any;
  }

  hitTargets(): Object3D[] {
    return [...this.units.values()].map((u) => u.hit);
  }

  sideOf(object: Object3D | null): DoorSide | null {
    const side = object?.userData.sideDoor;
    return side === 'left' || side === 'right' ? side : null;
  }

  // Where the hover tooltip hangs: above the sign.
  anchor(side: DoorSide, out: Vector3): boolean {
    const unit = this.units.get(side);
    if (!unit) return false;
    const p = unit.placement;
    return p.slot.wall === 'z0'
      ? !!out.set(p.along, SIGN_Y + SIGN_H / 2 + 0.12, 0.05)
      : !!out.set(0.05, SIGN_Y + SIGN_H / 2 + 0.12, p.along);
  }

  focusPoint(side: DoorSide, out: Vector3): boolean {
    const unit = this.units.get(side);
    if (!unit) return false;
    const p = unit.placement;
    return p.slot.wall === 'z0' ? !!out.set(p.along, 1.0, 0.4) : !!out.set(0.4, 1.0, p.along);
  }

  placementOf(side: DoorSide): SideDoorPlacement | null {
    return this.units.get(side)?.placement ?? null;
  }

  dispose(): void {
    this.clear();
    this.group.removeFromParent();
  }

  private clear(): void {
    for (const unit of this.units.values()) {
      unit.signMap.dispose();
      unit.hit.geometry.dispose();
      disposeObject(unit.root);
      unit.root.removeFromParent();
    }
    this.units.clear();
    this.moving = false;
  }

  private build(placement: SideDoorPlacement): void {
    const side = placement.slot.side;
    const look = doorLook(this.theme ?? FALLBACK_THEME, placement.slot.wall);
    const root = new Group();
    root.name = `SideDoor.${side}`;
    // local x runs along the wall, local z into the room: the x = 0 wall turns the frame a quarter
    // circle
    if (placement.slot.wall === 'z0') root.position.set(placement.along, 0, 0);
    else {
      root.position.set(0, 0, placement.along);
      root.rotation.y = Math.PI / 2;
    }

    const leaf = toonMaterial(look.leaf, { unique: true });
    const inset = toonMaterial(look.inset, { unique: true });
    const handle = toonMaterial(look.handle, { unique: true });
    const plate = toonMaterial(look.plate, { unique: true });
    const edge = toonMaterial(look.plateEdge, { unique: true });
    const doorwayMat = new MeshBasicMaterial({ color: look.doorway, side: BackSide });
    doorwayMat.userData.noAO = true;

    // the dark doorway behind the opening: only seen through it, and mostly when the leaf is open
    const doorway = new Mesh(boxGeo(0.9, 1.9, 0.9), doorwayMat);
    doorway.position.set(0, 0.95, -0.15 - 0.45 + 0.05);
    doorway.castShadow = false;
    doorway.receiveShadow = false;
    doorway.userData.noAO = true;
    root.add(doorway);

    const dirX = placement.slot.wall === 'z0' ? 1 : -1;
    const pivot = new Group();
    pivot.position.set(-dirX * (LEAF_W / 2), 0, -LEAF_INSET - LEAF_T / 2);
    root.add(pivot);
    const front = LEAF_T / 2;
    part(pivot, LEAF_W, LEAF_H, LEAF_T, leaf, dirX * (LEAF_W / 2), LEAF_H / 2 + 0.01, 0);
    part(pivot, 0.62, 0.66, 0.014, inset, dirX * (LEAF_W / 2), LEAF_H * 0.72, front + 0.005);
    part(pivot, 0.62, 0.56, 0.014, inset, dirX * (LEAF_W / 2), LEAF_H * 0.27, front + 0.005);
    // a lever handle (a rosette, a short bar) and two hinges
    part(pivot, 0.05, 0.05, 0.02, handle, dirX * (LEAF_W - 0.1), 0.98, front + 0.01);
    part(pivot, 0.11, 0.022, 0.026, handle, dirX * (LEAF_W - 0.155), 0.98, front + 0.03);
    part(pivot, 0.035, 0.11, 0.035, handle, dirX * 0.005, 0.28, front - 0.005);
    part(pivot, 0.035, 0.11, 0.035, handle, dirX * 0.005, LEAF_H - 0.2, front - 0.005);

    // the sign over the door: a frame in the room's trim and a plate with the name
    const signW = placement.signWidth;
    const sign = new Group();
    sign.position.set(0, SIGN_Y, 0);
    root.add(sign);
    part(sign, signW + 0.06, SIGN_H + 0.06, 0.03, edge, 0, 0, 0.015);
    part(sign, signW, SIGN_H, 0.04, plate, 0, 0, 0.02);
    const signCanvas = document.createElement('canvas');
    signCanvas.width = Math.round(signW * SIGN_PX_PER_M);
    signCanvas.height = Math.round(SIGN_H * SIGN_PX_PER_M);
    const signMap = new CanvasTexture(signCanvas);
    signMap.colorSpace = SRGBColorSpace;
    signMap.anisotropy = 4;
    const face = new Mesh(
      new PlaneGeometry(signW - 0.02, SIGN_H - 0.02),
      toonMaterial('#FFFFFF', { map: signMap, unique: true }),
    );
    face.position.set(0, 0, 0.0415);
    face.castShadow = false;
    face.receiveShadow = false;
    sign.add(face);

    // the target a click or the pointer lands on: the door, its casing and the sign, and a little
    // room around them
    const hit = new Mesh(
      new BoxGeometry(Math.max(1.3, signW + 0.1), 2.65, 0.5),
      new MeshBasicMaterial(),
    );
    hit.position.set(0, 1.32, 0.2);
    hit.visible = false;
    hit.userData.sideDoor = side;
    root.add(hit);

    this.group.add(root);
    this.units.set(side, {
      side,
      placement,
      root,
      pivot,
      leaf,
      inset,
      handle,
      plate,
      edge,
      doorway: doorwayMat,
      signMap,
      signCanvas,
      hit,
      label: '',
      look,
      swing: dirX,
      open: 0,
      hover: false,
      held: false,
      driven: null,
    });
  }

  private applyTheme(): void {
    if (!this.theme) return;
    for (const unit of this.units.values()) {
      unit.look = doorLook(this.theme, unit.placement.slot.wall);
      this.paintLook(unit);
    }
  }

  private paintLook(unit: DoorUnit): void {
    const { look } = unit;
    unit.leaf.color.set(unit.hover ? look.leafHover : look.leaf);
    unit.inset.color.set(look.inset);
    unit.handle.color.set(look.handle);
    unit.edge.color.set(look.plateEdge);
    unit.doorway.color.set(look.doorway);
    unit.plate.color.set(look.plate);
    unit.plate.emissive.set(unit.hover ? '#3A3226' : '#000000');
    unit.leaf.emissive.set(unit.hover ? '#2B2216' : '#000000');
  }

  private paintAllSigns(): void {
    for (const unit of this.units.values()) {
      const name = unit.side === 'left' ? this.labels.left : this.labels.right;
      const key = `${name ?? ''}|${unit.look.plate}|${unit.look.ink}`;
      if (key === unit.label) continue;
      unit.label = key;
      drawSign(unit.signCanvas, name ?? '', unit.side, unit.look);
      unit.signMap.needsUpdate = true;
    }
  }

  // The UI font may not be loaded when the first sign is drawn: draw them again once it is.
  private hookFonts(): void {
    if (this.fontsHooked || typeof document === 'undefined' || !document.fonts) return;
    this.fontsHooked = true;
    void document.fonts.ready.then(() => {
      for (const unit of this.units.values()) unit.label = '';
      this.paintAllSigns();
    });
  }
}

export function drawSign(
  canvas: HTMLCanvasElement,
  name: string,
  side: DoorSide,
  look: Pick<DoorLook, 'plate' | 'ink'>,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = look.plate;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = look.ink;
  ctx.fillStyle = look.ink;
  ctx.globalAlpha = 0.3;
  ctx.lineWidth = Math.max(2, H * 0.025);
  ctx.strokeRect(H * 0.08, H * 0.08, W - H * 0.16, H * 0.84);
  ctx.globalAlpha = 1;
  const pad = H * 0.2;
  const arrow = H * 0.4;
  // the arrow: a shaft and a chevron, pointing the way the door leads
  const cx = side === 'left' ? pad + arrow / 2 : W - pad - arrow / 2;
  const cy = H / 2;
  const dir = side === 'left' ? -1 : 1;
  ctx.lineWidth = H * 0.085;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - dir * arrow * 0.5, cy);
  ctx.lineTo(cx + dir * arrow * 0.5, cy);
  ctx.moveTo(cx + dir * arrow * 0.5 - dir * arrow * 0.38, cy - arrow * 0.38);
  ctx.lineTo(cx + dir * arrow * 0.5, cy);
  ctx.lineTo(cx + dir * arrow * 0.5 - dir * arrow * 0.38, cy + arrow * 0.38);
  ctx.stroke();
  // the name
  const gap = H * 0.2;
  const left = side === 'left' ? pad + arrow + gap : pad;
  const right = side === 'left' ? W - pad : W - pad - arrow - gap;
  const maxWidth = right - left;
  const font = Math.round(H * 0.5);
  ctx.font = `700 ${font}px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const text = fitText(name, maxWidth, (s) => ctx.measureText(s).width);
  ctx.fillText(text, (left + right) / 2, cy + H * 0.02, maxWidth);
}

/** Only used before any theme has been given (the first frame): the Starter theme's panelling */
const FALLBACK_THEME = {
  id: 'starter',
  level: 1,
  name: 'Starter office',
  wallA: { color: '#FBF1E1', pattern: 'none', accent: '#FBF1E1' },
  wallB: { color: '#F5E7D2', pattern: 'none', accent: '#F5E7D2' },
  wainscot: '#EAD3B5',
  trim: '#FFF9EE',
  curtain: '#F6C9B8',
  rug: { body: '#9CC7BE', stripe: '#F6EBD8' },
  floor: { pattern: 'parquet', color: '#E3BE94', accent: '#E3BE94', edge: '#B98D63' },
  tint: '#FFFFFF',
  tintMix: 0,
  swatch: ['#F5E7D2', '#E3BE94', '#F6C9B8'],
} as const satisfies RoomTheme;
