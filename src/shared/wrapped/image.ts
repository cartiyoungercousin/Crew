// The checks main makes on a card image before it writes it to disk or puts it on the clipboard

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const MAX_PNG_BYTES = 8 * 1024 * 1024;
export const MIN_SIDE = 200;
export const MAX_SIDE = 4096;

export interface PngInfo {
  width: number;
  height: number;
}

export function readPng(bytes: unknown): PngInfo | null {
  if (!(bytes instanceof Uint8Array)) return null;
  if (bytes.length < 33 || bytes.length > MAX_PNG_BYTES) return null;
  for (let i = 0; i < SIGNATURE.length; i++) if (bytes[i] !== SIGNATURE[i]) return null;
  // chunk length (4 bytes), then the type: IHDR
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52)
    return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width < MIN_SIDE || height < MIN_SIDE || width > MAX_SIDE || height > MAX_SIDE) return null;
  return { width, height };
}

export function pngFileName(name: unknown, fallback = 'crew-wrapped.png'): string {
  if (typeof name !== 'string') return fallback;
  const base = name.split(/[\\/]/).pop() ?? '';
  const clean = base
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+/, '')
    .slice(0, 80);
  if (clean === '') return fallback;
  return /\.png$/i.test(clean) ? clean : `${clean.replace(/\.[A-Za-z0-9]*$/, '')}.png`;
}

export function saveDialogTitle(suggestedName: string): string {
  return /^crew-house-photo/i.test(suggestedName)
    ? 'Save your Crew House photo'
    : 'Save your Crew Wrapped card';
}

// The path to write: what the user picked, with ".png" added when it has no such ending.
export function pngPath(picked: string): string {
  return /\.png$/i.test(picked) ? picked : `${picked}.png`;
}
