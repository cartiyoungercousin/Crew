import type { WrappedBundle } from '@shared/wrapped/types';
import type {
  WrappedCopyResult,
  WrappedSaveResult,
  WrappedShareNativeResult,
  WrappedShareSiteResult,
} from '@shared/wrapped/ipc';
import type { ShareTarget } from '@shared/wrapped/share';

export function readWrapped(roomId: string | null): Promise<WrappedBundle | null> {
  return window.crew.wrapped.get({ roomId });
}

export function saveCardPng(png: Uint8Array, fileName: string): Promise<WrappedSaveResult> {
  return window.crew.wrapped.saveImage({ png, fileName });
}

export function copyCardPng(png: Uint8Array): Promise<WrappedCopyResult> {
  return window.crew.wrapped.copyImage({ png });
}

export function shareCardToSite(
  png: Uint8Array,
  target: ShareTarget,
  text: string,
): Promise<WrappedShareSiteResult> {
  return window.crew.wrapped.shareSite({ png, target, text });
}

export function shareCardNatively(
  png: Uint8Array,
  fileName: string,
): Promise<WrappedShareNativeResult> {
  return window.crew.wrapped.shareNative({ png, fileName });
}
