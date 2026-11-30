import { describe, expect, it } from 'vitest';
import {
  FRAME_SLOTS,
  MAX_CAPTION,
  addPhoto,
  cleanText,
  emptyAlbum,
  evictionOrder,
  exportFileName,
  frameAssignments,
  frameOf,
  hangPhoto,
  nearestFrame,
  normalizePhotos,
  parseFrames,
  parseLegacyAlbum,
  photoCaption,
  removePhoto,
  setCaption,
  setFavourite,
  setFrame,
  type Album,
  type PhotoMeta,
} from './albumModel';
import { FRAMES_KEY, LEGACY_KEY, PhotoAlbum, type StorageLike } from './PhotoAlbum';
import { MemoryBackend } from './photoDb';

const JPEG = 'data:image/jpeg;base64,AAAA';
const meta = (i: number, extra: Partial<PhotoMeta> = {}): PhotoMeta => ({
  id: `p${i}`,
  at: 1000 + i,
  place: 'Den',
  caption: '',
  fav: false,
  filter: 'none',
  w: 1280,
  h: 720,
  thumb: JPEG,
  ...extra,
});

function fill(n: number, max = 60): Album {
  let a = emptyAlbum();
  for (let i = 0; i < n; i++) {
    const r = addPhoto(a, meta(i), max);
    if (r.ok) a = r.album;
  }
  return a;
}

describe('the album rules', () => {
  it('keeps the newest first and pushes out the oldest past the cap', () => {
    const a = fill(8, 5);
    expect(a.photos.map((p) => p.id)).toEqual(['p7', 'p6', 'p5', 'p4', 'p3']);
    const r = addPhoto(a, meta(9), 5);
    expect(r.ok && r.evicted).toEqual(['p3']);
  });

  it('never pushes out a favourite or a photo hung by hand, and refuses a new photo when nothing may go', () => {
    let a = fill(3, 3);
    a = setFavourite(a, 'p0', true);
    a = hangPhoto(a, 'p1', 2);
    expect(evictionOrder(a)).toEqual(['p2']);
    const r = addPhoto(a, meta(5), 3);
    expect(r.ok && r.evicted).toEqual(['p2']);
    if (!r.ok) return;
    const full = setFavourite(r.album, 'p5', true);
    const refused = addPhoto(full, meta(6), 3);
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.reason).toBe('full');
    expect(refused.album).toBe(full);
  });

  it('refuses a photo that is not a small JPEG', () => {
    expect(addPhoto(emptyAlbum(), meta(1, { thumb: 'https://example.com/x.jpg' })).ok).toBe(false);
    expect(addPhoto(emptyAlbum(), meta(1, { thumb: JPEG + 'A'.repeat(100_000) })).ok).toBe(false);
    expect(addPhoto(emptyAlbum(), meta(1, { id: '../x' })).ok).toBe(false);
  });

  it('a delete takes the photo down from its frame', () => {
    let a = fill(3);
    a = hangPhoto(a, 'p0', 1);
    expect(a.frames[1]).toBe('p0');
    a = removePhoto(a, 'p0');
    expect(a.frames[1]).toBe('auto');
    expect(a.photos.map((p) => p.id)).toEqual(['p2', 'p1']);
    expect(removePhoto(a, 'nope')).toBe(a);
  });

  it('hangs a photo in one frame at a time; the frames fill with the newest of the rest', () => {
    let a = fill(6);
    expect(frameAssignments(a)).toEqual(['p5', 'p4', 'p3', 'p2']);
    a = hangPhoto(a, 'p0', 2);
    expect(frameAssignments(a)).toEqual(['p5', 'p4', 'p0', 'p3']);
    a = hangPhoto(a, 'p0', 0);
    expect(a.frames).toEqual(['p0', 'auto', 'auto', 'auto']);
    expect(frameAssignments(a)).toEqual(['p0', 'p5', 'p4', 'p3']);
    a = setFrame(a, 1, 'paint');
    expect(frameAssignments(a)).toEqual(['p0', null, 'p5', 'p4']);
    expect(frameOf(a, 'p5')).toBe(2);
    expect(frameOf(a, 'p1')).toBeNull();
    expect(hangPhoto(a, 'p0', 9)).toBe(a);
    expect(hangPhoto(a, 'nope', 1)).toBe(a);
  });

  it('a frame pinned to a photo that is gone acts as auto', () => {
    const a: Album = { ...fill(2), frames: ['gone', 'auto', 'paint', 'auto'] };
    expect(frameAssignments(a)).toEqual(['p1', 'p0', null, null]);
  });

  it('finds the nearest frame, on the same floor first', () => {
    const frames = [
      { slot: 0, level: 0, x: 0, z: 0 },
      { slot: 1, level: 1, x: 1, z: 1 },
      { slot: 2, level: 0, x: 5, z: 5 },
    ];
    expect(nearestFrame(frames, { level: 1, x: 5, z: 5 })).toBe(1);
    expect(nearestFrame(frames, { level: 0, x: 4, z: 4 })).toBe(2);
    expect(nearestFrame(frames, { level: 3, x: 0, z: 0 })).toBe(0);
    expect(nearestFrame([], { level: 0, x: 0, z: 0 })).toBeNull();
  });

  it('cleans captions, parses stored data strictly and names the exported file', () => {
    let a = fill(1);
    a = setCaption(a, 'p0', '  Sunday\n with   Mika  ');
    expect(a.photos[0]?.caption).toBe('Sunday with Mika');
    expect(cleanText('x'.repeat(200), MAX_CAPTION)).toHaveLength(MAX_CAPTION);
    expect(parseFrames('["p1","paint","../x"]')).toEqual(['p1', 'paint', 'auto', 'auto']);
    expect(parseFrames('nope')).toHaveLength(FRAME_SLOTS);
    expect(normalizePhotos([meta(1), meta(1), { id: 3 }, meta(2)]).map((p) => p.id)).toEqual([
      'p2',
      'p1',
    ]);
    expect(
      parseLegacyAlbum(
        JSON.stringify([
          { id: 'a', at: 1, url: JPEG, place: 'Den' },
          { id: 'b', url: 'x' },
        ]),
      ).map((p) => p.id),
    ).toEqual(['a']);
    const at = new Date(2026, 11, 2, 14, 5).getTime();
    expect(photoCaption({ at, place: 'Den' })).toBe('Den · 2 Dec, 14:05');
    expect(exportFileName({ at })).toBe('crew-house-photo-2026-12-02-1405.png');
  });
});

class MemStorage implements StorageLike {
  readonly map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

function makeAlbum(opts: { backend?: MemoryBackend; storage?: MemStorage; max?: number } = {}) {
  const backend = opts.backend ?? new MemoryBackend(true);
  const storage = opts.storage ?? new MemStorage();
  let t = 10_000;
  const album = new PhotoAlbum({
    backend: () => Promise.resolve(backend),
    storage,
    makeThumb: (url) => Promise.resolve({ thumb: JPEG, w: 480, h: 270, url }),
    now: () => (t += 1000),
    max: opts.max,
  });
  return { album, backend, storage };
}

const shot = (n = 400) => ({
  full: JPEG + 'A'.repeat(n),
  thumb: JPEG,
  w: 1280,
  h: 720,
  place: 'Living room',
  filter: 'warm' as const,
});

describe('the album store', () => {
  it('keeps photos in the database, newest first, within the cap, and reads them back', async () => {
    const { album, backend } = makeAlbum({ max: 3 });
    for (let i = 0; i < 5; i++) await album.add(shot());
    expect(album.photos).toHaveLength(3);
    expect(backend.meta.size).toBe(3);
    expect(backend.full.size).toBe(3);
    const again = makeAlbum({ backend, max: 3 }).album;
    await again.load();
    expect(again.photos.map((p) => p.id)).toEqual(album.photos.map((p) => p.id));
    expect(again.photos[0]?.filter).toBe('warm');
  });

  it('makes room when the disk is full, and keeps a photo for the session when nothing may go', async () => {
    const { album, backend } = makeAlbum();
    await album.add(shot());
    await album.add(shot());
    backend.quota = backend.full.get(album.photos[0]!.id)!.length * 2 + 2 * JPEG.length;
    const third = await album.add(shot());
    expect(third).not.toBeNull();
    expect(album.photos).toHaveLength(2);
    expect(backend.meta.has(third!.id)).toBe(true);
    // everything is a favourite now: the next photo cannot push one out, so it stays for this
    // session only
    for (const p of album.photos) await album.favourite(p.id, true);
    const fourth = await album.add(shot());
    expect(fourth).not.toBeNull();
    expect(backend.meta.has(fourth!.id)).toBe(false);
    expect(album.getState().durable).toBe(false);
    expect(album.getState().note).toMatch(/lasts until you close Crew/);
    expect(await album.fullUrl(fourth!.id)).toMatch(/^data:image\/jpeg/);
  });

  it('deletes from the database and takes the photo off the wall', async () => {
    const { album, backend, storage } = makeAlbum();
    const urls: string[][] = [];
    album.attach(
      {
        setPhotos: (u) => urls.push([...u]),
        photoFrames: () => [{ slot: 0, level: 0, x: 0, y: 1.5, z: 0, room: 'Living room' }],
      },
      () => ({ level: 0, x: 1, z: 1 }),
    );
    const a = await album.add(shot());
    const b = await album.add(shot());
    expect(album.hangNearest(a!.id)).toBe(true);
    expect(album.getState().note).toBe('Hung in the living room.');
    expect(JSON.parse(storage.getItem(FRAMES_KEY)!)[0]).toBe(a!.id);
    await album.remove(a!.id);
    expect(backend.meta.has(a!.id)).toBe(false);
    expect(album.albumNow.frames[0]).toBe('auto');
    expect(album.getState().shown[0]).toBe(b!.id);
    await new Promise((r) => setTimeout(r, 0));
    expect(urls.at(-1)?.[0]).toMatch(/^data:image\/jpeg/);
    expect(urls.at(-1)?.slice(1)).toEqual(['', '', '']);
  });

  it('opens only when the house allows it, and tells the house it opened and closed', async () => {
    const { album } = makeAlbum();
    const seen: boolean[] = [];
    album.onOpenChange = (o) => seen.push(o);
    album.canOpen = () => false;
    expect(album.open()).toBe(false);
    album.canOpen = () => true;
    const p = await album.add(shot());
    expect(album.open(p!.id)).toBe(true);
    expect(album.getState().selected).toBe(p!.id);
    album.close();
    expect(seen).toEqual([true, false]);
  });

  it('moves the first album out of localStorage once', async () => {
    const storage = new MemStorage();
    storage.setItem(
      LEGACY_KEY,
      JSON.stringify([{ id: 'old1', at: 5, url: JPEG + 'BBBB', place: 'Den' }]),
    );
    const { album, backend } = makeAlbum({ storage });
    await album.load();
    expect(album.photos.map((p) => p.id)).toEqual(['old1']);
    expect(backend.full.get('old1')).toBe(JPEG + 'BBBB');
    expect(storage.getItem(LEGACY_KEY)).toBeNull();
  });
});
