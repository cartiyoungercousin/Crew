import { Color, Vector2, type IUniform, type Mesh } from 'three';
import type { IsletFrame } from './isletTint';
import {
  ART,
  ISLET_H,
  ISLET_W,
  flagFrame,
  glint,
  mistPuff,
  smokePuff,
  treeSway,
  type IsletPlacement,
  type Puff,
} from './islet';
import { SNOW_TOP, buildIsletAtlas } from './isletArt';
import { FALLS_FRAG } from './shaderFalls';
import { SpriteBatch, spriteMaterial } from './spriteBatch';
import type { Atlas, Tile } from './sprites';
import { TUNING } from './tuning';
import { critterColour, critterPose, layoutLife, type Critter, type CritterKind, type CritterPose } from './life';
import { neutralPrecompensate } from '../style/lighting';

const FULL: Tile = { name: 'falls', u0: 0, u1: 1, vTop: 1, vBottom: 0, w: ISLET_W, h: ISLET_H, mask: false, anchor: 'center' };
const DEFAULT_PARALLAX = 0.07;
const FX_CAPACITY = 32;

export type { IsletFrame } from './isletTint';

export class IsletLayer {
  readonly atlas: Atlas;
  readonly meshes: Mesh[];
  readonly uniformSets: Record<string, IUniform>[];
  placement: IsletPlacement | null = null;
  onScreen = true;
  shown = 0;
  yielding = false;
  count = 0;
  private readonly art: SpriteBatch;
  private readonly water: SpriteBatch;
  private readonly fx: SpriteBatch;
  private readonly life: SpriteBatch;
  readonly critters: Critter[] = layoutLife({
    butterflies: TUNING.life.butterflies,
    dragonflies: TUNING.life.dragonflies,
    bats: TUNING.life.bats,
  });
  private readonly pose: CritterPose = { x: 0, y: 0, rot: 0, frame: 0 };
  private readonly critterRgb = new Color();
  private readonly waterUniforms: Record<string, IUniform>;
  private readonly stream = ART.stream.map(([x, y]) => new Vector2(x, y));
  private readonly puff: Puff = { dx: 0, dy: 0, scale: 1, alpha: 0 };
  private readonly spark = { x: 0, y: 0, a: 0 };

  constructor(
    private readonly parallax = DEFAULT_PARALLAX,
    order = -76,
  ) {
    this.atlas = buildIsletAtlas();
    const artMaterial = spriteMaterial(this.atlas.texture);
    const fxMaterial = spriteMaterial(this.atlas.texture);
    const lifeMaterial = spriteMaterial(this.atlas.texture);
    const waterMaterial = spriteMaterial(null, FALLS_FRAG, {
      uAlpha: { value: 0 },
      uFlip: { value: 0 },
      uRain: { value: 0 },
      uNight: { value: 0 },
      uFrozen: { value: 0 },
      uTint: { value: new Color(1, 1, 1) },
      uStream: { value: this.stream },
    });
    this.waterUniforms = waterMaterial.uniforms;
    this.art = new SpriteBatch(artMaterial, 8, order);
    this.water = new SpriteBatch(waterMaterial, 1, order + 1);
    this.fx = new SpriteBatch(fxMaterial, FX_CAPACITY, order + 2);
    this.life = new SpriteBatch(lifeMaterial, 12, order + 3);
    this.meshes = [this.art.mesh, this.water.mesh, this.fx.mesh, this.life.mesh];
    this.uniformSets = [artMaterial.uniforms, fxMaterial.uniforms, lifeMaterial.uniforms, waterMaterial.uniforms];
    for (const m of this.meshes) m.visible = false;
  }

  get visible(): boolean {
    return this.placement !== null && this.shown > 0.004;
  }

  update(dt: number, f: IsletFrame): void {
    // it fades in over 1.6 s once placed
    const up = this.placement !== null && !this.yielding;
    this.shown = Math.min(1, Math.max(0, this.shown + (up ? dt / 1.6 : -dt / 0.5)));
    this.art.begin();
    this.water.begin();
    this.fx.begin();
    this.count = 0;
    const pl = this.placement;
    if (pl && this.shown > 0.004 && this.onScreen) this.draw(pl, f);
    this.art.end();
    this.water.end();
    this.fx.end();
    this.count = this.art.count + this.water.count + this.fx.count;
  }

  private draw(pl: IsletPlacement, f: IsletFrame): void {
    const { rect: r, scale: s, flip } = pl;
    const PARALLAX = this.parallax;
    const sx = flip ? -1 : 1;
    const cx = (r.x0 + r.x1) / 2;
    const cy = (r.y0 + r.y1) / 2;
    const px = (dx: number) => r.x0 + (flip ? ISLET_W - dx : dx) * s;
    const py = (dy: number) => r.y0 + dy * s;
    const alive = !f.reduced && f.step < 2;
    // the clock: the backdrop's, or a still picture
    const t = f.reduced ? 0 : f.time;
    const waterT = alive ? f.time : f.reduced ? 0 : f.frozenAt;
    const tint = f.light;
    const a = this.shown;
    const tiles = this.atlas.tiles;
    const tile = (name: string) => tiles.get(name)!;

    this.art.push(cx, cy, ISLET_W * s * sx, ISLET_H * s, 0, PARALLAX, 1, tile('body'), tint.r, tint.g, tint.b, a);
    const season = f.season;
    ART.trees.forEach((tr, i) => {
      const tl = tile(`tree-${tr.kind}-${season}`);
      const w = tl.w * s * 1.05;
      const h = tl.h * s * 1.05;
      const lean = treeSway(t, i);
      const fx = px(tr.x);
      const fy = py(tr.y + 2);
      this.art.push(
        fx + (Math.sin(lean) * h) / 2,
        fy - (Math.cos(lean) * h) / 2,
        w,
        h,
        lean,
        PARALLAX,
        1,
        tl,
        tint.r,
        tint.g,
        tint.b,
        a,
      );
    });
    const flag = tile(`flag-${f.reduced ? 0 : flagFrame(t)}`);
    this.art.push(px(ART.flag.x) + sx * (flag.w / 2) * s, py(ART.flag.y) + (flag.h / 2) * s, flag.w * s * sx, flag.h * s, 0, PARALLAX, 1, flag, tint.r, tint.g, tint.b, a);

    const u = this.waterUniforms;
    (u.uTime as IUniform<number>).value = waterT;
    (u.uAlpha as IUniform<number>).value = a;
    (u.uFlip as IUniform<number>).value = flip ? 1 : 0;
    (u.uRain as IUniform<number>).value = f.rain;
    (u.uNight as IUniform<number>).value = f.night;
    (u.uFrozen as IUniform<number>).value = f.frozen;
    (u.uTint as IUniform<Color>).value.copy(tint);
    this.water.push(cx, cy, ISLET_W * s, ISLET_H * s, 0, PARALLAX, 0, FULL, 1, 1, 1, 1);

    const mask = (name: string, x: number, y: number, w: number, h: number, rot: number, rgb: Color, alpha: number) => {
      if (alpha > 0.004) this.fx.push(x, y, w, h, rot, PARALLAX, 2, tile(name), rgb.r, rgb.g, rgb.b, alpha * a);
    };
    const cover = f.cover;
    if (cover.alpha > 0.004) {
      const snow = tile('snow');
      mask('snow', cx, r.y0 + (SNOW_TOP + snow.h / 2) * s, snow.w * s * sx, snow.h * s, 0, cover.rgb, cover.alpha);
      if (cover.snow) {
        const roof = tile('snow-roof');
        mask('snow-roof', px(138), py(14 + roof.h / 2), roof.w * s, roof.h * s, 0, cover.rgb, cover.alpha);
      }
    }
    if (!alive) return;
    const mist = tile('mist');
    const nMist = TUNING.life.mist;
    for (let i = 0; i < nMist; i++) {
      mistPuff(i, nMist, t, this.puff);
      const k = this.puff.scale * s;
      mask('mist', px(ART.lip.x + this.puff.dx * (flip ? -1 : 1)), py(ART.fallBottom - 4 + this.puff.dy), mist.w * k, mist.h * k, 0, f.mist, this.puff.alpha);
    }
    for (let i = 0; i < 4; i++) {
      smokePuff(i, 4, t, this.puff);
      const k = this.puff.scale * s * 0.5;
      mask('mist', px(ART.chimney.x + this.puff.dx * (flip ? -1 : 1)), py(ART.chimney.y + this.puff.dy), mist.w * k, mist.h * k, 0, f.smoke, this.puff.alpha * (1 - f.night * 0.4));
    }
    const star = tile('glint');
    const nGlint = TUNING.life.glints;
    for (let i = 0; i < nGlint; i++) {
      glint(i, t, this.spark);
      const k = (0.3 + 0.35 * this.spark.a) * s;
      mask('glint', px(this.spark.x), py(this.spark.y), star.w * k, star.h * k, 0, f.glint, this.spark.a * (0.7 + 0.3 * f.night) * (1 - f.frozen * 0.4));
    }
    // night: the cottage window glows, fireflies circle the trees
    if (f.night > 0.05) {
      const flicker = 0.85 + 0.15 * Math.sin(t * 2.3) * Math.sin(t * 0.7);
      mask('mist', px(ART.window.x + 0.5), py(ART.window.y + 4.5), mist.w * 0.2 * s, mist.h * 0.2 * s, 0, f.lamp, f.night * flicker * 0.95);
      ART.trees.forEach((tr, i) => {
        for (let j = 0; j < 2; j++) {
          const ph = i * 2.1 + j * 3.7;
          const x = px(tr.x + Math.cos(t * 0.5 + ph) * 18);
          const y = py(tr.y - 20 + Math.sin(t * 0.7 + ph * 1.3) * 9);
          mask('mist', x, y, mist.w * 0.07 * s, mist.h * 0.07 * s, 0, f.lamp, f.night * (0.45 + 0.45 * Math.sin(t * 1.3 + ph)));
        }
      });
    }
  }

  updateLife(f: IsletFrame, W: number, H: number, k: number, amounts: Record<CritterKind, number>, compensate: boolean): number {
    this.life.begin();
    const on = !f.reduced && f.step < 2;
    if (on) {
      const seen: Record<CritterKind, number> = { butterfly: 0, dragonfly: 0, bat: 0 };
      const total: Record<CritterKind, number> = { butterfly: 0, dragonfly: 0, bat: 0 };
      for (const c of this.critters) total[c.kind]++;
      const pl = this.placement;
      for (const c of this.critters) {
        const index = seen[c.kind]++;
        // the first critters of a kind come out first as it gets more suitable
        const alpha = Math.min(1, Math.max(0, amounts[c.kind] * total[c.kind] - index));
        if (alpha <= 0.01) continue;
        critterPose(c, f.time, W, H, k, this.pose);
        if (c.kind === 'dragonfly' && pl && this.shown > 0.5) {
          // over the pond: a slow, hovering loop
          const sx = pl.flip ? -1 : 1;
          const t = f.time;
          this.pose.x = pl.rect.x0 + (pl.flip ? ISLET_W - ART.pond.cx : ART.pond.cx) * pl.scale + sx * Math.sin(t * 0.5 + c.p1) * 46 * pl.scale;
          this.pose.y = pl.rect.y0 + (ART.pond.cy - 16 + Math.sin(t * 0.9 + c.p1 * 1.7) * 9) * pl.scale;
        }
        const tile = this.atlas.tiles.get(`${c.kind}-${this.pose.frame}`)!;
        const w = c.size * k;
        const h = (tile.h * w) / tile.w;
        this.critterRgb.setHex(critterColour(c));
        if (c.kind !== 'bat') this.critterRgb.multiply(f.light);
        if (compensate) this.critterRgb.copy(neutralPrecompensate(this.critterRgb));
        const flip = c.speed < 0 ? -1 : 1;
        this.life.push(
          this.pose.x,
          this.pose.y,
          w * flip,
          h,
          this.pose.rot,
          0.2,
          2,
          tile,
          this.critterRgb.r,
          this.critterRgb.g,
          this.critterRgb.b,
          alpha * (c.kind === 'bat' ? 0.95 : 0.9),
        );
      }
    }
    this.life.end();
    return this.life.count;
  }

  dispose(): void {
    this.art.dispose();
    this.water.dispose();
    this.fx.dispose();
    this.life.dispose();
    for (const m of this.meshes) (m.material as { dispose(): void }).dispose();
    this.atlas.texture.dispose();
  }
}
