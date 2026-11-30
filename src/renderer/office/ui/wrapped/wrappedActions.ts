// the only file of the Crew Wrapped window that talks to main

import type { WrappedBundle } from '@shared/wrapped/types';
import type { WrappedCopyResult, WrappedSaveResult } from '@shared/wrapped/ipc';

export function readWrapped(roomId: string | null): Promise<WrappedBundle | null> {
  return window.crew.wrapped.get({ roomId });
}

export function saveCardPng(png: Uint8Array, fileName: string): Promise<WrappedSaveResult> {
  return window.crew.wrapped.saveImage({ png, fileName });
}

export function copyCardPng(png: Uint8Array): Promise<WrappedCopyResult> {
  return window.crew.wrapped.copyImage({ png });
}
