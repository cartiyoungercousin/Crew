import {
  BoxGeometry,
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Vector3,
  SphereGeometry,
  type BufferGeometry,
  type Material,
} from 'three';
import type { VisualState } from '@shared/agent';
import { addOutline } from '../scene/style/outline';
import { toonMaterial } from '../scene/style/toon';

export const TABLET_SIZE = { w: 0.2, h: 0.27, d: 0.02 };
const TILT = 0.55;
// On the floor in front of an animal the slab stands up almost straight, like the lid of an open
// laptop
const FLOOR_TILT = 0.32;
const LINES = 5;
const GRIP_OUT = 0.012;
const GRIP_UP = 0.2;

const SCREEN = '#fff6e4';
const INK = '#3b3450';
const GREEN = '#4fb286';
const BLUE = '#5aa2d6';

const shared = new Map<string, BufferGeometry>();
function geometry(key: string, make: () => BufferGeometry): BufferGeometry {
  let g = shared.get(key);
  if (!g) {
    g = make();
    shared.set(key, g);
  }
  return g;
}

export type ScreenMode = 'lines' | 'reading' | 'dots' | 'progress' | 'globe' | 'idle';

export function screenModeFor(visual: VisualState): ScreenMode {
  switch (visual) {
    case 'editing':
      return 'lines';
    case 'reading':
      return 'reading';
    case 'thinking':
      return 'dots';
    case 'running':
      return 'progress';
    case 'web':
      return 'globe';
    default:
      return 'idle';
  }
}

export class HelperTablet {
  readonly group = new Group();
  private readonly tilt = new Group();
  private readonly grips: Record<'left' | 'right', Object3D> = {
    left: new Object3D(),
    right: new Object3D(),
  };
  private readonly lines: Mesh[] = [];
  private readonly dots: Mesh[] = [];
  private readonly progress: Mesh;
  private readonly globe: Mesh;
  private readonly materials: Material[] = [];
  private mode: ScreenMode | null = null;
  private time = Math.random() * 10;
  private shown = 0;

  // `floor`: an open laptop on the ground (for an animal helper, which has no hands to hold it);
  // `scale` sizes it
  constructor(
    accent: string,
    private readonly options: { floor?: boolean; scale?: number } = {},
  ) {
    const { w, h, d } = TABLET_SIZE;
    const frame = toonMaterial(accent, { unique: true });
    const screen = new MeshBasicMaterial({ color: SCREEN });
    const ink = new MeshBasicMaterial({ color: INK });
    const green = new MeshBasicMaterial({ color: GREEN });
    const blue = new MeshBasicMaterial({ color: BLUE });
    const logo = new MeshBasicMaterial({ color: SCREEN });
    this.materials.push(frame, screen, ink, green, blue, logo);

    // the slab stands on its lower edge; flipped so its screen faces the holder (-Z), then leaned
    // back
    const slab = new Group();
    slab.rotation.y = Math.PI;
    slab.position.y = h / 2;
    const body = new Mesh(
      geometry('body', () => new BoxGeometry(w, h, d)),
      frame,
    );
    slab.add(body);
    const glass = new Mesh(
      geometry('glass', () => new PlaneGeometry(w * 0.84, h * 0.86)),
      screen,
    );
    glass.position.z = d / 2 + 0.001;
    glass.userData.noOutline = true;
    slab.add(glass);
    // the back (seen when the helper faces away): a cream disc, like a maker's mark
    const mark = new Mesh(
      geometry('mark', () => new CircleGeometry(w * 0.16, 14)),
      logo,
    );
    mark.position.z = -d / 2 - 0.001;
    mark.rotation.y = Math.PI;
    mark.userData.noOutline = true;
    slab.add(mark);
    addOutline(slab, 0.007);

    const lineGeo = geometry('line', () => new BoxGeometry(1, h * 0.06, 0.004));
    for (let i = 0; i < LINES; i++) {
      const line = new Mesh(lineGeo, ink);
      line.position.set(-w * 0.38, h * (0.3 - i * 0.14), d / 2 + 0.003);
      line.userData.noOutline = true;
      this.lines.push(line);
      slab.add(line);
    }
    const dotGeo = geometry('dot', () => new SphereGeometry(w * 0.06, 8, 6));
    for (let i = 0; i < 3; i++) {
      const dot = new Mesh(dotGeo, ink);
      dot.position.set((i - 1) * w * 0.2, 0, d / 2 + 0.01);
      dot.userData.noOutline = true;
      this.dots.push(dot);
      slab.add(dot);
    }
    this.progress = new Mesh(
      geometry('bar', () => new BoxGeometry(1, h * 0.09, 0.005)),
      green,
    );
    this.progress.position.set(-w * 0.38, -h * 0.3, d / 2 + 0.003);
    this.progress.userData.noOutline = true;
    slab.add(this.progress);
    this.globe = new Mesh(
      geometry('globe', () => new CircleGeometry(w * 0.22, 16)),
      blue,
    );
    this.globe.position.set(0, h * 0.18, d / 2 + 0.003);
    this.globe.userData.noOutline = true;
    slab.add(this.globe);

    if (options.floor) {
      // the base of the laptop: a flat plate from the lid's lower edge toward the animal, with its
      // keys
      const base = new Mesh(
        geometry('base', () => new BoxGeometry(w, d * 0.8, h * 0.8)),
        frame,
      );
      base.position.set(0, d * 0.4, -h * 0.4);
      this.group.add(base);
      const keys = new Mesh(
        geometry('keys', () => new PlaneGeometry(w * 0.8, h * 0.4)),
        ink,
      );
      keys.rotation.x = -Math.PI / 2;
      keys.position.set(0, d * 0.8 + 0.001, -h * 0.4);
      keys.userData.noOutline = true;
      this.group.add(keys);
      addOutline(base, 0.007);
    }
    this.grips.left.position.set(w / 2 + GRIP_OUT, h * GRIP_UP, 0);
    this.grips.right.position.set(-w / 2 - GRIP_OUT, h * GRIP_UP, 0);
    this.tilt.rotation.x = options.floor ? FLOOR_TILT : TILT;
    this.tilt.add(slab, this.grips.left, this.grips.right);
    this.group.add(this.tilt);
    this.group.scale.setScalar(0.0001);
    this.group.visible = false;
    this.setVisual('idle');
  }

  setVisual(visual: VisualState): void {
    const mode = screenModeFor(visual);
    if (mode === this.mode) return;
    this.mode = mode;
    const lines = mode === 'lines' || mode === 'reading' || mode === 'globe' || mode === 'idle';
    for (const [i, line] of this.lines.entries())
      line.visible = lines && (mode !== 'globe' || i > 1);
    for (const dot of this.dots) dot.visible = mode === 'dots';
    this.progress.visible = mode === 'progress';
    this.globe.visible = mode === 'globe';
    // running: two log lines above the bar
    if (mode === 'progress') {
      this.lines[0]!.visible = true;
      this.lines[1]!.visible = true;
    }
  }

  step(dt: number, show: boolean): void {
    const goal = show ? 1 : 0;
    this.shown += (goal - this.shown) * Math.min(1, dt * (show ? 9 : 14));
    if (Math.abs(goal - this.shown) < 0.01) this.shown = goal;
    this.group.visible = this.shown > 0.02;
    this.group.scale.setScalar(Math.max(0.0001, this.shown * (this.options.scale ?? 1)));
  }

  get showing(): boolean {
    return this.shown > 0.02;
  }

  get amount(): number {
    return this.shown;
  }

  // The world position of a hand's grip on the slab (the group's world matrix must be current).
  gripWorld(side: 'left' | 'right', out: Vector3): Vector3 {
    return this.grips[side].getWorldPosition(out);
  }

  update(dt: number): void {
    if (!this.group.visible) return;
    this.time += dt;
    const t = this.time;
    const { w } = TABLET_SIZE;
    const widths = [0.92, 0.7, 0.96, 0.58, 0.8];
    switch (this.mode) {
      case 'lines':
        // typed out line by line, then cleared and started again
        for (const [i, line] of this.lines.entries()) {
          const k = Math.min(1, Math.max(0, (t * 1.1) % 6.2) - i * 1.1);
          line.scale.x = Math.max(0.0001, w * 0.76 * widths[i]! * Math.min(1, Math.max(0, k)));
        }
        break;
      case 'reading':
        for (const [i, line] of this.lines.entries()) {
          const lit = Math.floor((t * 0.9) % LINES) === i;
          line.scale.x = w * widths[i]! * 0.76;
          line.position.z = TABLET_SIZE.d / 2 + (lit ? 0.007 : 0.003);
        }
        break;
      case 'dots':
        for (const [i, dot] of this.dots.entries()) {
          const s = 0.75 + 0.5 * Math.max(0, Math.sin(t * 4 - i * 0.9));
          dot.scale.setScalar(s);
        }
        break;
      case 'progress': {
        const fill = (t * 0.35) % 1.25;
        this.progress.scale.x = Math.max(0.0001, w * 0.76 * Math.min(1, fill));
        this.lines[0]!.scale.x = w * 0.7;
        this.lines[1]!.scale.x = w * 0.5;
        break;
      }
      case 'globe':
        this.globe.rotation.z = t * 0.8;
        for (const [i, line] of this.lines.entries()) line.scale.x = w * widths[i]! * 0.76;
        break;
      default:
        for (const [i, line] of this.lines.entries()) line.scale.x = w * widths[i]! * 0.76;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.materials) m.dispose();
  }
}
