import type { WrappedBundle } from './types';

export const WRAPPED_IPC = {
  get: 'wrapped:get',
  saveImage: 'wrapped:save-image',
  copyImage: 'wrapped:copy-image',
  shareSite: 'wrapped:share-site',
  shareNative: 'wrapped:share-native',
  /** DEV ONLY: fill the run history of a throwaway profile (CREW_WRAPPED_DEV=1, unpackaged) */
  devSeed: 'wrapped:dev-seed',
} as const;

export interface WrappedRequest {
  roomId: string | null;
}

export function parseWrappedRequest(raw: unknown): WrappedRequest {
  if (typeof raw !== 'object' || raw === null) return { roomId: null };
  const roomId = (raw as { roomId?: unknown }).roomId;
  return {
    roomId: typeof roomId === 'string' && roomId.length > 0 && roomId.length <= 64 ? roomId : null,
  };
}

export interface WrappedSaveInput {
  // The card as PNG bytes.
  png: Uint8Array;
  // The name the Save dialog suggests (main cleans it).
  fileName: string;
}

export type WrappedSaveResult =
  { ok: true; path: string } | { ok: false; code: 'cancelled' | 'bad_image' | 'write_failed' };

export interface WrappedCopyInput {
  png: Uint8Array;
}

export type WrappedCopyResult = { ok: true } | { ok: false; code: 'bad_image' | 'unavailable' };

export interface WrappedShareSiteInput {
  png: Uint8Array;
  target: string;
  text: string;
}

export type WrappedShareSiteResult =
  { ok: true } | { ok: false; code: 'bad_image' | 'unavailable' | 'bad_link' | 'open_failed' };

export interface WrappedShareNativeInput {
  png: Uint8Array;
  fileName: string;
}

export type WrappedShareNativeResult =
  { ok: true } | { ok: false; code: 'bad_image' | 'unsupported' | 'failed' };

export interface WrappedApi {
  /** The numbers for this week, this month and all time (read only) */
  get(request?: WrappedRequest): Promise<WrappedBundle | null>;
  saveImage(input: WrappedSaveInput): Promise<WrappedSaveResult>;
  copyImage(input: WrappedCopyInput): Promise<WrappedCopyResult>;
  /** Copy the picture, then open X's or LinkedIn's page in the user's browser */
  shareSite(input: WrappedShareSiteInput): Promise<WrappedShareSiteResult>;
  shareNative(input: WrappedShareNativeInput): Promise<WrappedShareNativeResult>;
  // DEV ONLY (CREW_WRAPPED_DEV=1 in an unpackaged run
  devSeed(kind: string): Promise<WrappedDevSeedResult>;
}

export interface WrappedDevSeedResult {
  ok: boolean;
  turns: number;
  agents: number;
}
