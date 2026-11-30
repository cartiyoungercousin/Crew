import { describe, expect, it } from 'vitest';
import {
  addShortcut,
  cleanShortcutName,
  isSpotifyShortcutList,
  MAX_SPOTIFY_SHORTCUTS,
  parseSpotifyLink,
  spotifyUri,
  type SpotifyShortcut,
} from './spotify';

const ID = '37i9dQZF1DXcBWIGoYBM5M'; // 22 characters, the shape of a real id
const ID2 = '4uLU6hMCjMI75M1A2tKUQC';

describe('parseSpotifyLink', () => {
  it('reads a web link for each allowed kind', () => {
    for (const kind of ['playlist', 'album', 'track', 'artist'] as const) {
      expect(parseSpotifyLink(`https://open.spotify.com/${kind}/${ID}`)).toEqual({ kind, id: ID });
    }
  });

  it('ignores the tracking tail, a trailing slash and a language part', () => {
    expect(parseSpotifyLink(`https://open.spotify.com/playlist/${ID}?si=abc123&x=1`)).toEqual({
      kind: 'playlist',
      id: ID,
    });
    expect(parseSpotifyLink(`https://open.spotify.com/playlist/${ID}/`)).toEqual({
      kind: 'playlist',
      id: ID,
    });
    expect(parseSpotifyLink(`https://open.spotify.com/intl-de/album/${ID}#top`)).toEqual({
      kind: 'album',
      id: ID,
    });
    expect(parseSpotifyLink(`  https://open.spotify.com/track/${ID}  `)).toEqual({
      kind: 'track',
      id: ID,
    });
  });

  it('reads a spotify: address', () => {
    expect(parseSpotifyLink(`spotify:playlist:${ID}`)).toEqual({ kind: 'playlist', id: ID });
    expect(parseSpotifyLink(`spotify:artist:${ID2}`)).toEqual({ kind: 'artist', id: ID2 });
  });

  it('refuses kinds that are not on the list', () => {
    for (const kind of ['user', 'show', 'episode', 'search', 'genre', 'local', 'PLAYLIST', '']) {
      expect(parseSpotifyLink(`https://open.spotify.com/${kind}/${ID}`), kind).toBeNull();
      expect(parseSpotifyLink(`spotify:${kind}:${ID}`), kind).toBeNull();
    }
  });

  it('refuses another host, scheme, port or credentials', () => {
    const bad = [
      `http://open.spotify.com/playlist/${ID}`,
      `https://open.spotify.com.evil.com/playlist/${ID}`,
      `https://evil.com/open.spotify.com/playlist/${ID}`,
      `https://spotify.com/playlist/${ID}`,
      `https://open.spotify.com:8443/playlist/${ID}`,
      `https://user:pw@open.spotify.com/playlist/${ID}`,
      `https://OPEN.SPOTIFY.COM.evil.com/playlist/${ID}`,
      `ftp://open.spotify.com/playlist/${ID}`,
      `javascript:alert(1)//open.spotify.com/playlist/${ID}`,
      `file:///C:/Windows/System32/calc.exe`,
      `//open.spotify.com/playlist/${ID}`,
    ];
    for (const link of bad) expect(parseSpotifyLink(link), link).toBeNull();
  });

  it('refuses a wrong id', () => {
    const bad = [
      'short',
      `${ID}x`, // 23 characters
      ID.slice(0, 21),
      `${ID.slice(0, 21)}!`,
      `${ID.slice(0, 20)}..`,
      `${ID.slice(0, 20)}%20`,
      `../${ID.slice(3)}`,
    ];
    for (const id of bad) {
      expect(parseSpotifyLink(`https://open.spotify.com/playlist/${id}`), id).toBeNull();
      expect(parseSpotifyLink(`spotify:playlist:${id}`), id).toBeNull();
    }
  });

  it('refuses extra path, injected text and control characters', () => {
    const bad = [
      `https://open.spotify.com/playlist/${ID}/extra`,
      `https://open.spotify.com/playlist`,
      `https://open.spotify.com/`,
      `https://open.spotify.com/playlist/${ID}/../../x`,
      `spotify:playlist:${ID}:extra`,
      `spotify:playlist:${ID} --flag`,
      `spotify:playlist:${ID}\nspotify:album:${ID2}`,
      `https://open.spotify.com/playlist/${ID}\r\nHost: evil`,
      `spotify:playlist:${ID}\u0000`,
      `spotify:playlist:${ID}&calc`,
      `spotify:playlist:${ID}"; rm -rf /`,
      `spotify:user:someone:playlist:${ID}`,
      `spotify://playlist/${ID}`,
      `Spotify:playlist:${ID}`,
      'https://open.spotify.com/playlist/' + 'a'.repeat(400),
    ];
    for (const link of bad) expect(parseSpotifyLink(link), link).toBeNull();
  });

  it('refuses anything that is not text', () => {
    for (const value of [null, undefined, 42, {}, [], true]) {
      expect(parseSpotifyLink(value)).toBeNull();
    }
    expect(parseSpotifyLink('')).toBeNull();
    expect(parseSpotifyLink('   ')).toBeNull();
  });
});

describe('spotifyUri', () => {
  it('builds the address from the pieces', () => {
    expect(spotifyUri({ kind: 'playlist', id: ID })).toBe(`spotify:playlist:${ID}`);
  });

  it('refuses a kind or id that does not pass, so nothing else is ever handed to the system', () => {
    expect(spotifyUri({ kind: 'user', id: ID })).toBeNull();
    expect(spotifyUri({ kind: 'playlist', id: `${ID}:x` })).toBeNull();
    expect(spotifyUri({ kind: 'playlist\n', id: ID })).toBeNull();
    expect(spotifyUri({ kind: 'playlist', id: 'x'.repeat(22) + '/' })).toBeNull();
    expect(spotifyUri({ kind: undefined, id: ID })).toBeNull();
    expect(spotifyUri({ kind: 'playlist', id: 7 })).toBeNull();
  });
});

describe('shortcut names', () => {
  it('trims, flattens control characters and caps the length', () => {
    expect(cleanShortcutName('  Deep   focus  ', 'playlist')).toBe('Deep focus');
    expect(cleanShortcutName('a\nb\tc', 'album')).toBe('a b c');
    expect(cleanShortcutName('x'.repeat(100), 'track')).toHaveLength(40);
  });

  it('falls back to the kind when there is no name', () => {
    expect(cleanShortcutName('', 'playlist')).toBe('Playlist');
    expect(cleanShortcutName('   ', 'artist')).toBe('Artist');
    expect(cleanShortcutName(undefined, 'album')).toBe('Album');
  });
});

describe('addShortcut', () => {
  it('adds a valid link under the owner’s name', () => {
    const result = addShortcut([], `https://open.spotify.com/playlist/${ID}?si=1`, 'Coding');
    expect(result).toEqual({ ok: true, list: [{ kind: 'playlist', id: ID, name: 'Coding' }] });
  });

  it('says why a link was refused', () => {
    const bad = addShortcut([], 'https://example.com', 'x');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/Spotify link/);
  });

  it('refuses a duplicate and a ninth shortcut', () => {
    const one: SpotifyShortcut = { kind: 'playlist', id: ID, name: 'A' };
    expect(addShortcut([one], `spotify:playlist:${ID}`, 'B').ok).toBe(false);
    const full: SpotifyShortcut[] = Array.from({ length: MAX_SPOTIFY_SHORTCUTS }, (_, i) => ({
      kind: 'playlist',
      id: `${String(i).padStart(2, '0')}${ID.slice(2)}`,
      name: `P${i}`,
    }));
    const result = addShortcut(full, `spotify:album:${ID2}`, 'Nine');
    expect(result.ok).toBe(false);
  });
});

describe('the setting’s validator', () => {
  const ok: SpotifyShortcut = { kind: 'playlist', id: ID, name: 'Coding' };

  it('accepts an empty list and valid shortcuts', () => {
    expect(isSpotifyShortcutList([])).toBe(true);
    expect(isSpotifyShortcutList([ok, { kind: 'album', id: ID2, name: 'Album' }])).toBe(true);
  });

  it('refuses more than eight, duplicates, extra keys and bad parts', () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({
      kind: 'playlist',
      id: `${String(i).padStart(2, '0')}${ID.slice(2)}`,
      name: 'x',
    }));
    expect(isSpotifyShortcutList(nine)).toBe(false);
    expect(isSpotifyShortcutList([ok, ok])).toBe(false);
    expect(isSpotifyShortcutList([{ ...ok, extra: 'x' }])).toBe(false);
    expect(isSpotifyShortcutList([{ ...ok, kind: 'user' }])).toBe(false);
    expect(isSpotifyShortcutList([{ ...ok, id: 'nope' }])).toBe(false);
    expect(isSpotifyShortcutList([{ ...ok, name: '' }])).toBe(false);
    expect(isSpotifyShortcutList([{ ...ok, name: 'x'.repeat(41) }])).toBe(false);
    expect(isSpotifyShortcutList([{ kind: 'playlist', id: ID }])).toBe(false);
    expect(isSpotifyShortcutList('x')).toBe(false);
    expect(isSpotifyShortcutList(null)).toBe(false);
  });
});
