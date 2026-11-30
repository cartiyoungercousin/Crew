import type { WrappedBundle } from './types';

export const WRAPPED_IPC = {
  get: 'wrapped:get',
  saveImage: 'wrapped:save-image',
  copyImage: 'wrapped:copy-image',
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
  png: Uint8Array;
  fileName: string;
}

export type WrappedSaveResult =
  { ok: true; path: string } | { ok: false; code: 'cancelled' | 'bad_image' | 'write_failed' };

export interface WrappedCopyInput {
  png: Uint8Array;
}

export type WrappedCopyResult = { ok: true } | { ok: false; code: 'bad_image' | 'unavailable' };

export interface WrappedApi {
  get(request?: WrappedRequest): Promise<WrappedBundle | null>;
  /** Save the picture where the user picks (a native Save dialog). Only from the Save image button. */
  saveImage(input: WrappedSaveInput): Promise<WrappedSaveResult>;
  // Put the picture on the clipboard. Only from the Copy image button.
  copyImage(input: WrappedCopyInput): Promise<WrappedCopyResult>;
  devSeed(kind: string): Promise<WrappedDevSeedResult>;
}

export interface WrappedDevSeedResult {
  ok: boolean;
  turns: number;
  agents: number;
}
