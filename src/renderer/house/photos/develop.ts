import {
  MAX_FULL_CHARS,
  MAX_THUMB_CHARS,
  type PhotoFilter,
  type PhotoMeta,
  photoCaption,
} from './albumModel';

export const FULL_WIDTH = 1280;
export const THUMB_WIDTH = 360;

/** The live preview over the walking view and the filter the photo is developed with */
export const FILTER_CSS: Readonly<Record<PhotoFilter, string>> = {
  none: 'none',
  warm: 'sepia(0.22) saturate(1.18) brightness(1.04) hue-rotate(-8deg)',
  mono: 'grayscale(1) contrast(1.1) brightness(1.04)',
  film: 'sepia(0.14) contrast(1.06) saturate(0.86) brightness(1.02)',
};

export interface Developed {
  full: string;
  thumb: string;
  w: number;
  h: number;
}

let grain: HTMLCanvasElement | null = null;
function grainTile(): HTMLCanvasElement {
  if (grain) return grain;
  grain = document.createElement('canvas');
  grain.width = grain.height = 128;
  const g = grain.getContext('2d');
  if (g) {
    const img = g.createImageData(128, 128);
    let seed = 7;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const v = 96 + ((seed >>> 24) % 64);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  return grain;
}

function scaled(
  src: CanvasImageSource,
  sw: number,
  sh: number,
  width: number,
  filter: PhotoFilter,
): HTMLCanvasElement | null {
  const w = Math.max(1, Math.min(width, sw));
  const h = Math.max(1, Math.round((w * sh) / Math.max(1, sw)));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.filter = FILTER_CSS[filter];
  ctx.drawImage(src, 0, 0, w, h);
  ctx.filter = 'none';
  if (filter === 'film') {
    // a soft vignette and a little grain
    const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, w * 0.72);
    v.addColorStop(0, 'rgba(40, 24, 10, 0)');
    v.addColorStop(1, 'rgba(40, 24, 10, 0.38)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
    const pattern = ctx.createPattern(grainTile(), 'repeat');
    if (pattern) {
      ctx.globalAlpha = 0.09;
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  return c;
}

function jpeg(c: HTMLCanvasElement, max: number, quality: number): string | null {
  let q = quality;
  let cur = c;
  for (let i = 0; i < 6; i++) {
    const url = cur.toDataURL('image/jpeg', q);
    if (url.startsWith('data:image/jpeg') && url.length <= max) return url;
    if (q > 0.62) q -= 0.12;
    else {
      const next = document.createElement('canvas');
      next.width = Math.max(1, Math.round(cur.width * 0.75));
      next.height = Math.max(1, Math.round(cur.height * 0.75));
      next.getContext('2d')?.drawImage(cur, 0, 0, next.width, next.height);
      cur = next;
    }
  }
  return null;
}

export function developPhoto(raw: HTMLCanvasElement, filter: PhotoFilter): Developed | null {
  try {
    const big = scaled(raw, raw.width, raw.height, FULL_WIDTH, filter);
    if (!big) return null;
    const full = jpeg(big, MAX_FULL_CHARS, 0.88);
    const small = scaled(big, big.width, big.height, THUMB_WIDTH, 'none');
    const thumb = small ? jpeg(small, MAX_THUMB_CHARS, 0.76) : null;
    if (!full || !thumb) return null;
    return { full, thumb, w: big.width, h: big.height };
  } catch {
    return null;
  }
}

function load(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  return img.decode().then(() => img);
}

/** A thumbnail of a stored picture (moving the first album into the database) */
export async function thumbOf(url: string): Promise<Developed | null> {
  try {
    const img = await load(url);
    const small = scaled(img, img.naturalWidth, img.naturalHeight, THUMB_WIDTH, 'none');
    const thumb = small ? jpeg(small, MAX_THUMB_CHARS, 0.76) : null;
    if (!thumb) return null;
    return { full: url, thumb, w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    return null;
  }
}

// The photo as PNG bytes for the Save dialog: bare, or on a cream polaroid card with its caption
// underneath.
export async function photoPng(
  url: string,
  meta: Pick<PhotoMeta, 'at' | 'place' | 'caption'>,
  border: boolean,
): Promise<Uint8Array | null> {
  try {
    const img = await load(url);
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const pad = border ? Math.round(w * 0.045) : 0;
    const foot = border ? Math.round(w * 0.12) : 0;
    const c = document.createElement('canvas');
    c.width = w + pad * 2;
    c.height = border ? h + pad + foot : h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    if (border) {
      ctx.fillStyle = '#FFF9F0';
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.drawImage(img, pad, pad, w, h);
    if (border) {
      const title = meta.caption || meta.place;
      const when = photoCaption({ at: meta.at, place: '' });
      ctx.fillStyle = '#4A3B32';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const size = Math.round(foot * 0.26);
      ctx.font = `600 ${size}px 'Figtree Variable', 'Figtree', system-ui, sans-serif`;
      const mid = h + pad + foot / 2;
      if (title) {
        ctx.fillText(title, c.width / 2, mid - size * 0.55, c.width - pad * 2);
        ctx.font = `500 ${Math.round(size * 0.72)}px 'Figtree Variable', 'Figtree', system-ui, sans-serif`;
        ctx.fillStyle = '#75635A';
        ctx.fillText(when, c.width / 2, mid + size * 0.6, c.width - pad * 2);
      } else {
        ctx.fillText(when, c.width / 2, mid, c.width - pad * 2);
      }
    }
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'));
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}
