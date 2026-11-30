export const SPOTIFY_KINDS = ['playlist', 'album', 'track', 'artist'] as const;
export type SpotifyKind = (typeof SPOTIFY_KINDS)[number];

export const MAX_SPOTIFY_SHORTCUTS = 8;
export const MAX_SPOTIFY_NAME = 40;
const MAX_LINK_LENGTH = 300;

const ID = /^[A-Za-z0-9]{22}$/;

export interface SpotifyTarget {
  kind: SpotifyKind;
  id: string;
}

export interface SpotifyShortcut extends SpotifyTarget {
  name: string;
}

export function isSpotifyKind(value: unknown): value is SpotifyKind {
  return typeof value === 'string' && (SPOTIFY_KINDS as readonly string[]).includes(value);
}

export function isSpotifyId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

function hasControlOrSpace(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c <= 32 || c === 127) return true;
  }
  return false;
}

function target(kind: string, id: string): SpotifyTarget | null {
  return isSpotifyKind(kind) && isSpotifyId(id) ? { kind, id } : null;
}

export function parseSpotifyLink(input: unknown): SpotifyTarget | null {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (text === '' || text.length > MAX_LINK_LENGTH || hasControlOrSpace(text)) return null;

  const uri = /^spotify:([a-z]+):([A-Za-z0-9]+)$/.exec(text);
  if (uri) return target(uri[1]!, uri[2]!);

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'open.spotify.com') return null;
  if (url.username !== '' || url.password !== '' || url.port !== '') return null;
  let parts = url.pathname.split('/').filter((p) => p !== '');
  if (parts[0] && /^intl-[a-z]{2}(-[a-z]{2})?$/i.test(parts[0])) parts = parts.slice(1);
  if (parts.length !== 2) return null;
  return target(parts[0]!, parts[1]!);
}

export function spotifyUri(t: { kind: unknown; id: unknown }): string | null {
  if (!isSpotifyKind(t.kind) || !isSpotifyId(t.id)) return null;
  return `spotify:${t.kind}:${t.id}`;
}

export function cleanShortcutName(name: unknown, fallbackKind: SpotifyKind): string {
  const text = typeof name === 'string' ? name : '';
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    out += c < 32 || c === 127 ? ' ' : ch;
  }
  out = out.replace(/\s+/g, ' ').trim().slice(0, MAX_SPOTIFY_NAME).trim();
  return out === '' ? fallbackKind[0]!.toUpperCase() + fallbackKind.slice(1) : out;
}

export function isSpotifyShortcut(value: unknown): value is SpotifyShortcut {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  if (keys.length !== 3 || !keys.every((k) => k === 'kind' || k === 'id' || k === 'name')) {
    return false;
  }
  return (
    isSpotifyKind(v['kind']) &&
    isSpotifyId(v['id']) &&
    typeof v['name'] === 'string' &&
    v['name'].trim() !== '' &&
    v['name'].length <= MAX_SPOTIFY_NAME
  );
}

export function isSpotifyShortcutList(value: unknown): value is SpotifyShortcut[] {
  if (!Array.isArray(value) || value.length > MAX_SPOTIFY_SHORTCUTS) return false;
  if (!value.every(isSpotifyShortcut)) return false;
  return new Set(value.map((s) => `${s.kind}:${s.id}`)).size === value.length;
}

export type AddShortcutResult =
  { ok: true; list: SpotifyShortcut[] } | { ok: false; error: string };

export function addShortcut(
  list: readonly SpotifyShortcut[],
  link: string,
  name: string,
): AddShortcutResult {
  const parsed = parseSpotifyLink(link);
  if (!parsed) {
    return {
      ok: false,
      error:
        'That is not a Spotify link. Paste a playlist, album, track or artist link from Spotify.',
    };
  }
  if (list.length >= MAX_SPOTIFY_SHORTCUTS) {
    return {
      ok: false,
      error: `You can keep ${MAX_SPOTIFY_SHORTCUTS} shortcuts. Remove one first.`,
    };
  }
  if (list.some((s) => s.kind === parsed.kind && s.id === parsed.id)) {
    return { ok: false, error: 'You already saved that one.' };
  }
  return {
    ok: true,
    list: [...list, { ...parsed, name: cleanShortcutName(name, parsed.kind) }],
  };
}
