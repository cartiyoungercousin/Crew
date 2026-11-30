import { describe, expect, it, vi } from 'vitest';
import {
  shareNatively,
  shareToSite,
  type ShareNativeDeps,
  type ShareSiteDeps,
} from './wrappedShare';

// The smallest valid PNG header: signature, IHDR of w x h (readPng looks no further).
function png(width = 1080, height = 1920): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function siteDeps(over: Partial<ShareSiteDeps> = {}) {
  const order: string[] = [];
  const deps: ShareSiteDeps = {
    writeImage: vi.fn(() => {
      order.push('copy');
      return true;
    }),
    open: vi.fn(() => {
      order.push('open');
      return Promise.resolve();
    }),
    ...over,
  };
  return { deps, order };
}

describe('Post to X / LinkedIn', () => {
  it('copies the picture first, then opens X with the line', async () => {
    const { deps, order } = siteDeps();
    const r = await shareToSite(deps, { png: png(), target: 'x', text: 'My week: 12.4M tokens' });
    expect(r).toEqual({ ok: true });
    expect(order).toEqual(['copy', 'open']);
    expect(deps.open).toHaveBeenCalledWith(
      'https://x.com/intent/post?text=My%20week%3A%2012.4M%20tokens',
    );
  });

  it('opens LinkedIn on the feed, without the text', async () => {
    const { deps } = siteDeps();
    await shareToSite(deps, { png: png(), target: 'linkedin', text: 'hello' });
    expect(deps.open).toHaveBeenCalledWith('https://www.linkedin.com/feed/');
  });

  it('never takes an address from the window: a link in the text or the target is not followed', async () => {
    const { deps } = siteDeps();
    const sneaky = await shareToSite(deps, {
      png: png(),
      target: 'x',
      text: 'https://evil.example/&text=1',
      url: 'https://evil.example',
    });
    expect(sneaky).toEqual({ ok: true });
    const opened = vi.mocked(deps.open).mock.calls.map((c) => c[0]);
    expect(opened).toHaveLength(1);
    expect(new URL(opened[0]!).hostname).toBe('x.com');
    const other = await shareToSite(deps, { png: png(), target: 'https://evil.example', text: '' });
    expect(other).toEqual({ ok: false, code: 'bad_link' });
    expect(deps.open).toHaveBeenCalledTimes(1);
  });

  it('copies and opens nothing for something that is not a PNG', async () => {
    const { deps } = siteDeps();
    for (const bad of [
      undefined,
      null,
      {},
      { png: new Uint8Array(10), target: 'x', text: '' },
      { png: 'x', target: 'x' },
    ]) {
      expect(await shareToSite(deps, bad)).toEqual({ ok: false, code: 'bad_image' });
    }
    expect(deps.writeImage).not.toHaveBeenCalled();
    expect(deps.open).not.toHaveBeenCalled();
  });

  it('does not open the browser when the picture could not be copied', async () => {
    const { deps } = siteDeps({ writeImage: () => false });
    expect(await shareToSite(deps, { png: png(), target: 'x', text: '' })).toEqual({
      ok: false,
      code: 'unavailable',
    });
    const thrown = siteDeps({
      writeImage: () => {
        throw new Error('no clipboard');
      },
    });
    expect(await shareToSite(thrown.deps, { png: png(), target: 'x', text: '' })).toEqual({
      ok: false,
      code: 'unavailable',
    });
    expect(deps.open).not.toHaveBeenCalled();
    expect(thrown.deps.open).not.toHaveBeenCalled();
  });

  it('says so when the browser cannot be opened (the picture is already copied)', async () => {
    const { deps } = siteDeps({ open: () => Promise.reject(new Error('no handler')) });
    expect(await shareToSite(deps, { png: png(), target: 'x', text: '' })).toEqual({
      ok: false,
      code: 'open_failed',
    });
    expect(deps.writeImage).toHaveBeenCalledTimes(1);
  });
});

function nativeDeps(platform: string, over: Partial<ShareNativeDeps> = {}) {
  const written: { name: string; bytes: number }[] = [];
  const removed: string[] = [];
  let done: (() => void) | null = null;
  const deps: ShareNativeDeps = {
    platform,
    writeTemp: (name, bytes) => {
      written.push({ name, bytes: bytes.length });
      return `/userData/share-tmp/${name}`;
    },
    popup: (_path, d) => {
      done = d;
    },
    remove: (path) => removed.push(path),
    ...over,
  };
  return { deps, written, removed, close: () => done?.() };
}

describe('Share... (the system share menu)', () => {
  it('on a Mac writes the picture to the temp folder, shows the menu on it and deletes it when the menu closes', async () => {
    const { deps, written, removed, close } = nativeDeps('darwin');
    const r = shareNatively(deps, { png: png(), fileName: 'crew-wrapped-this-week-x-post.png' });
    expect(r).toEqual({ ok: true });
    expect(written).toEqual([{ name: 'crew-wrapped-this-week-x-post.png', bytes: 64 }]);
    expect(removed).toEqual([]); // the menu is still open
    close();
    expect(removed).toEqual(['/userData/share-tmp/crew-wrapped-this-week-x-post.png']);
  });

  it('only ever uses a plain file name inside the temp folder', () => {
    const { deps, written } = nativeDeps('darwin');
    shareNatively(deps, { png: png(), fileName: '../../../etc/cron.d/evil name.sh' });
    expect(written[0]!.name).toMatch(/^[A-Za-z0-9._-]+\.png$/);
    expect(written[0]!.name).not.toContain('/');
  });

  it('does nothing on Windows or Linux', () => {
    for (const platform of ['win32', 'linux']) {
      const { deps, written } = nativeDeps(platform);
      expect(shareNatively(deps, { png: png(), fileName: 'a.png' })).toEqual({
        ok: false,
        code: 'unsupported',
      });
      expect(written).toEqual([]);
    }
  });

  it('writes nothing for something that is not a PNG', () => {
    const { deps, written } = nativeDeps('darwin');
    expect(shareNatively(deps, { png: new Uint8Array(40), fileName: 'a.png' })).toEqual({
      ok: false,
      code: 'bad_image',
    });
    expect(written).toEqual([]);
  });

  it('cleans up when the menu cannot open, and reports a failed write', () => {
    const failing = nativeDeps('darwin', {
      popup: () => {
        throw new Error('no window');
      },
    });
    expect(shareNatively(failing.deps, { png: png(), fileName: 'a.png' })).toEqual({
      ok: false,
      code: 'failed',
    });
    expect(failing.removed).toEqual(['/userData/share-tmp/a.png']);
    const noDisk = nativeDeps('darwin', {
      writeTemp: () => {
        throw new Error('disk full');
      },
    });
    expect(shareNatively(noDisk.deps, { png: png(), fileName: 'a.png' })).toEqual({
      ok: false,
      code: 'failed',
    });
  });
});
