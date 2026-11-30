// The Aurora Night layers as pure functions (no three.js)

import { createRng, lerp, range } from './rng';
import { wrap, type Offset2 } from './motion';
import type { AuroraRibbon, BackdropPalette, SnowTheme } from './theme';

export interface SnowSeed {
  x: number;
  y: number;
  // 0..1: how big and near it is (bigger falls faster and slides more with the camera).
  depth: number;
  phase: number;
  sway: number;
  swayPeriod: number;
}

export function layoutSnow(
  cfg: Pick<SnowTheme, 'count' | 'sway' | 'swayPeriod'>,
  seed = 67,
): SnowSeed[] {
  const rng = createRng(seed);
  const n = Math.max(0, Math.floor(cfg.count));
  const out: SnowSeed[] = [];
  for (let i = 0; i < n; i++) {
    // a shuffled stripe of depths so near and far flakes mix evenly across the screen
    const depth = rng() ** 1.6;
    out.push({
      x: (i + rng() * 0.9) / n,
      y: rng(),
      depth,
      phase: rng() * Math.PI * 2,
      sway: range(rng, cfg.sway[0], cfg.sway[1]) * (0.5 + depth * 0.5),
      swayPeriod: range(rng, cfg.swayPeriod[0], cfg.swayPeriod[1]),
    });
  }
  return out;
}

export interface SnowOut extends Offset2 {
  size: number;
  parallax: number;
  alpha: number;
}

export function snowPosition(
  s: SnowSeed,
  t: number,
  width: number,
  height: number,
  pad: number,
  cfg: SnowTheme,
  out: SnowOut,
): void {
  const spanX = width + pad * 2;
  const spanY = height + pad * 2;
  const fall = lerp(cfg.fall[0], cfg.fall[1], s.depth);
  out.size = lerp(cfg.size[0], cfg.size[1], s.depth);
  out.parallax = lerp(cfg.parallax[0], cfg.parallax[1], s.depth);
  // far flakes are dimmer, so the snow has depth without anything big and bright in front of the
  // aurora
  out.alpha = cfg.alpha * lerp(0.55, 1, s.depth);
  out.x =
    wrap(s.x * spanX + cfg.wind * (0.5 + s.depth) * t, spanX) -
    pad +
    s.sway * Math.sin((t / s.swayPeriod) * Math.PI * 2 + s.phase);
  out.y = wrap(s.y * spanY + fall * t, spanY) - pad;
}

export function auroraAlphas(
  pal: Pick<BackdropPalette, 'auroraAlpha' | 'snowAlpha'>,
  reduced: boolean,
): { aurora: number; snow: number } {
  return { aurora: pal.auroraAlpha ?? 0, snow: reduced ? 0 : (pal.snowAlpha ?? 0) };
}

export function ribbonUniforms(r: AuroraRibbon): {
  band: [number, number, number, number];
  shape: [number, number, number, number];
} {
  return {
    band: [r.base, r.reach, r.speed, r.gain],
    shape: [r.waves, r.seed, r.rays, 1],
  };
}
