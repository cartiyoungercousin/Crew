import type { WrappedSaveResult } from '@shared/wrapped/ipc';

export function savePhotoToDisk(png: Uint8Array, fileName: string): Promise<WrappedSaveResult> {
  return window.crew.wrapped.saveImage({ png, fileName });
}
