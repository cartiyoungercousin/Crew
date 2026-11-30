import {
  imageBytesInBin,
  parseGlb,
  replaceImageData,
  writeGlb,
  type ImageReplacement,
} from '@shared/customCharacter/gltfContainer';
import type { ShrinkItem } from '@shared/customCharacter/analyze';
import { CUSTOM_LIMITS } from '@shared/customCharacter/limits';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export function shrunkSize(
  width: number,
  height: number,
  max: number,
): { width: number; height: number } {
  const k = max / Math.max(width, height);
  if (k >= 1) return { width, height };
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

export function shrunkFormat(item: Pick<ShrinkItem, 'mime' | 'alpha'>): 'image/png' | 'image/jpeg' {
  if (item.mime === 'image/jpeg') return 'image/jpeg';
  return item.alpha || item.mime === 'image/png' ? 'image/png' : 'image/jpeg';
}

async function shrinkOne(
  bytes: Uint8Array,
  item: ShrinkItem,
  max: number,
): Promise<ImageReplacement | null> {
  const source = new Blob([bytes.slice().buffer as ArrayBuffer], { type: item.mime });
  const bitmap = await createImageBitmap(source);
  try {
    const size = shrunkSize(bitmap.width, bitmap.height, max);
    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const mime = shrunkFormat(item);
    const blob = await canvas.convertToBlob({ type: mime, quality: 0.92 });
    const out = new Uint8Array(await blob.arrayBuffer());
    return { bytes: out, mime };
  } finally {
    bitmap.close();
  }
}

export interface ShrinkResult {
  bytes: Uint8Array;
  shrunk: number;
}

// Shrink the images of a model in `plan`.
export async function shrinkModelTextures(
  file: Uint8Array,
  plan: readonly ShrinkItem[],
  onProgress: (done: number, total: number) => void = () => undefined,
  max: number = CUSTOM_LIMITS.maxTextureSide,
): Promise<ShrinkResult | null> {
  const parts = parseGlb(file);
  const replacements = new Map<number, ImageReplacement>();
  let done = 0;
  for (const item of plan) {
    onProgress(done, plan.length);
    await tick();
    const original = imageBytesInBin(parts.json, parts.bin, item.image);
    if (original) {
      try {
        const replacement = await shrinkOne(original, item, max);
        if (replacement) replacements.set(item.image, replacement);
      } catch {
        // an image the browser cannot decode stays as it is
      }
    }
    done++;
  }
  onProgress(done, plan.length);
  if (replacements.size === 0) return null;
  const next = replaceImageData(parts, replacements);
  return { bytes: writeGlb(next.json, next.bin), shrunk: replacements.size };
}
