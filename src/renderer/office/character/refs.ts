import { parseAnimRef } from '@shared/character';
import { procClip } from './catalogAll';
import type { ClipInfo } from './variants';

export interface ClipSource {
  info(name: string): ClipInfo | null;
}

export function describeRef(ref: string, clips: ClipSource | null): ClipInfo | null {
  const parsed = parseAnimRef(ref);
  if (!parsed) return null;
  if (parsed.type === 'proc') {
    const clip = procClip(parsed.name);
    return clip
      ? { duration: clip.duration, oneShot: !!clip.oneShot, seatedOnly: !!clip.seatedOnly }
      : null;
  }
  return clips?.info(parsed.name) ?? null;
}
