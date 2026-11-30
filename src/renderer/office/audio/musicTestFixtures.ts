// Test support: audio.json cut down to a few tracks

export const ORIGINAL_TRACKS: readonly string[] = ['lofi-hip-hop-loop', 'jazz-improvisation-looped'];

type RawConfig = {
  tracks: Record<string, unknown>;
  moods: Record<string, { tracks: { track: string }[] }>;
};

export function withOnlyTracks(raw: unknown, keep: readonly string[]): unknown {
  const json = JSON.parse(JSON.stringify(raw)) as RawConfig;
  for (const key of Object.keys(json.tracks)) if (!keep.includes(key)) delete json.tracks[key];
  for (const mood of Object.values(json.moods)) {
    mood.tracks = mood.tracks.filter((t) => keep.includes(t.track));
  }
  return json;
}
