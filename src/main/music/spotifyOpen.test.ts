import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeTempDir } from './musicFixtures';
import { openSpotifyShortcut, spotifyAddressFor } from './spotifyOpen';

const ID = '37i9dQZF1DXcBWIGoYBM5M';
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('spotifyAddressFor', () => {
  it('builds the address for each allowed kind', () => {
    for (const kind of ['playlist', 'album', 'track', 'artist']) {
      expect(spotifyAddressFor({ kind, id: ID })).toBe(`spotify:${kind}:${ID}`);
    }
  });

  it('refuses anything else a window could send', () => {
    const bad: unknown[] = [
      null,
      undefined,
      'spotify:playlist:' + ID,
      'https://open.spotify.com/playlist/' + ID,
      [],
      {},
      { kind: 'playlist' },
      { id: ID },
      { kind: 'user', id: ID },
      { kind: 'playlist', id: `${ID}/../../x` },
      { kind: 'playlist', id: `${ID}\n` },
      { kind: 'playlist:../../', id: ID },
      { kind: 'http', id: ID },
      { kind: ['playlist'], id: ID },
      { kind: 'playlist', id: [ID] },
      { kind: 'playlist', id: 'x'.repeat(23) },
    ];
    for (const raw of bad) expect(spotifyAddressFor(raw), JSON.stringify(raw)).toBeNull();
  });

  it('ignores extra fields instead of passing them on', () => {
    expect(spotifyAddressFor({ kind: 'album', id: ID, uri: 'calc.exe', args: ['--x'] })).toBe(
      `spotify:album:${ID}`,
    );
  });
});

describe('openSpotifyShortcut', () => {
  it('hands only the built address to the system', async () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const result = await openSpotifyShortcut(
      { kind: 'playlist', id: ID, name: 'ignored' },
      { openExternal, devSink: undefined, isPackaged: true },
    );
    expect(result).toEqual({ ok: true });
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledWith(`spotify:playlist:${ID}`);
  });

  it('opens nothing for a bad shortcut and says so', async () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const result = await openSpotifyShortcut(
      { kind: 'playlist', id: 'bad id; calc' },
      { openExternal, devSink: undefined, isPackaged: true },
    );
    expect(result.ok).toBe(false);
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('says plainly when the system could not open it', async () => {
    const result = await openSpotifyShortcut(
      { kind: 'track', id: ID },
      {
        openExternal: () => Promise.reject(new Error('no handler')),
        devSink: undefined,
        isPackaged: true,
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Spotify/);
  });

  it('writes the address to the dev file instead of opening it, in an unpackaged run only', async () => {
    const dir = makeTempDir();
    dirs.push(dir);
    const sink = join(dir, 'links.txt');
    const openExternal = vi.fn(() => Promise.resolve());
    await openSpotifyShortcut(
      { kind: 'album', id: ID },
      { openExternal, devSink: sink, isPackaged: false },
    );
    expect(openExternal).not.toHaveBeenCalled();
    expect(readFileSync(sink, 'utf8')).toBe(`spotify:album:${ID}\n`);

    await openSpotifyShortcut(
      { kind: 'album', id: ID },
      { openExternal, devSink: sink, isPackaged: true },
    );
    expect(openExternal).toHaveBeenCalledWith(`spotify:album:${ID}`); // a packaged app ignores the dev file
  });
});
