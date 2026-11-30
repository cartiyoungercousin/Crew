// The face portraits' disk cache (smoothness pass)

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface PortraitStore {
  entries(): [string, string][];
  set(key: string, url: string, signature?: string): void;
  signature(key: string): string | null;
  // Stamp a kept picture that has no signature yet (it is trusted as it is).
  stamp(key: string, signature: string): void;
  removePrefix(prefix: string): void;
}

// Bump when the way a portrait is drawn changes, so older pictures are not kept.
export const PORTRAIT_STORE_VERSION = 2;

export function definitionSignature(def: unknown): string {
  const text = JSON.stringify(def) ?? '';
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}
const MAX_ENTRIES = 64;
const MAX_URL_LENGTH = 120_000;

export function createPortraitStore(
  storage: StorageLike | null,
  storageKey = 'crew.portraits',
  maxEntries = MAX_ENTRIES,
): PortraitStore {
  const key = `${storageKey}.v${PORTRAIT_STORE_VERSION}`;
  let items: [string, string, string?][] | null = null;
  let scheduled = false;

  const load = (): [string, string, string?][] => {
    if (items) return items;
    items = [];
    try {
      const parsed: unknown = JSON.parse(storage?.getItem(key) ?? 'null');
      if (Array.isArray(parsed))
        for (const row of parsed)
          if (
            Array.isArray(row) &&
            typeof row[0] === 'string' &&
            typeof row[1] === 'string' &&
            row[1].startsWith('data:image/')
          )
            items.push(typeof row[2] === 'string' ? [row[0], row[1], row[2]] : [row[0], row[1]]);
    } catch {
      // a corrupt value is the same as nothing kept
    }
    return items;
  };

  // writes are coalesced into one at the end of the current task (a burst of draws stringifies
  // once).
  const flush = (): void => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      try {
        storage?.setItem(key, JSON.stringify(load()));
      } catch {
        // storage full or blocked: the portraits are simply redrawn next time
      }
    });
  };

  return {
    entries: () => load().map((row): [string, string] => [row[0], row[1]]),
    signature: (k) => load().find((row) => row[0] === k)?.[2] ?? null,
    stamp(k, signature) {
      const row = load().find((r) => r[0] === k);
      if (!row || row[2] === signature) return;
      row[2] = signature;
      flush();
    },
    set(k, url, signature) {
      if (url.length > MAX_URL_LENGTH || !url.startsWith('data:image/')) return;
      const list = load();
      const at = list.findIndex((row) => row[0] === k);
      if (at >= 0) {
        if (list[at]![1] === url) {
          if (signature !== undefined && list[at]![2] !== signature) {
            list[at]![2] = signature;
            flush();
          }
          return;
        }
        list.splice(at, 1);
      }
      list.push(signature === undefined ? [k, url] : [k, url, signature]);
      while (list.length > maxEntries) list.shift();
      flush();
    },
    removePrefix(prefix) {
      const list = load();
      const kept = list.filter((row) => !row[0].startsWith(prefix));
      if (kept.length === list.length) return;
      items = kept;
      flush();
    },
  };
}
