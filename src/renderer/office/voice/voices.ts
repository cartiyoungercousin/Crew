// Which voices narration may use

export interface VoiceLike {
  name: string;
  lang?: string;
  localService: boolean;
}

export function localVoicesOf<T extends VoiceLike>(voices: readonly T[]): T[] {
  return voices.filter((v) => v.localService === true);
}

export function pickVoice<T extends VoiceLike>(
  voices: readonly T[],
  wantedName: string | null,
): T | null {
  const local = localVoicesOf(voices);
  if (wantedName) {
    const exact = local.find((v) => v.name === wantedName);
    if (exact) return exact;
  }
  return local[0] ?? null;
}

export function speechVolume(voice: number, master: number): number {
  const v = voice * master;
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}
