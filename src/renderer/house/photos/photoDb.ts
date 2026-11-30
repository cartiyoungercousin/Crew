import type { PhotoMeta, PhotoRecord } from './albumModel';

export class QuotaError extends Error {
  constructor() {
    super('no room left for photos on this computer');
    this.name = 'QuotaError';
  }
}

export interface PhotoBackend {
  /** False when the photos only last this session */
  readonly durable: boolean;
  loadMeta(): Promise<unknown[]>;
  loadFull(id: string): Promise<string | null>;
  put(rec: PhotoRecord): Promise<void>;
  putMeta(meta: PhotoMeta): Promise<void>;
  remove(id: string): Promise<void>;
}

/** The session-only album (tests, and the fallback when the database cannot open) */
export class MemoryBackend implements PhotoBackend {
  readonly durable: boolean;
  readonly meta = new Map<string, PhotoMeta>();
  readonly full = new Map<string, string>();
  quota = Infinity;

  constructor(durable = false) {
    this.durable = durable;
  }

  private used(): number {
    let n = 0;
    for (const v of this.full.values()) n += v.length;
    for (const m of this.meta.values()) n += m.thumb.length;
    return n;
  }

  loadMeta(): Promise<unknown[]> {
    return Promise.resolve([...this.meta.values()]);
  }

  loadFull(id: string): Promise<string | null> {
    return Promise.resolve(this.full.get(id) ?? null);
  }

  put(rec: PhotoRecord): Promise<void> {
    if (this.used() + rec.full.length + rec.thumb.length > this.quota)
      return Promise.reject(new QuotaError());
    const { full, ...meta } = rec;
    this.meta.set(rec.id, meta);
    this.full.set(rec.id, full);
    return Promise.resolve();
  }

  putMeta(meta: PhotoMeta): Promise<void> {
    if (this.meta.has(meta.id)) this.meta.set(meta.id, meta);
    return Promise.resolve();
  }

  remove(id: string): Promise<void> {
    this.meta.delete(id);
    this.full.delete(id);
    return Promise.resolve();
  }
}

const DB_NAME = 'crew-house-photos';
const DB_VERSION = 1;

function isQuota(e: unknown): boolean {
  const name = (e as { name?: unknown } | null)?.name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('photo database request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(isQuota(tx.error) ? new QuotaError() : (tx.error ?? new Error('aborted')));
    tx.onerror = () =>
      reject(isQuota(tx.error) ? new QuotaError() : (tx.error ?? new Error('failed')));
  });
}

export class IdbBackend implements PhotoBackend {
  readonly durable = true;
  private constructor(private readonly db: IDBDatabase) {}

  /** Open (and on the first run create) the database; rejects when it cannot be opened */
  static async open(): Promise<IdbBackend> {
    if (typeof indexedDB === 'undefined') throw new Error('no IndexedDB');
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('full')) db.createObjectStore('full', { keyPath: 'id' });
    };
    const db = await req(open);
    return new IdbBackend(db);
  }

  async loadMeta(): Promise<unknown[]> {
    const tx = this.db.transaction('meta', 'readonly');
    return (await req(tx.objectStore('meta').getAll())) as unknown[];
  }

  async loadFull(id: string): Promise<string | null> {
    const tx = this.db.transaction('full', 'readonly');
    const row = (await req(tx.objectStore('full').get(id))) as { url?: unknown } | undefined;
    return typeof row?.url === 'string' ? row.url : null;
  }

  async put(rec: PhotoRecord): Promise<void> {
    const { full, ...meta } = rec;
    try {
      const tx = this.db.transaction(['meta', 'full'], 'readwrite');
      tx.objectStore('full').put({ id: rec.id, url: full });
      tx.objectStore('meta').put(meta);
      await done(tx);
    } catch (e) {
      throw isQuota(e) || e instanceof QuotaError ? new QuotaError() : e;
    }
  }

  async putMeta(meta: PhotoMeta): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put(meta);
    await done(tx);
  }

  async remove(id: string): Promise<void> {
    const tx = this.db.transaction(['meta', 'full'], 'readwrite');
    tx.objectStore('meta').delete(id);
    tx.objectStore('full').delete(id);
    await done(tx);
  }
}

export async function openPhotoBackend(): Promise<PhotoBackend> {
  try {
    return await IdbBackend.open();
  } catch {
    return new MemoryBackend(false);
  }
}
