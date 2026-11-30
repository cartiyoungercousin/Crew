import {
  AdditiveBlending,
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  type CanvasTexture,
} from 'three';
import { makeCheckBadgeTexture, makeSparkleTexture } from './textures';

export const easeOutCubic = (k: number): number => 1 - (1 - k) ** 3;
export const easeOutBack = (k: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
};
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

const SPARKLES = 8;
const SPARKLE_SECONDS = 0.7;
const SPARKLE_IN = 0.18;
const SPARKLE_FADE = 0.25;
const SPARKLE_FALL = 0.1;
const SPARKLE_SIZE = [0.12, 0.26] as const;
const BADGE_SIZE = 0.3;
const BADGE_SECONDS = 1.1;

/** eight four-point stars (gold and the agent's accent) burst out, plus a green check badge */
export class DoneSparkles {
  readonly group = new Group();
  private readonly stars: Sprite[] = [];
  private readonly angles: number[] = [];
  private readonly sizes: number[] = [];
  private readonly spin: number[] = [];
  private readonly badge: Sprite;
  private readonly textures: CanvasTexture[] = [];
  private t = Infinity;
  private accent = '#FFE08A';

  constructor() {
    this.group.name = 'DoneSparkles';
    const star = makeSparkleTexture();
    const check = makeCheckBadgeTexture();
    this.textures.push(star, check);
    for (let i = 0; i < SPARKLES; i++) {
      const material = new SpriteMaterial({
        map: star,
        transparent: true,
        depthWrite: false,
        color: i % 2 === 0 ? '#FFE08A' : '#FFFFFF',
      });
      material.toneMapped = false;
      const sprite = new Sprite(material);
      sprite.visible = false;
      sprite.userData.noAO = true;
      this.group.add(sprite);
      this.stars.push(sprite);
      // Spread evenly with a little jitter, alternating sizes.
      this.angles.push((i / SPARKLES) * Math.PI * 2 + (i % 3) * 0.12);
      this.sizes.push(
        SPARKLE_SIZE[0] + (((i * 37) % 10) / 10) * (SPARKLE_SIZE[1] - SPARKLE_SIZE[0]),
      );
      this.spin.push(i % 2 === 0 ? 1 : -1);
    }
    const badgeMaterial = new SpriteMaterial({ map: check, transparent: true, depthWrite: false });
    badgeMaterial.toneMapped = false;
    this.badge = new Sprite(badgeMaterial);
    this.badge.visible = false;
    this.badge.userData.noAO = true;
    this.group.add(this.badge);
  }

  setAccent(color: string): void {
    this.accent = color;
    this.stars.forEach((s, i) => {
      if (i % 2 === 1) (s.material as SpriteMaterial).color.set(color);
    });
  }

  burst(): void {
    this.t = 0;
  }

  get playing(): boolean {
    return this.t < BADGE_SECONDS;
  }

  update(dt: number, reduced = false): void {
    if (this.t >= BADGE_SECONDS) {
      if (this.badge.visible) this.hideAll();
      return;
    }
    this.t += dt;
    const t = this.t;
    const k = clamp01(t / SPARKLE_SECONDS);
    for (let i = 0; i < SPARKLES; i++) {
      const sprite = this.stars[i];
      if (!sprite) continue;
      const live = t < SPARKLE_SECONDS;
      sprite.visible = live;
      if (!live) continue;
      const pop = reduced ? 1 : easeOutBack(clamp01(t / SPARKLE_IN));
      const travel = reduced ? 0.6 : easeOutCubic(k);
      const radius = 0.7 * travel;
      const a = this.angles[i] ?? 0;
      sprite.position.set(
        Math.cos(a) * radius,
        Math.sin(a) * radius * 0.6 - SPARKLE_FALL * k * k,
        Math.sin(a) * radius * 0.3,
      );
      sprite.scale.setScalar((this.sizes[i] ?? 0.15) * pop);
      const mat = sprite.material as SpriteMaterial;
      mat.rotation = (reduced ? 0 : (Math.PI / 2) * k) * (this.spin[i] ?? 1);
      mat.opacity = 1 - clamp01((t - (SPARKLE_SECONDS - SPARKLE_FADE)) / SPARKLE_FADE);
    }
    // The check badge pops in above the burst and fades at the end
    const badgeK = t / BADGE_SECONDS;
    this.badge.visible = true;
    this.badge.position.set(0, 0.34 + 0.06 * easeOutCubic(clamp01(t / 0.4)), 0.05);
    this.badge.scale.setScalar(BADGE_SIZE * (reduced ? 1 : easeOutBack(clamp01(t / 0.25))));
    (this.badge.material as SpriteMaterial).opacity = 1 - clamp01((badgeK - 0.75) / 0.25);
  }

  private hideAll(): void {
    for (const s of this.stars) s.visible = false;
    this.badge.visible = false;
  }

  dispose(): void {
    for (const s of this.stars) s.material.dispose();
    this.badge.material.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
    void this.accent;
  }
}

const RING_INNER = 0.5;
const RING_OUTER = 0.59;
const RING_DISC = 0.82;
const RING_IN_SECONDS = 0.18;
const RING_PULSE_SECONDS = 1.6;

export class SelectionRing {
  readonly group = new Group();
  private readonly ring: Mesh;
  private readonly disc: Mesh;
  private readonly ringMaterial: MeshBasicMaterial;
  private readonly discMaterial: MeshBasicMaterial;
  private on = false;
  private amount = 0;
  private time = 0;

  constructor(accent: string) {
    this.group.name = 'SelectionRing';
    this.ringMaterial = new MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.ring = new Mesh(new RingGeometry(RING_INNER, RING_OUTER, 48), this.ringMaterial);
    this.discMaterial = new MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.disc = new Mesh(new CircleGeometry(RING_DISC, 40), this.discMaterial);
    for (const m of [this.ring, this.disc]) {
      m.rotation.x = -Math.PI / 2;
      m.userData.noAO = true;
      this.group.add(m);
    }
    this.ring.position.y = 0.028;
    this.disc.position.y = 0.024;
    this.group.visible = false;
  }

  setAccent(color: string): void {
    this.ringMaterial.color.set(color);
    this.discMaterial.color.set(color);
  }

  setSelected(on: boolean): void {
    this.on = on;
  }

  get animating(): boolean {
    return this.on || this.amount > 0.001;
  }

  update(dt: number, reduced = false): void {
    const target = this.on ? 1 : 0;
    const rate = dt / RING_IN_SECONDS;
    this.amount +=
      Math.min(1, Math.abs(target - this.amount)) *
      Math.sign(target - this.amount) *
      Math.min(1, rate);
    if (Math.abs(target - this.amount) < 0.002) this.amount = target;
    this.group.visible = this.amount > 0.001;
    if (!this.group.visible) return;
    this.time += dt;
    const pop = reduced ? this.amount : easeOutBack(clamp01(this.amount));
    const pulse = reduced
      ? 1
      : 1 + 0.06 * (0.5 - 0.5 * Math.cos((this.time / RING_PULSE_SECONDS) * Math.PI * 2));
    this.group.scale.setScalar(Math.max(0.001, pop * pulse));
    this.ringMaterial.opacity = 0.9 * clamp01(this.amount);
    this.discMaterial.opacity = 0.25 * clamp01(this.amount);
  }

  dispose(): void {
    this.ring.geometry.dispose();
    this.disc.geometry.dispose();
    this.ringMaterial.dispose();
    this.discMaterial.dispose();
    this.group.removeFromParent();
  }
}
