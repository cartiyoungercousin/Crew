import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  NormalBlending,
  Points,
  PointsMaterial,
} from 'three';

let sprite: CanvasTexture | null = null;
function softDot(): CanvasTexture {
  if (sprite) return sprite;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  sprite = new CanvasTexture(c);
  return sprite;
}

export interface PuffStyle {
  color: string;
  /** Sprite size (world metres, attenuated with distance) */
  size: number;
  count: number;
  life: number;
  // Starting velocity (m/s) and its random spread.
  vel: [number, number, number];
  spread: [number, number, number];
  area: [number, number, number];
  // Added light (embers, sparkles) instead of a soft blend (steam, smoke).
  glow?: boolean;
  opacity?: number;
  accel?: [number, number, number];
}

export const PUFFS = {
  steam: {
    color: '#FFFFFF',
    size: 0.09,
    count: 14,
    life: 1.8,
    vel: [0, 0.18, 0],
    spread: [0.04, 0.06, 0.04],
    area: [0.02, 0, 0.02],
    opacity: 0.45,
  },
  bigSteam: {
    color: '#F4F7FA',
    size: 0.35,
    count: 18,
    life: 3,
    vel: [0, 0.22, 0],
    spread: [0.08, 0.08, 0.08],
    area: [0.6, 0, 0.6],
    opacity: 0.28,
  },
  smoke: {
    color: '#C9C4BC',
    size: 0.22,
    count: 16,
    life: 2.6,
    vel: [0, 0.35, 0],
    spread: [0.08, 0.1, 0.08],
    area: [0.1, 0, 0.1],
    opacity: 0.4,
  },
  exhaust: {
    color: '#DCD8D2',
    size: 0.16,
    count: 10,
    life: 1.4,
    vel: [0, 0.12, -0.45],
    spread: [0.05, 0.05, 0.1],
    area: [0.02, 0.01, 0.02],
    opacity: 0.35,
  },
  bubbles: {
    color: '#EAF8FF',
    size: 0.05,
    count: 26,
    life: 1.0,
    vel: [0, 0.25, 0],
    spread: [0.03, 0.12, 0.03],
    area: [0.7, 0, 0.7],
    opacity: 0.85,
  },
  fishBubbles: {
    color: '#EAF8FF',
    size: 0.025,
    count: 10,
    life: 1.6,
    vel: [0, 0.22, 0],
    spread: [0.01, 0.05, 0.01],
    area: [0.01, 0, 0.01],
    opacity: 0.8,
  },
  embers: {
    color: '#FFB24A',
    size: 0.045,
    count: 12,
    life: 1.2,
    vel: [0, 0.5, 0],
    spread: [0.08, 0.2, 0.05],
    area: [0.25, 0, 0.08],
    glow: true,
  },
  hearts: {
    color: '#FF8FB1',
    size: 0.08,
    count: 8,
    life: 1.4,
    vel: [0, 0.35, 0],
    spread: [0.12, 0.08, 0.12],
    area: [0.08, 0, 0.08],
    glow: true,
  },
  notes: {
    color: '#FFE07A',
    size: 0.07,
    count: 10,
    life: 1.8,
    vel: [0, 0.3, 0.05],
    spread: [0.2, 0.06, 0.05],
    area: [0.4, 0, 0.05],
    glow: true,
  },
  rain: {
    color: '#CFEAF7',
    size: 0.035,
    count: 60,
    life: 0.55,
    vel: [0, -3.4, 0],
    spread: [0.04, 0.3, 0.04],
    area: [0.13, 0, 0.13],
    opacity: 0.8,
  },
  stream: {
    color: '#CFEAF7',
    size: 0.04,
    count: 24,
    life: 0.35,
    vel: [0, -1.0, 0],
    spread: [0.01, 0.2, 0.01],
    area: [0.01, 0, 0.01],
    opacity: 0.9,
    accel: [0, -6, 0],
  },
  flakes: {
    color: '#F2B263',
    size: 0.025,
    count: 14,
    life: 2.2,
    vel: [0, -0.08, 0],
    spread: [0.12, 0.02, 0.06],
    area: [0.3, 0, 0.08],
    opacity: 1,
  },
} satisfies Record<string, PuffStyle>;

export class Puffs {
  readonly points: Points;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private on = false;
  private spawnClock = 0;
  private alive = 0;
  rate = 1;

  constructor(private readonly style: PuffStyle) {
    const n = style.count;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(Infinity);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    const mat = new PointsMaterial({
      color: new Color(style.color),
      size: style.size,
      map: softDot(),
      transparent: true,
      opacity: style.opacity ?? 1,
      depthWrite: false,
      blending: style.glow ? AdditiveBlending : NormalBlending,
      sizeAttenuation: true,
    });
    mat.toneMapped = false;
    this.points = new Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 5;
  }

  set active(v: boolean) {
    this.on = v;
    if (v) this.points.visible = true;
  }

  get active(): boolean {
    return this.on;
  }

  /** A burst of `n` particles now (feeding flakes, a puff of hearts) */
  burst(n: number): void {
    this.points.visible = true;
    for (let i = 0; i < n; i++) this.spawn();
  }

  private spawn(): void {
    const s = this.style;
    let k = -1;
    for (let i = 0; i < s.count; i++)
      if (!(this.age[i]! < s.life)) {
        k = i;
        break;
      }
    if (k < 0) return;
    const r = (): number => Math.random() * 2 - 1;
    this.pos[k * 3] = r() * s.area[0];
    this.pos[k * 3 + 1] = r() * s.area[1];
    this.pos[k * 3 + 2] = r() * s.area[2];
    this.vel[k * 3] = s.vel[0] + r() * s.spread[0];
    this.vel[k * 3 + 1] = s.vel[1] + r() * s.spread[1];
    this.vel[k * 3 + 2] = s.vel[2] + r() * s.spread[2];
    this.age[k] = 0;
  }

  update(dt: number): void {
    if (!this.points.visible) return;
    const s = this.style;
    if (this.on) {
      this.spawnClock += dt * this.rate;
      const every = s.life / s.count;
      while (this.spawnClock > every) {
        this.spawnClock -= every;
        this.spawn();
      }
    }
    const a = s.accel ?? [0, 0, 0];
    let alive = 0;
    for (let i = 0; i < s.count; i++) {
      const age = this.age[i]!;
      if (!(age < s.life)) {
        // parked out of sight
        this.pos[i * 3 + 1] = -1000;
        continue;
      }
      alive++;
      this.age[i] = age + dt;
      this.vel[i * 3] += a[0] * dt;
      this.vel[i * 3 + 1] += a[1] * dt;
      this.vel[i * 3 + 2] += a[2] * dt;
      this.pos[i * 3] += this.vel[i * 3]! * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1]! * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2]! * dt;
    }
    this.alive = alive;
    (this.points.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
    if (!this.on && alive === 0) this.points.visible = false;
  }

  get count(): number {
    return this.alive;
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as PointsMaterial).dispose();
    this.points.removeFromParent();
  }
}
