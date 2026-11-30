import {
  CanvasTexture,
  Group,
  NearestFilter,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector2,
} from 'three';
import type { Fx } from '../sim/Buddy';
import type { FxKind } from '../sim/vocab';
import { FX_KINDS } from '../sim/vocab';
import { clamp } from '../world/math';

const COLS = 4;
const ROWS = 3;
const CELL = 64;

const TINT: Record<FxKind, string> = {
  dust: '#e6d6bf',
  confetti: '#ffffff',
  spark: '#ffd166',
  star: '#f5c542',
  steam: '#fffdf6',
  zzz: '#7a6aa8',
  question: '#e5484d',
  exclaim: '#f5a623',
  sweat: '#74b9e8',
  heart: '#ee8fb8',
  splash: '#a9d8f7',
  note: '#7a675a',
};

function drawAtlas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = COLS * CELL;
  c.height = ROWS * CELL;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#ffffff';
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const cell = (i: number, draw: () => void) => {
    g.save();
    g.translate((i % COLS) * CELL + CELL / 2, Math.floor(i / COLS) * CELL + CELL / 2);
    draw();
    g.restore();
  };
  const star = (points: number, outer: number, inner: number) => {
    g.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  };
  const text = (s: string, font: string) => {
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 4;
    g.fillText(s, 0, 2);
  };
  FX_KINDS.forEach((kind, i) =>
    cell(i, () => {
      switch (kind) {
        case 'dust':
        case 'steam': {
          const grad = g.createRadialGradient(0, 0, 2, 0, 0, 28);
          grad.addColorStop(0, 'rgba(255,255,255,0.95)');
          grad.addColorStop(0.65, 'rgba(255,255,255,0.55)');
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = grad;
          g.beginPath();
          g.arc(0, 0, 28, 0, Math.PI * 2);
          g.fill();
          break;
        }
        case 'confetti':
          g.fillRect(-14, -8, 28, 16);
          break;
        case 'spark':
          star(4, 28, 7);
          break;
        case 'star':
          star(5, 28, 12);
          break;
        case 'zzz':
          text('z', '800 54px system-ui, "Segoe UI", sans-serif');
          break;
        case 'question':
          text('?', '800 58px system-ui, "Segoe UI", sans-serif');
          break;
        case 'exclaim':
          text('!', '800 58px system-ui, "Segoe UI", sans-serif');
          break;
        case 'sweat':
          g.beginPath();
          g.moveTo(0, -24);
          g.quadraticCurveTo(18, 4, 0, 22);
          g.quadraticCurveTo(-18, 4, 0, -24);
          g.fill();
          break;
        case 'heart':
          g.beginPath();
          g.moveTo(0, 22);
          g.bezierCurveTo(-34, -4, -16, -28, 0, -10);
          g.bezierCurveTo(16, -28, 34, -4, 0, 22);
          g.fill();
          break;
        case 'splash':
          g.beginPath();
          g.arc(0, 4, 16, 0, Math.PI * 2);
          g.fill();
          g.beginPath();
          g.arc(0, -10, 8, 0, Math.PI * 2);
          g.fill();
          break;
        case 'note':
          g.beginPath();
          g.ellipse(-6, 14, 11, 8, -0.4, 0, Math.PI * 2);
          g.fill();
          g.fillRect(2, -24, 5, 38);
          g.fillRect(2, -24, 20, 8);
          break;
      }
    }),
  );
  return c;
}

export class FxLayer {
  readonly group = new Group();
  private readonly texture: CanvasTexture;
  private readonly materials = new Map<string, SpriteMaterial>();
  private readonly sprites: Sprite[] = [];

  constructor() {
    this.texture = new CanvasTexture(drawAtlas());
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.magFilter = NearestFilter;
    this.group.name = 'fx';
  }

  private material(kind: FxKind, color: string | null): SpriteMaterial {
    const key = `${kind}|${color ?? ''}`;
    let m = this.materials.get(key);
    if (!m) {
      const index = FX_KINDS.indexOf(kind);
      const map = this.texture.clone();
      map.repeat = new Vector2(1 / COLS, 1 / ROWS);
      map.offset = new Vector2((index % COLS) / COLS, 1 - (Math.floor(index / COLS) + 1) / ROWS);
      map.needsUpdate = true;
      m = new SpriteMaterial({
        map,
        transparent: true,
        depthWrite: false,
        color: color ?? TINT[kind],
        toneMapped: false,
      });
      this.materials.set(key, m);
    }
    return m;
  }

  update(list: readonly Fx[], height: number, z = 80): void {
    while (this.sprites.length < list.length) {
      const s = new Sprite();
      this.group.add(s);
      this.sprites.push(s);
    }
    for (let i = 0; i < this.sprites.length; i++) {
      const s = this.sprites[i]!;
      const f = list[i];
      if (!f) {
        s.visible = false;
        continue;
      }
      s.visible = true;
      const m = this.material(f.kind, f.color);
      if (s.material !== m) s.material = m;
      const k = f.age / f.life;
      const grow =
        f.kind === 'dust' || f.kind === 'steam'
          ? 1 + k * 0.9
          : f.kind === 'confetti'
            ? 1
            : 1 - k * 0.2;
      const pop = clamp(k * 8, 0, 1);
      const size = f.size * grow * (0.4 + 0.6 * pop);
      s.scale.set(
        size * (f.kind === 'confetti' ? 1 + Math.abs(Math.sin(f.rot * 2)) * 0.3 : 1),
        size * (f.kind === 'confetti' ? Math.abs(Math.cos(f.rot * 2)) * 0.7 + 0.3 : 1),
        1,
      );
      s.position.set(f.x, height - f.y, z);
      // fade out over the last 40% of life (per-sprite opacity needs a per-sprite material: scale
      // does it instead).
      if (k > 0.6) {
        const fade = 1 - (k - 0.6) / 0.4;
        s.scale.multiplyScalar(0.55 + 0.45 * fade);
      }
    }
  }

  dispose(): void {
    for (const m of this.materials.values()) {
      m.map?.dispose();
      m.dispose();
    }
    this.texture.dispose();
    this.group.removeFromParent();
  }
}
