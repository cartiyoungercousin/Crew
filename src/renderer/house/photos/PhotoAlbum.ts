// the user's photo album at run time (Crew House): one store for the whole house.

import {
  FRAME_SLOTS,
  MAX_PHOTOS,
  addPhoto,
  emptyAlbum,
  evictionOrder,
  frameAssignments,
  hangPhoto,
  nearestFrame,
  newPhotoId,
  normalizePhotos,
  parseFrames,
  parseLegacyAlbum,
  removePhoto,
  setCaption,
  setFavourite,
  setFrame,
  validRecord,
  type Album,
  type FrameChoice,
  type PhotoFilter,
  type PhotoMeta,
  type PhotoRecord,
} from './albumModel';
import { MemoryBackend, QuotaError, openPhotoBackend, type PhotoBackend } from './photoDb';
import { thumbOf } from './develop';

export const FRAMES_KEY = 'crew.' + 'housePhotoFrames';
/** Where the first camera kept its photos (moved into the database once, then removed) */
export const LEGACY_KEY = 'crew.' + 'housePhotos';

export interface FrameInfo {
  slot: number;
  level: number;
  x: number;
  y: number;
  z: number;
  /** "Living room" */
  room: string;
}

export interface FrameSink {
  setPhotos(urls: readonly string[]): void;
  photoFrames(): FrameInfo[];
}

export interface AlbumView {
  ready: boolean;
  durable: boolean;
  photos: readonly PhotoMeta[];
  frames: readonly FrameChoice[];
  // Which photo shows in each frame now (null = its painting).
  shown: readonly (string | null)[];
  open: boolean;
  /** the photo open large, or null for the grid */
  selected: string | null;
  /** A short line for the user ("Hung in the living room."), or null */
  note: string | null;
  latest: string | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AlbumDeps {
  backend(): Promise<PhotoBackend>;
  storage: StorageLike | null;
  // A thumbnail for a stored picture (the move from the first album); null when it cannot decode.
  makeThumb(url: string): Promise<{ thumb: string; w: number; h: number } | null>;
  now(): number;
  max?: number;
}

export interface NewPhoto {
  full: string;
  thumb: string;
  w: number;
  h: number;
  place: string;
  filter: PhotoFilter;
}

const FULL_CACHE = 10;

export class PhotoAlbum {
  private album: Album = emptyAlbum();
  private backend: PhotoBackend | null = null;
  private loading: Promise<void> | null = null;
  private readonly full = new Map<string, string>();
  /** Photos the disk had no room for: they last this session only */
  private readonly sessionOnly = new Map<string, string>();
  private sink: FrameSink | null = null;
  private where: (() => { level: number; x: number; z: number } | null) | null = null;
  private view: AlbumView;
  private readonly listeners = new Set<() => void>();
  private frameJob = 0;
  canOpen: () => boolean = () => true;
  onOpenChange: ((open: boolean) => void) | null = null;

  constructor(private readonly deps: AlbumDeps) {
    this.view = this.makeView(false, true, false, null, null, null);
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = (): AlbumView => this.view;

  private makeView(
    ready: boolean,
    durable: boolean,
    open: boolean,
    selected: string | null,
    note: string | null,
    latest: string | null,
  ): AlbumView {
    return {
      ready,
      durable,
      photos: this.album.photos,
      frames: this.album.frames,
      shown: frameAssignments(this.album),
      open,
      selected: selected && this.album.photos.some((p) => p.id === selected) ? selected : null,
      note,
      latest,
    };
  }

  private set(change: Partial<Omit<AlbumView, 'photos' | 'frames' | 'shown'>> = {}): void {
    const v = { ...this.view, ...change };
    this.view = this.makeView(v.ready, v.durable, v.open, v.selected, v.note, v.latest);
    for (const fn of this.listeners) fn();
  }

  get photos(): readonly PhotoMeta[] {
    return this.album.photos;
  }

  get albumNow(): Album {
    return this.album;
  }

  /** Read the album (once): the database, the frame choices, and the first album's photos moved over */
  load(): Promise<void> {
    this.loading ??= this.loadNow();
    return this.loading;
  }

  private async loadNow(): Promise<void> {
    let backend: PhotoBackend;
    try {
      backend = await this.deps.backend();
    } catch {
      backend = new MemoryBackend(false);
    }
    this.backend = backend;
    const rows: unknown[] = await backend.loadMeta().catch(() => []);
    const max = this.deps.max ?? MAX_PHOTOS;
    const photos = normalizePhotos(rows, max);
    // anything past the cap (an older build kept more) goes now, so the database never grows past
    // it
    const kept = new Set(photos.map((p) => p.id));
    for (const r of rows) {
      const id = (r as { id?: unknown } | null)?.id;
      if (typeof id === 'string' && !kept.has(id)) void backend.remove(id).catch(() => undefined);
    }
    this.album = { photos, frames: parseFrames(this.read(FRAMES_KEY)) };
    await this.migrateLegacy();
    this.set({ ready: true, durable: backend.durable });
    this.applyFrames();
  }

  private read(key: string): string | null {
    try {
      return this.deps.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private async migrateLegacy(): Promise<void> {
    const legacy = parseLegacyAlbum(this.read(LEGACY_KEY));
    if (legacy.length === 0) return;
    for (const old of legacy) {
      if (this.album.photos.some((p) => p.id === old.id)) continue;
      const t = await this.deps.makeThumb(old.url).catch(() => null);
      if (!t) continue;
      const rec = validRecord({
        id: old.id,
        at: old.at,
        place: old.place,
        caption: '',
        fav: false,
        filter: 'none',
        w: t.w,
        h: t.h,
        thumb: t.thumb,
        full: old.url,
      });
      if (rec) await this.store(rec);
    }
    try {
      this.deps.storage?.removeItem(LEGACY_KEY);
    } catch {
      // it stays; the ids keep it from being moved twice
    }
  }

  // The house's frames, and where the user stands (for "hang in the nearest frame").
  attach(
    sink: FrameSink | null,
    where: (() => { level: number; x: number; z: number } | null) | null,
  ): void {
    this.sink = sink;
    this.where = where;
    void this.load().then(() => this.applyFrames());
  }

  connect(house: {
    sink: FrameSink;
    where: () => { level: number; x: number; z: number } | null;
    canOpen: () => boolean;
    onOpenChange: (open: boolean) => void;
  }): () => void {
    this.attach(house.sink, house.where);
    this.canOpen = house.canOpen;
    this.onOpenChange = house.onOpenChange;
    return () => {
      if (this.sink !== house.sink) return;
      this.close();
      this.attach(null, null);
      this.canOpen = () => true;
      this.onOpenChange = null;
    };
  }

  frameList(): FrameInfo[] {
    try {
      return (this.sink?.photoFrames() ?? []).filter((f) => f.slot >= 0 && f.slot < FRAME_SLOTS);
    } catch {
      return [];
    }
  }

  private applyFrames(): void {
    const sink = this.sink;
    if (!sink) return;
    const job = ++this.frameJob;
    const ids = frameAssignments(this.album);
    void Promise.all(ids.map((id) => (id ? this.fullUrl(id) : Promise.resolve(null)))).then(
      (urls) => {
        if (job !== this.frameJob) return;
        try {
          sink.setPhotos(urls.map((u) => u ?? ''));
        } catch {
          // the house is being rebuilt
        }
      },
    );
  }

  private saveFrames(): void {
    try {
      this.deps.storage?.setItem(FRAMES_KEY, JSON.stringify(this.album.frames));
    } catch {
      // the session remembers
    }
  }

  /** A photo's full picture (cached), or its thumbnail when the full one is gone, or null */
  async fullUrl(id: string): Promise<string | null> {
    const hit = this.full.get(id) ?? this.sessionOnly.get(id);
    if (hit) {
      this.full.delete(id);
      this.full.set(id, hit);
      return hit;
    }
    const url = (await this.backend?.loadFull(id).catch(() => null)) ?? null;
    if (!url) return this.album.photos.find((p) => p.id === id)?.thumb ?? null;
    this.full.set(id, url);
    while (this.full.size > FULL_CACHE) {
      const oldest = this.full.keys().next().value as string;
      this.full.delete(oldest);
    }
    return url;
  }

  /** write a record, making room when the disk is full; false when it only lasts the session */
  private async store(rec: PhotoRecord): Promise<boolean> {
    const added = addPhoto(this.album, rec, this.deps.max ?? MAX_PHOTOS);
    if (!added.ok) return false;
    this.album = added.album;
    for (const id of added.evicted) await this.forget(id);
    const backend = this.backend;
    if (!backend) return false;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await backend.put(rec);
        return backend.durable;
      } catch (e) {
        if (!(e instanceof QuotaError)) break;
        // no room on the disk: the oldest photo that may go makes room, then try again
        const victim = evictionOrder(this.album).find((id) => id !== rec.id);
        if (!victim) break;
        this.album = removePhoto(this.album, victim);
        await this.forget(victim);
      }
    }
    this.sessionOnly.set(rec.id, rec.full);
    return false;
  }

  private async forget(id: string): Promise<void> {
    this.full.delete(id);
    this.sessionOnly.delete(id);
    try {
      await this.backend?.remove(id);
    } catch {
      // gone from the album; the row is dropped on the next load past the cap
    }
  }

  async add(p: NewPhoto): Promise<PhotoMeta | null> {
    await this.load();
    const now = this.deps.now();
    const rec = validRecord({
      id: newPhotoId(now, Math.random()),
      at: now,
      place: p.place,
      caption: '',
      fav: false,
      filter: p.filter,
      w: p.w,
      h: p.h,
      thumb: p.thumb,
      full: p.full,
    });
    if (!rec) {
      this.set({ note: 'The camera could not keep that one.' });
      return null;
    }
    const check = addPhoto(this.album, rec, this.deps.max ?? MAX_PHOTOS);
    if (!check.ok) {
      this.set({
        note:
          check.reason === 'full'
            ? 'Your album is full of favourites and framed photos. Delete one, or un-favourite one, to make room.'
            : 'The camera could not keep that one.',
      });
      return null;
    }
    const durable = await this.store(rec);
    const meta = this.album.photos.find((x) => x.id === rec.id) ?? null;
    this.set({
      latest: meta?.id ?? null,
      durable: this.backend?.durable === true && this.sessionOnly.size === 0,
      note: durable
        ? null
        : this.backend?.durable
          ? 'No room left on this computer: this photo lasts until you close Crew.'
          : null,
    });
    this.applyFrames();
    return meta;
  }

  async remove(id: string): Promise<void> {
    if (!this.album.photos.some((p) => p.id === id)) return;
    const wasFramed = this.album.frames.includes(id);
    this.album = removePhoto(this.album, id);
    await this.forget(id);
    if (wasFramed) this.saveFrames();
    this.set({ note: 'Photo deleted.' });
    this.applyFrames();
  }

  async favourite(id: string, fav: boolean): Promise<void> {
    this.album = setFavourite(this.album, id, fav);
    await this.persistMeta(id);
    this.set();
  }

  async caption(id: string, text: string): Promise<void> {
    this.album = setCaption(this.album, id, text);
    await this.persistMeta(id);
    this.set();
  }

  private async persistMeta(id: string): Promise<void> {
    const meta = this.album.photos.find((p) => p.id === id);
    if (!meta || this.sessionOnly.has(id)) return;
    try {
      await this.backend?.putMeta(meta);
    } catch {
      // the session keeps it
    }
  }

  hang(id: string, slot: number): void {
    const before = this.album;
    this.album = hangPhoto(this.album, id, slot);
    if (this.album === before) return;
    this.saveFrames();
    const room = this.frameList().find((f) => f.slot === slot)?.room;
    this.set({ note: room ? `Hung in the ${room.toLowerCase()}.` : `Hung in frame ${slot + 1}.` });
    this.applyFrames();
  }

  /** Hang a photo in the frame nearest the user; false when the house has no photo frame */
  hangNearest(id: string): boolean {
    const from = this.where?.() ?? null;
    const frames = this.frameList();
    const slot = from ? nearestFrame(frames, from) : (frames[0]?.slot ?? null);
    if (slot === null) {
      this.set({ note: 'This house has no picture frame to hang it in yet.' });
      return false;
    }
    this.hang(id, slot);
    return true;
  }

  /** A frame back to the newest photos, or to its painting */
  setFrame(slot: number, choice: 'auto' | 'paint'): void {
    this.album = setFrame(this.album, slot, choice);
    this.saveFrames();
    this.set({
      note: choice === 'paint' ? 'The painting is back.' : 'That frame shows your newest photos.',
    });
    this.applyFrames();
  }

  open(photoId?: string | null): boolean {
    if (!this.view.open && !this.canOpen()) return false;
    void this.load();
    const was = this.view.open;
    this.set({ open: true, selected: photoId ?? null, note: null });
    if (!was) this.onOpenChange?.(true);
    return true;
  }

  close(): void {
    if (!this.view.open) return;
    this.set({ open: false, selected: null, note: null });
    this.onOpenChange?.(false);
  }

  toggle(): void {
    if (this.view.open) this.close();
    else this.open();
  }

  select(id: string | null): void {
    this.set({ selected: id });
  }

  step(dir: 1 | -1): void {
    const list = this.album.photos;
    const i = list.findIndex((p) => p.id === this.view.selected);
    if (i < 0 || list.length === 0) return;
    const next = list[(i + dir + list.length) % list.length];
    if (next) this.set({ selected: next.id });
  }

  say(note: string | null): void {
    this.set({ note });
  }
}

let shared: PhotoAlbum | null = null;

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The house's album (made on first use; it reads the database then) */
export function photoAlbum(): PhotoAlbum {
  if (!shared) {
    shared = new PhotoAlbum({
      backend: openPhotoBackend,
      storage: browserStorage(),
      makeThumb: thumbOf,
      now: () => Date.now(),
    });
    void shared.load();
  }
  return shared;
}

export function openPhotoAlbum(photoId?: string): boolean {
  return photoAlbum().open(photoId ?? null);
}
