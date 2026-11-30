import { Group, Sprite, SpriteMaterial, type CanvasTexture, type Object3D } from 'three';
import { easeOutCubic } from './effects';
import { makePuffTexture } from './textures';

const POOL = 32;
const LIFE = 0.45;
const SIZE_MIN = 0.18;
const SIZE_MAX = 0.44;
const RISE = 0.12;
const FADE_START = 0.6;

export class DustTrail {
  readonly group = new Group();
  private readonly texture: CanvasTexture = makePuffTexture();
  private readonly sprites: Sprite[] = [];
  private readonly age = new Float32Array(POOL).fill(LIFE);
  private readonly drift = new Float32Array(POOL * 2);
  private readonly size = new Float32Array(POOL);
  private next = 0;
  private active = 0;

  constructor(parent: Object3D) {
    this.group.name = 'DustTrail';
    for (let i = 0; i < POOL; i++) {
      const sprite = new Sprite(
        new SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false }),
      );
      sprite.visible = false;
      sprite.userData.noAO = true;
      this.sprites.push(sprite);
      this.group.add(sprite);
    }
    parent.add(this.group);
  }

  emit(x: number, z: number, dx: number, dz: number): void {
    const i = this.next;
    this.next = (this.next + 1) % POOL;
    const sprite = this.sprites[i];
    if (!sprite) return;
    this.age[i] = 0;
    this.drift[i * 2] = -dx * 0.25 + (((i * 7) % 5) - 2) * 0.03;
    this.drift[i * 2 + 1] = -dz * 0.25 + (((i * 3) % 5) - 2) * 0.03;
    this.size[i] = SIZE_MIN + (((i * 13) % 10) / 9) * (SIZE_MAX - SIZE_MIN);
    sprite.position.set(x, 0.06, z);
    sprite.visible = true;
    sprite.scale.setScalar(SIZE_MIN * 0.5);
    (sprite.material as SpriteMaterial).opacity = 0.9;
    this.active++;
  }

  burst(x: number, z: number, count = 4): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      this.emit(x + Math.cos(a) * 0.1, z + Math.sin(a) * 0.1, -Math.cos(a), -Math.sin(a));
    }
  }

  update(dt: number): void {
    if (this.active === 0) return;
    let live = 0;
    for (let i = 0; i < POOL; i++) {
      const age = this.age[i] ?? LIFE;
      if (age >= LIFE) continue;
      const next = age + dt;
      this.age[i] = next;
      const sprite = this.sprites[i];
      if (!sprite) continue;
      if (next >= LIFE) {
        sprite.visible = false;
        continue;
      }
      live++;
      const k = next / LIFE;
      sprite.position.x += (this.drift[i * 2] ?? 0) * dt;
      sprite.position.z += (this.drift[i * 2 + 1] ?? 0) * dt;
      sprite.position.y = 0.06 + RISE * easeOutCubic(k);
      sprite.scale.setScalar((this.size[i] ?? SIZE_MAX) * (0.5 + 0.5 * easeOutCubic(k)));
      (sprite.material as SpriteMaterial).opacity =
        0.9 * (1 - Math.max(0, (k - FADE_START) / (1 - FADE_START)));
    }
    this.active = live;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const s of this.sprites) s.material.dispose();
    this.texture.dispose();
  }
}
