// The user's photo album (Crew House, pure, tested)

export const MAX_PHOTOS = 12;
export const MAX_PHOTO_CHARS = 160_000;
export const ALBUM_KEY = 'crew.' + 'housePhotos';

export interface Photo {
  id: string;
  at: number;
  /** data:image/jpeg;base64,.. */
  url: string;
  place: string;
}

const DATA_URL = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

export function addPhoto(album: readonly Photo[], photo: Photo): Photo[] {
  if (!validPhoto(photo)) return [...album];
  return [photo, ...album.filter((p) => p.id !== photo.id)].slice(0, MAX_PHOTOS);
}

export function removePhoto(album: readonly Photo[], id: string): Photo[] {
  return album.filter((p) => p.id !== id);
}

function validPhoto(p: unknown): p is Photo {
  if (!p || typeof p !== 'object') return false;
  const o = p as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    /^[A-Za-z0-9_-]{1,40}$/.test(o.id) &&
    typeof o.at === 'number' &&
    Number.isFinite(o.at) &&
    typeof o.place === 'string' &&
    o.place.length <= 60 &&
    typeof o.url === 'string' &&
    o.url.length <= MAX_PHOTO_CHARS &&
    DATA_URL.test(o.url)
  );
}

export function parseAlbum(raw: string | null): Photo[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: Photo[] = [];
  for (const p of data) {
    if (!validPhoto(p) || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({ id: p.id, at: p.at, url: p.url, place: p.place });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, MAX_PHOTOS);
}

// "2 Dec, 14:05": the caption under a photo.
export function photoCaption(p: Pick<Photo, 'at' | 'place'>): string {
  const d = new Date(p.at);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const when = `${d.getDate()} ${months[d.getMonth()]}, ${hh}:${mm}`;
  return p.place ? `${p.place} · ${when}` : when;
}
