// The user's photo album (Crew House, pure, tested)

export const MAX_PHOTOS = 60;
export const MAX_FULL_CHARS = 1_400_000;
export const MAX_THUMB_CHARS = 90_000;
export const MAX_CAPTION = 80;
export const MAX_PLACE = 60;
/** the frames in the house that can show a photo (the art atlas's photo cells) */
export const FRAME_SLOTS = 4;

export const FILTERS = ['none', 'warm', 'mono', 'film'] as const;
export type PhotoFilter = (typeof FILTERS)[number];
export const FILTER_NAMES: Readonly<Record<PhotoFilter, string>> = {
  none: 'Natural',
  warm: 'Warm',
  mono: 'Mono',
  film: 'Film',
};

// What the album keeps of a photo without its full picture (all of it is small).
export interface PhotoMeta {
  id: string;
  at: number;
  place: string;
  // The user's own words (may be empty).
  caption: string;
  fav: boolean;
  filter: PhotoFilter;
  w: number;
  h: number;
  thumb: string;
}

export interface PhotoRecord extends PhotoMeta {
  full: string;
}

export type FrameChoice = 'auto' | 'paint' | string;

export interface Album {
  photos: PhotoMeta[];
  // One choice per frame, FRAME_SLOTS long.
  frames: FrameChoice[];
}

export type AddResult =
  | { ok: true; album: Album; evicted: string[] }
  | { ok: false; album: Album; reason: 'invalid' | 'full' };

const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export function emptyAlbum(): Album {
  return { photos: [], frames: Array.from({ length: FRAME_SLOTS }, () => 'auto') };
}

export function isJpegUrl(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length <= max && JPEG.test(v);
}

export function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return (
    raw
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
  );
}

export function validMeta(p: unknown): PhotoMeta | null {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  if (typeof o.id !== 'string' || !ID.test(o.id)) return null;
  if (typeof o.at !== 'number' || !Number.isFinite(o.at) || o.at < 0) return null;
  if (!isJpegUrl(o.thumb, MAX_THUMB_CHARS)) return null;
  const w = typeof o.w === 'number' && Number.isFinite(o.w) ? Math.round(o.w) : 0;
  const h = typeof o.h === 'number' && Number.isFinite(o.h) ? Math.round(o.h) : 0;
  if (w < 1 || h < 1 || w > 8192 || h > 8192) return null;
  return {
    id: o.id,
    at: o.at,
    place: cleanText(o.place, MAX_PLACE),
    caption: cleanText(o.caption, MAX_CAPTION),
    fav: o.fav === true,
    filter: (FILTERS as readonly unknown[]).includes(o.filter) ? (o.filter as PhotoFilter) : 'none',
    w,
    h,
    thumb: o.thumb,
  };
}

export function validRecord(p: unknown): PhotoRecord | null {
  const meta = validMeta(p);
  const full = (p as { full?: unknown } | null)?.full;
  if (!meta || !isJpegUrl(full, MAX_FULL_CHARS)) return null;
  return { ...meta, full };
}

const newestFirst = (a: PhotoMeta, b: PhotoMeta): number => b.at - a.at || (a.id < b.id ? 1 : -1);

function pinned(album: Album): Set<string> {
  return new Set(album.frames.filter((f) => f !== 'auto' && f !== 'paint'));
}

export function evictionOrder(album: Album): string[] {
  const keep = pinned(album);
  return album.photos
    .filter((p) => !p.fav && !keep.has(p.id))
    .sort((a, b) => a.at - b.at)
    .map((p) => p.id);
}

/** add a new photo (newest first) */
export function addPhoto(album: Album, photo: PhotoMeta, max = MAX_PHOTOS): AddResult {
  const meta = validMeta(photo);
  if (!meta) return { ok: false, album, reason: 'invalid' };
  const photos = [meta, ...album.photos.filter((p) => p.id !== meta.id)].sort(newestFirst);
  const over = photos.length - max;
  if (over <= 0) return { ok: true, album: { ...album, photos }, evicted: [] };
  const order = evictionOrder({ ...album, photos }).filter((id) => id !== meta.id);
  if (order.length < over) return { ok: false, album, reason: 'full' };
  const evicted = order.slice(0, over);
  const gone = new Set(evicted);
  return {
    ok: true,
    album: { ...album, photos: photos.filter((p) => !gone.has(p.id)) },
    evicted,
  };
}

export function removePhoto(album: Album, id: string): Album {
  if (!album.photos.some((p) => p.id === id)) return album;
  return {
    photos: album.photos.filter((p) => p.id !== id),
    frames: album.frames.map((f) => (f === id ? 'auto' : f)),
  };
}

function patch(album: Album, id: string, change: Partial<PhotoMeta>): Album {
  let hit = false;
  const photos = album.photos.map((p) => {
    if (p.id !== id) return p;
    hit = true;
    return { ...p, ...change };
  });
  return hit ? { ...album, photos } : album;
}

export function setFavourite(album: Album, id: string, fav: boolean): Album {
  return patch(album, id, { fav });
}

export function setCaption(album: Album, id: string, caption: string): Album {
  return patch(album, id, { caption: cleanText(caption, MAX_CAPTION) });
}

export function hangPhoto(album: Album, id: string, slot: number): Album {
  if (!Number.isInteger(slot) || slot < 0 || slot >= album.frames.length) return album;
  if (!album.photos.some((p) => p.id === id)) return album;
  const frames = album.frames.map((f, i) => (i === slot ? id : f === id ? 'auto' : f));
  return { ...album, frames };
}

/** A frame back to the newest photos ('auto') or to its painting ('paint') */
export function setFrame(album: Album, slot: number, choice: 'auto' | 'paint'): Album {
  if (!Number.isInteger(slot) || slot < 0 || slot >= album.frames.length) return album;
  return { ...album, frames: album.frames.map((f, i) => (i === slot ? choice : f)) };
}

export function frameAssignments(album: Album): (string | null)[] {
  const known = new Set(album.photos.map((p) => p.id));
  const used = new Set<string>();
  const out: (string | null)[] = album.frames.map((f) => {
    if (f === 'auto' || f === 'paint' || !known.has(f)) return null;
    used.add(f);
    return f;
  });
  const rest = album.photos.filter((p) => !used.has(p.id)).map((p) => p.id);
  album.frames.forEach((f, i) => {
    if (out[i] !== null || f === 'paint') return;
    if (f !== 'auto' && known.has(f)) return;
    out[i] = rest.shift() ?? null;
  });
  return out;
}

export function frameOf(album: Album, id: string): number | null {
  const i = frameAssignments(album).indexOf(id);
  return i < 0 ? null : i;
}

export interface FramePlace {
  slot: number;
  level: number;
  x: number;
  z: number;
}

/** The frame nearest to the user: on the same floor first, then any */
export function nearestFrame(
  frames: readonly FramePlace[],
  from: { level: number; x: number; z: number },
): number | null {
  let best: { slot: number; d: number } | null = null;
  for (const f of frames) {
    const d = Math.hypot(f.x - from.x, f.z - from.z) + (f.level === from.level ? 0 : 1000);
    if (!best || d < best.d) best = { slot: f.slot, d };
  }
  return best?.slot ?? null;
}

/** Strictly parse stored frame choices (always FRAME_SLOTS long) */
export function parseFrames(raw: string | null): FrameChoice[] {
  const out: FrameChoice[] = emptyAlbum().frames;
  if (!raw) return out;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!Array.isArray(data)) return out;
  for (let i = 0; i < FRAME_SLOTS; i++) {
    const v: unknown = data[i];
    if (v === 'auto' || v === 'paint' || (typeof v === 'string' && ID.test(v))) out[i] = v;
  }
  return out;
}

export function normalizePhotos(list: readonly unknown[], max = MAX_PHOTOS): PhotoMeta[] {
  const seen = new Set<string>();
  const out: PhotoMeta[] = [];
  for (const raw of list) {
    const p = validMeta(raw);
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out.sort(newestFirst).slice(0, max);
}

export function parseLegacyAlbum(
  raw: string | null,
): { id: string; at: number; url: string; place: string }[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: { id: string; at: number; url: string; place: string }[] = [];
  const seen = new Set<string>();
  for (const p of data) {
    if (!p || typeof p !== 'object') continue;
    const o = p as Record<string, unknown>;
    if (typeof o.id !== 'string' || !ID.test(o.id) || seen.has(o.id)) continue;
    if (typeof o.at !== 'number' || !Number.isFinite(o.at)) continue;
    if (!isJpegUrl(o.url, MAX_FULL_CHARS)) continue;
    seen.add(o.id);
    out.push({ id: o.id, at: o.at, url: o.url, place: cleanText(o.place, MAX_PLACE) });
  }
  return out;
}

export function newPhotoId(now: number, rand: number): string {
  return `p${now.toString(36)}${Math.floor(rand * 1e6).toString(36)}`.slice(0, 40);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function photoWhen(at: number): string {
  const d = new Date(at);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${hh}:${mm}`;
}

export function photoCaption(p: Pick<PhotoMeta, 'at' | 'place'>): string {
  const when = photoWhen(p.at);
  return p.place ? `${p.place} · ${when}` : when;
}

export function exportFileName(p: Pick<PhotoMeta, 'at'>): string {
  const d = new Date(p.at);
  const two = (n: number): string => String(n).padStart(2, '0');
  const prefix = 'crew-house-photo';
  return `${prefix}-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.png`;
}
