import { describe, expect, it } from 'vitest';
import {
  createPortraitStore,
  definitionSignature,
  PORTRAIT_STORE_VERSION,
  type StorageLike,
} from './portraitStore';

const png = (n: number) => `data:image/png;base64,${'A'.repeat(n)}`;

function memory(
  initial: Record<string, string> = {},
): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}
const flush = () => new Promise<void>((r) => queueMicrotask(r));
const KEY = `crew.portraits.v${PORTRAIT_STORE_VERSION}`;

describe('portrait store', () => {
  it('keeps a portrait across a restart', async () => {
    const disk = memory();
    const a = createPortraitStore(disk);
    a.set('theo#0', png(10));
    a.set('maya#0', png(12));
    await flush();
    const b = createPortraitStore(disk);
    expect(b.entries()).toEqual([
      ['theo#0', png(10)],
      ['maya#0', png(12)],
    ]);
  });

  it('writes once for a burst of draws', async () => {
    let writes = 0;
    const disk = memory();
    const counted: StorageLike = {
      getItem: (k) => disk.getItem(k),
      setItem: (k, v) => {
        writes++;
        disk.setItem(k, v);
      },
    };
    const s = createPortraitStore(counted);
    for (let i = 0; i < 9; i++) s.set(`c${i}#0`, png(5));
    await flush();
    expect(writes).toBe(1);
  });

  it('replaces an entry and puts it last; the oldest go first past the limit', () => {
    const s = createPortraitStore(memory(), 'k', 3);
    s.set('a', png(1));
    s.set('b', png(2));
    s.set('c', png(3));
    s.set('a', png(4));
    s.set('d', png(5));
    expect(s.entries().map((e) => e[0])).toEqual(['c', 'a', 'd']);
  });

  it('forgets every look of a character by prefix', () => {
    const s = createPortraitStore(memory());
    s.set('theo#0', png(1));
    s.set('theo#1', png(2));
    s.set('maya#0', png(3));
    s.removePrefix('theo#');
    expect(s.entries().map((e) => e[0])).toEqual(['maya#0']);
  });

  it('keeps the signature of the definition a picture was drawn from, across a restart', async () => {
    const disk = memory();
    const a = createPortraitStore(disk);
    a.set('theo#0', png(10), 'abc');
    a.set('maya#0', png(12));
    expect(a.signature('theo#0')).toBe('abc');
    expect(a.signature('maya#0')).toBeNull();
    expect(a.signature('nobody#0')).toBeNull();
    a.stamp('maya#0', 'def');
    a.stamp('theo#0', 'zzz');
    await flush();
    const b = createPortraitStore(disk);
    expect(b.signature('maya#0')).toBe('def');
    expect(b.signature('theo#0')).toBe('zzz');
    expect(b.entries()).toEqual([
      ['theo#0', png(10)],
      ['maya#0', png(12)],
    ]);
  });

  it('a redrawn picture takes the new signature, an identical one only updates it, and old rows without one still load', async () => {
    const s = createPortraitStore(memory({ [KEY]: JSON.stringify([['old#0', png(4)]]) }));
    expect(s.entries()).toEqual([['old#0', png(4)]]);
    expect(s.signature('old#0')).toBeNull();
    s.set('old#0', png(4), 'sig1');
    expect(s.signature('old#0')).toBe('sig1');
    s.set('old#0', png(5), 'sig2');
    expect(s.signature('old#0')).toBe('sig2');
    expect(s.entries()).toEqual([['old#0', png(5)]]);
  });

  it('refuses things that are not small images', () => {
    const s = createPortraitStore(memory());
    s.set('x', 'https://example.com/a.png');
    s.set('y', png(200_000));
    expect(s.entries()).toEqual([]);
  });

  it('a corrupt, wrong-shaped or missing storage is an empty cache, and a failing write is silent', async () => {
    expect(createPortraitStore(memory({ [KEY]: '{oops' })).entries()).toEqual([]);
    expect(createPortraitStore(memory({ [KEY]: '{"a":1}' })).entries()).toEqual([]);
    expect(
      createPortraitStore(
        memory({ [KEY]: '[["a",5],["b","data:image/png;base64,QQ"]]' }),
      ).entries(),
    ).toEqual([['b', 'data:image/png;base64,QQ']]);
    const nothing = createPortraitStore(null);
    nothing.set('a', png(3));
    await flush();
    expect(nothing.entries()).toEqual([['a', png(3)]]);
    const full = createPortraitStore({
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    full.set('a', png(3));
    await expect(flush()).resolves.toBeUndefined();
  });
});

describe('definitionSignature', () => {
  it('is stable for the same definition and changes when any part of it does', () => {
    const def = { id: 'theo', model: 'theo.vrm', scale: 1, portrait: { zoom: 1.1 } };
    expect(definitionSignature(def)).toBe(definitionSignature({ ...def }));
    expect(definitionSignature(def)).toMatch(/^[0-9a-f]{8}$/);
    expect(definitionSignature({ ...def, model: 'theo2.vrm' })).not.toBe(definitionSignature(def));
    expect(definitionSignature({ ...def, scale: 1.1 })).not.toBe(definitionSignature(def));
    expect(definitionSignature({ ...def, portrait: { zoom: 1.2 } })).not.toBe(
      definitionSignature(def),
    );
    expect(definitionSignature(undefined)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('no timer redraws the kept pictures', () => {
  it('the portrait code has no idle timer, input listener or sweep of redraws (each stalled the main thread for 0.25 to 0.6 s)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(join(import.meta.dirname, 'characterPortrait.ts'), 'utf8');
    expect(source).not.toMatch(
      /addEventListener\(\s*type|pointermove|QUIET_|scheduleRevalidate|quietJobs/,
    );
    expect(source).not.toMatch(/setInterval/);
    // a kept picture is only drawn again when its definition changed (verifyPortrait)
    expect(source).toContain('export function verifyPortrait(');
  });
});
