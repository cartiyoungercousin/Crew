// Repository-level asset checks

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LICENSES,
  isConfigFile,
  isRejectedLicense,
  renderAssetsMd,
  renderCreditsJson,
  validateManifest,
  type Manifest,
} from './manifest';

const root = resolve(import.meta.dirname, '../../..');
const assetsDir = join(root, 'assets');
const manifest = JSON.parse(readFileSync(join(assetsDir, 'manifest.json'), 'utf8')) as Manifest;

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    if (dir === assetsDir && name === 'incoming') continue; // raw drops never ship
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(relative(assetsDir, full).split(sep).join('/'));
  }
  return files;
}

const lf = (text: string) => text.replace(/\r\n/g, '\n');

describe('assets/manifest.json', () => {
  it('has no validation problems', () => {
    expect(validateManifest(manifest)).toEqual([]);
  });

  it('has an entry for every file under assets/ (except incoming/ and config JSON)', () => {
    const listed = new Set(manifest.entries.map((e) => e.path));
    const unlisted = walk(assetsDir).filter((f) => !listed.has(f) && !isConfigFile(f));
    expect(unlisted).toEqual([]);
  });

  it('has a file for every entry that is not marked needed', () => {
    const missing = manifest.entries
      .filter((e) => e.status === 'ok' && !existsSync(join(assetsDir, e.path)))
      .map((e) => e.path);
    expect(missing).toEqual([]);
  });

  it('only uses allowed licenses and never NC / ND', () => {
    for (const entry of manifest.entries) {
      expect(Object.keys(LICENSES), entry.id).toContain(entry.license);
      expect(isRejectedLicense(entry.license), entry.id).toBe(false);
    }
    for (const planned of manifest.planned ?? []) {
      expect(Object.keys(LICENSES), planned.title).toContain(planned.license);
    }
  });

  it('gives every CC-BY entry a credit line', () => {
    for (const entry of manifest.entries.filter((e) => e.license === 'CC-BY-4.0')) {
      expect(entry.credit?.trim(), entry.id).toBeTruthy();
    }
  });

  it('keeps ids equal to the path without its extension', () => {
    for (const entry of manifest.entries) {
      expect(entry.id, entry.path).toBe(entry.path.replace(/\.[^./]+$/, ''));
    }
  });

  it('lists the built-in music: four CC0 tracks, two CC BY (Kevin MacLeod) tracks', () => {
    const music = manifest.entries.filter((e) => e.kind === 'music');
    const byLicense = (license: string) =>
      music
        .filter((e) => e.license === license)
        .map((e) => e.id)
        .sort();
    expect(byLicense('CC0-1.0')).toEqual([
      'audio/music/chill-lofi-inspired',
      'audio/music/chill-loopable',
      'audio/music/jazz-improvisation-looped',
      'audio/music/lofi-hip-hop-loop',
    ]);
    expect(byLicense('CC-BY-4.0')).toEqual(['audio/music/deuces', 'audio/music/space-jazz']);
    expect(music).toHaveLength(6);
  });
});

describe('generated docs', () => {
  it.skip('ASSETS.md is up to date with the generator (run: npm run assets:docs)', () => {
    const current = lf(readFileSync(join(root, 'ASSETS.md'), 'utf8'));
    expect(current).toBe(renderAssetsMd(manifest));
  });

  it('src/renderer/shared/credits.json is up to date with the generator', () => {
    const current = lf(readFileSync(join(root, 'src/renderer/shared/credits.json'), 'utf8'));
    expect(current).toBe(renderCreditsJson(manifest));
  });
});

describe('assets/audio/audio.json', () => {
  const audio = JSON.parse(readFileSync(join(assetsDir, 'audio/audio.json'), 'utf8')) as {
    tracks: Record<string, { id: string }>;
    moods: Record<string, { tracks: { track: string }[] }>;
    events: Record<string, { files?: string[]; layers?: string[] }>;
  };
  const ids = new Set(manifest.entries.map((e) => e.id));

  it('points every track and event file at a manifest entry', () => {
    for (const [name, track] of Object.entries(audio.tracks)) {
      expect(ids.has(track.id), name).toBe(true);
    }
    for (const [name, event] of Object.entries(audio.events)) {
      for (const file of event.files ?? []) expect(ids.has(file), `${name}: ${file}`).toBe(true);
    }
  });

  it('gives every event files or layers, and 2 to 4 variations', () => {
    for (const [name, event] of Object.entries(audio.events)) {
      if (event.layers) {
        for (const layer of event.layers)
          expect(audio.events[layer], `${name}: ${layer}`).toBeDefined();
      } else {
        expect(event.files?.length ?? 0, name).toBeGreaterThanOrEqual(2);
        expect(event.files?.length ?? 0, name).toBeLessThanOrEqual(4);
      }
    }
  });

  it('only references tracks that exist from the moods', () => {
    for (const [mood, def] of Object.entries(audio.moods)) {
      for (const t of def.tracks)
        expect(audio.tracks[t.track], `${mood}: ${t.track}`).toBeDefined();
    }
  });
});
