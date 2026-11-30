// Opening a Spotify shortcut.

import { appendFileSync } from 'node:fs';
import { spotifyUri } from '@shared/music/spotify';
import type { OpenSpotifyResult } from '@shared/music/types';

const ALLOWED = /^spotify:(playlist|album|track|artist):[A-Za-z0-9]{22}$/;

export function spotifyAddressFor(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { kind, id } = raw as Record<string, unknown>;
  const uri = spotifyUri({ kind, id });
  return uri !== null && ALLOWED.test(uri) ? uri : null;
}

export interface SpotifyOpenDeps {
  openExternal: (uri: string) => Promise<void>;
  // The dev sink file (only honoured when not packaged).
  devSink: string | undefined;
  isPackaged: boolean;
  log?: (message: string) => void;
}

export async function openSpotifyShortcut(
  raw: unknown,
  deps: SpotifyOpenDeps,
): Promise<OpenSpotifyResult> {
  const uri = spotifyAddressFor(raw);
  if (uri === null) return { ok: false, error: 'That shortcut is not a Spotify link.' };
  if (!deps.isPackaged && deps.devSink) {
    appendFileSync(deps.devSink, `${uri}\n`);
    return { ok: true };
  }
  try {
    await deps.openExternal(uri);
    return { ok: true };
  } catch {
    deps.log?.('could not open a Spotify shortcut');
    return { ok: false, error: 'Windows could not open Spotify. Is the Spotify app installed?' };
  }
}
