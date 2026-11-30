// The elevator's live signs (Crew House)

import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';

export function floorLabel(level: number): string {
  return level < 0 ? `B${-level}` : level === 0 ? 'G' : String(level);
}

export interface LiftState {
  floor: number;
  direction: number;
  /** Where it is going (the same as `floor` when it stands) */
  goal: number;
}

// The sheets' sizes in metres (a little inside their plates).
export const DISPLAY = { w: 0.42, h: 0.19 } as const;
export const BUTTONS = { w: 0.19, h: 0.62 } as const;

const PLATE = '#4A423B';
const LIT = '#FFD27A';
const DIM = '#F4E6CE';
const FONT = "'Figtree Variable', Figtree, system-ui, sans-serif";

// Where each floor's button sits on the panel
export function buttonGrid(levels: readonly number[]): {
  level: number;
  u: number;
  v: number;
  r: number;
}[] {
  const sorted = [...levels].sort((a, b) => a - b);
  const cols = sorted.length > 5 ? 2 : 1;
  const rows = Math.ceil(sorted.length / cols);
  const aspect = BUTTONS.h / BUTTONS.w;
  const step = Math.min(1 / rows, 0.2);
  const r = Math.min((0.5 / cols) * 0.8, step * aspect * 0.42);
  return sorted.map((level, i) => {
    const row = Math.floor(i / cols);
    return {
      level,
      u: ((i % cols) + 0.5) / cols,
      v: 0.5 + (rows / 2 - row - 0.5) * step,
      r,
    };
  });
}

function sheet(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

export class LiftSigns {
  private readonly display = sheet(210, 95);
  private readonly buttons = sheet(152, 496);
  private readonly displayTex: CanvasTexture | null;
  private readonly buttonTex: CanvasTexture | null;
  private readonly displayMat: MeshBasicMaterial | null = null;
  private readonly buttonMat: MeshBasicMaterial | null = null;
  private readonly displayGeo = new PlaneGeometry(DISPLAY.w, DISPLAY.h);
  private readonly buttonGeo = new PlaneGeometry(BUTTONS.w, BUTTONS.h);
  private key = '';

  constructor(private readonly levels: readonly number[]) {
    const texture = (ctx: CanvasRenderingContext2D | null): CanvasTexture | null => {
      if (!ctx) return null;
      const t = new CanvasTexture(ctx.canvas);
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    this.displayTex = texture(this.display);
    this.buttonTex = texture(this.buttons);
    if (this.displayTex) this.displayMat = new MeshBasicMaterial({ map: this.displayTex });
    if (this.buttonTex) this.buttonMat = new MeshBasicMaterial({ map: this.buttonTex });
  }

  displayMesh(): Mesh | null {
    return this.displayMat ? this.mesh(this.displayGeo, this.displayMat, 'lift-display') : null;
  }

  // The car's floor buttons.
  buttonMesh(): Mesh | null {
    return this.buttonMat ? this.mesh(this.buttonGeo, this.buttonMat, 'lift-buttons') : null;
  }

  private mesh(geo: PlaneGeometry, mat: MeshBasicMaterial, name: string): Mesh {
    const m = new Mesh(geo, mat);
    m.name = name;
    m.castShadow = false;
    m.receiveShadow = false;
    return m;
  }

  update(s: LiftState): void {
    const key = `${s.floor}|${s.direction}|${s.goal}`;
    if (key === this.key) return;
    this.key = key;
    this.drawDisplay(s);
    this.drawButtons(s);
  }

  private drawDisplay(s: LiftState): void {
    const g = this.display;
    if (!g || !this.displayTex) return;
    const { width: w, height: h } = g.canvas;
    g.fillStyle = '#2B2723';
    g.fillRect(0, 0, w, h);
    g.fillStyle = LIT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `800 72px ${FONT}`;
    const x = s.direction === 0 ? w / 2 : w / 2 + 24;
    g.fillText(floorLabel(s.floor), x, h / 2 + 5);
    if (s.direction !== 0) {
      // an arrow in front of the number
      const cx = w / 2 - 50;
      const d = s.direction > 0 ? -1 : 1;
      g.beginPath();
      g.moveTo(cx, h / 2 + 22 * d);
      g.lineTo(cx - 20, h / 2 - 14 * d);
      g.lineTo(cx + 20, h / 2 - 14 * d);
      g.closePath();
      g.fill();
    }
    this.displayTex.needsUpdate = true;
  }

  private drawButtons(s: LiftState): void {
    const g = this.buttons;
    if (!g || !this.buttonTex) return;
    const { width: w, height: h } = g.canvas;
    g.fillStyle = PLATE;
    g.fillRect(0, 0, w, h);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const b of buttonGrid(this.levels)) {
      const x = b.u * w;
      const y = b.v * h;
      const r = b.r * w;
      const here = b.level === s.floor;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = here ? LIT : DIM;
      g.fill();
      if (b.level === s.goal && !here) {
        g.lineWidth = 7;
        g.strokeStyle = LIT;
        g.stroke();
      }
      g.fillStyle = '#4A3B32';
      g.font = `800 ${Math.round(r * 1.05)}px ${FONT}`;
      g.fillText(floorLabel(b.level), x, y + r * 0.07);
    }
    this.buttonTex.needsUpdate = true;
  }

  dispose(): void {
    this.displayTex?.dispose();
    this.buttonTex?.dispose();
    this.displayMat?.dispose();
    this.buttonMat?.dispose();
    this.displayGeo.dispose();
    this.buttonGeo.dispose();
  }
}
