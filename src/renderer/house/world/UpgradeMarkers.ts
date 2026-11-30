import {
  CanvasTexture,
  Group,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Object3D,
  type Texture,
} from 'three';
import type { UpgradeAnchor } from '../build/anchors';
import { levelY } from './plan';

export const MARKER_SIZE = 0.52;

interface Marker {
  anchor: UpgradeAnchor;
  sprite: Sprite;
  texture: Texture;
  look: string;
  phase: number;
}

const W = 160;
const H = 200;

function lookOf(a: UpgradeAnchor): string {
  return `${a.kind}|${a.affordable ? 1 : 0}|${a.chip ?? ''}`;
}

/** the marker's picture: a disc with a plus, and (when there is a price) a chip under it */
export function drawMarker(canvas: HTMLCanvasElement, a: UpgradeAnchor): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, W, H);
  const bright = a.affordable;
  const fill = a.kind === 'decor' ? '#7CC9A2' : bright ? '#F08A5D' : '#CDBFAF';
  const edge = a.kind === 'decor' ? '#4E9E78' : bright ? '#D9744A' : '#A89A8A';
  const cx = W / 2;
  const cy = 74;
  // a soft shadow, then the disc
  ctx.fillStyle = 'rgba(74, 59, 50, 0.18)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 5, 52, 52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = fill;
  ctx.strokeStyle = edge;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 50, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // the plus
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 13;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 24, cy);
  ctx.lineTo(cx + 24, cy);
  ctx.moveTo(cx, cy - 24);
  ctx.lineTo(cx, cy + 24);
  ctx.stroke();
  if (a.chip) {
    ctx.font = '700 34px Figtree, system-ui, sans-serif';
    const tw = ctx.measureText(a.chip).width;
    const pw = tw + 30;
    const px = cx - pw / 2;
    const py = 138;
    ctx.fillStyle = bright ? '#FFF9F0' : 'rgba(255, 249, 240, 0.85)';
    ctx.strokeStyle = edge;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, 46, 23);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = bright ? '#4A3B32' : '#8A7A6C';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(a.chip, cx, py + 24);
  }
}

export class UpgradeMarkers {
  readonly group = new Group();
  private readonly markers = new Map<string, Marker>();
  private shown: ReadonlySet<string> = new Set();

  constructor() {
    this.group.name = 'UpgradeMarkers';
  }

  // the anchors the house has now (their wallet state included): sprites are made, redrawn or
  // dropped to match.
  set(anchors: readonly UpgradeAnchor[]): void {
    const keep = new Set(anchors.map((a) => a.id));
    for (const [id, m] of [...this.markers]) {
      if (keep.has(id)) continue;
      m.sprite.removeFromParent();
      m.texture.dispose();
      (m.sprite.material as SpriteMaterial).dispose();
      this.markers.delete(id);
    }
    for (const a of anchors) {
      let m = this.markers.get(a.id);
      if (!m) {
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        const material = new SpriteMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        });
        const sprite = new Sprite(material);
        sprite.center.set(0.5, 0.64);
        sprite.renderOrder = 6;
        sprite.userData['anchorId'] = a.id;
        this.group.add(sprite);
        m = { anchor: a, sprite, texture, look: '', phase: Math.random() * Math.PI * 2 };
        this.markers.set(a.id, m);
      }
      m.anchor = a;
      const look = lookOf(a);
      if (look !== m.look) {
        m.look = look;
        drawMarker(m.texture.image as HTMLCanvasElement, a);
        m.texture.needsUpdate = true;
      }
      (m.sprite.material as SpriteMaterial).opacity = a.affordable ? 1 : 0.7;
      m.sprite.position.set(a.x, levelY(a.level) + a.y, a.z);
    }
    this.applyShown();
  }

  setShown(ids: ReadonlySet<string>): void {
    this.shown = ids;
    this.applyShown();
  }

  private applyShown(): void {
    for (const [id, m] of this.markers) m.sprite.visible = this.shown.has(id);
  }

  // The visible markers (for picking a click on the map).
  pickables(): Object3D[] {
    return [...this.markers.values()].filter((m) => m.sprite.visible).map((m) => m.sprite);
  }

  anchorIdOf(object: Object3D | null): string | null {
    const id = object?.userData['anchorId'];
    return typeof id === 'string' ? id : null;
  }

  update(now: number, reduced: boolean, scale: number): boolean {
    let any = false;
    for (const m of this.markers.values()) {
      if (!m.sprite.visible) continue;
      any = true;
      const bob = reduced ? 0 : Math.sin(now / 620 + m.phase) * 0.06;
      m.sprite.position.y = levelY(m.anchor.level) + m.anchor.y + bob;
      const size = MARKER_SIZE * scale;
      m.sprite.scale.set(size * (W / H), size, 1);
    }
    return any && !reduced;
  }

  dispose(): void {
    for (const m of this.markers.values()) {
      m.texture.dispose();
      (m.sprite.material as SpriteMaterial).dispose();
    }
    this.markers.clear();
    this.group.removeFromParent();
  }
}
