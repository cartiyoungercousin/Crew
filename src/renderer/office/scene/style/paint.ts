import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { assetLoader } from '../../../shared/assets/AssetLoader';

export const PAINT_SIZE = 256;
export const PAINT_BLUR_PX = 2;
export const PAINT_SATURATION = 0.65; // 35% desaturated
export const PAINT_LUMINANCE = 0.78;
const PAD = 16;

// Mean Rec.709 luminance (0..1, in the values as stored) of RGBA pixel data.
export function meanLuminance(data: Uint8ClampedArray): number {
  let sum = 0;
  const n = data.length / 4;
  if (n === 0) return 0;
  for (let i = 0; i < data.length; i += 4) {
    sum +=
      (0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0)) / 255;
  }
  return sum / n;
}

/** Scale RGB so the mean luminance becomes `target` (clamped; alpha untouched) */
export function normalizeLuminance(data: Uint8ClampedArray, target = PAINT_LUMINANCE): void {
  const mean = meanLuminance(data);
  if (mean <= 1e-4) return;
  const gain = target / mean;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = (data[i] ?? 0) * gain;
    data[i + 1] = (data[i + 1] ?? 0) * gain;
    data[i + 2] = (data[i + 2] ?? 0) * gain;
  }
}

export interface PaintOptions {
  saturation?: number;
  contrast?: number;
  luminance?: number;
}

export function flattenContrast(data: Uint8ClampedArray, contrast: number): void {
  const mean = meanLuminance(data) * 255;
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = data[i + c] ?? 0;
      data[i + c] = mean + (v - mean) * contrast;
    }
  }
}

export function paintImage(image: CanvasImageSource, options: PaintOptions = {}): CanvasTexture {
  const big = document.createElement('canvas');
  const span = PAINT_SIZE + PAD * 2;
  big.width = big.height = span;
  const bigCtx = big.getContext('2d');
  const out = document.createElement('canvas');
  out.width = out.height = PAINT_SIZE;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!bigCtx || !ctx) throw new Error('2D canvas is not available');

  // Tile the photo 3x3 so the blur sees its neighbours, then crop the middle tile
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      bigCtx.drawImage(image, PAD + dx * PAINT_SIZE, PAD + dy * PAINT_SIZE, PAINT_SIZE, PAINT_SIZE);
    }
  }
  ctx.filter = `blur(${PAINT_BLUR_PX}px) saturate(${options.saturation ?? PAINT_SATURATION})`;
  ctx.drawImage(big, -PAD, -PAD);
  ctx.filter = 'none';
  const pixels = ctx.getImageData(0, 0, PAINT_SIZE, PAINT_SIZE);
  normalizeLuminance(pixels.data, options.luminance ?? PAINT_LUMINANCE);
  if (options.contrast !== undefined && options.contrast !== 1) {
    flattenContrast(pixels.data, options.contrast);
  }
  ctx.putImageData(pixels, 0, 0);

  const texture = new CanvasTexture(out);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

const painted = new Map<string, Promise<Texture | null>>();

export function paintedTexture(id: string, options: PaintOptions = {}): Promise<Texture | null> {
  let promise = painted.get(id);
  if (!promise) {
    promise = assetLoader.loadTexture(id, { repeat: false }).then((source) => {
      const image = source?.image as CanvasImageSource | undefined;
      if (!source || !image) return null;
      try {
        const texture = paintImage(image, options);
        source.dispose();
        return texture;
      } catch (error) {
        console.warn(`[crew] could not paint texture "${id}"`, error);
        return null;
      }
    });
    painted.set(id, promise);
  }
  return promise;
}

export async function disposePaintedTextures(): Promise<void> {
  const all = [...painted.values()];
  painted.clear();
  for (const p of all) (await p)?.dispose();
}
